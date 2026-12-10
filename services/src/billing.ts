import { CHARGE_RESULT, renewAbi } from "@aevum-kit/aevum";
import { parseEventLogs, type Hash } from "viem";
import { chainNow, walletFor, type Ctx } from "./env";
import { ingestLogs } from "./indexer";
import { nextNonce, waitReceipt } from "./relayer";
import { dueOf, nextChargeAt, periodIndex, periodStart, reminderLead, retryInterval, statusOf, type SubRow } from "./logic";
import { langOf, notify } from "./notify";
import { allowanceOf, amountText, balanceOf, subFacts } from "./reactions";
import { enqueueWebhook } from "./webhooks";
import { fmtRelative, fmtTime } from "./wording";

/** Most subscriptions charged in one transaction. */
const BATCH = 40;

export interface BillingReport {
  checked: number;
  due: number;
  sent?: Hash;
  charged: number;
  failed: number;
  reminders: number;
  lapsed: number;
}

/**
 * One pass of the billing assistant:
 *   1. find periods that are due now (and whose retry wait has passed),
 *   2. confirm on chain with isDue, then chargeMany in one transaction (failures are recorded on chain),
 *   3. warn subscribers whose wallet can't cover an upcoming renewal,
 *   4. tell subscribers (and merchants) when a period lapsed.
 * Amounts and timing come only from the contract's rules; nothing here can charge more or earlier.
 */
export async function runBilling(ctx: Ctx, at?: number): Promise<BillingReport> {
  const t = at ?? (await chainNow(ctx));
  const db = ctx.env.DB;
  const { results: subs } = await db.prepare("SELECT * FROM subscriptions WHERE cancelled = 0").all<SubRow>();
  const report: BillingReport = { checked: subs.length, due: 0, charged: 0, failed: 0, reminders: 0, lapsed: 0 };

  // 1. due periods, respecting the retry interval
  const candidates: SubRow[] = [];
  for (const s of subs) {
    const { due, k } = dueOf(s, t);
    if (!due) continue;
    const a = await db
      .prepare("SELECT tries, last_at FROM attempts WHERE sub_id = ? AND period_index = ?")
      .bind(s.id, k)
      .first<{ tries: number; last_at: number }>();
    if (a && a.tries > 0 && t - a.last_at < retryInterval(s.grace)) continue;
    candidates.push(s);
  }

  // 2. confirm on chain, then charge
  if (candidates.length) {
    const checks = await ctx.client.multicall({
      contracts: candidates.map((s) => ({
        address: ctx.dep.renew,
        abi: renewAbi,
        functionName: "isDue" as const,
        args: [BigInt(s.id)] as const,
      })),
      allowFailure: true,
    });
    const due = candidates.filter((_, i) => checks[i].status === "success" && (checks[i].result as readonly [boolean, bigint])[0]);
    report.due = due.length;
    for (let i = 0; i < due.length; i += BATCH) {
      const batch = due.slice(i, i + BATCH);
      const r = await chargeBatch(ctx, batch.map((s) => s.id));
      report.sent = r.hash;
      report.charged += r.charged;
      report.failed += r.failed;
    }
  }

  // 3 + 4. reminders and lapses
  for (const s of subs) {
    const status = statusOf(s, t);
    if (status === "Lapsed") {
      const k = periodIndex(s, t);
      const sent = await notify(ctx, {
        address: s.subscriber,
        subId: s.id,
        periodIndex: k,
        kind: "lapsed",
        facts: await subFacts(ctx, s, {}, t),
      });
      if (sent) {
        report.lapsed++;
        await enqueueWebhook(ctx, s.merchant, `lapsed:${s.id}:${k}`, "subscription.lapsed", {
          subscriptionId: s.id,
          planId: s.plan_id,
          subscriber: s.subscriber,
          periodIndex: k,
          graceEndedAt: periodStart(s, k) + s.grace,
        });
      }
      continue;
    }
    if (status !== "Active") continue;
    const next = nextChargeAt(s, t);
    if (!next || next <= t || next - t > reminderLead(s.period)) continue;
    const k = periodIndex(s, next);
    const already = await db
      .prepare("SELECT 1 FROM notifications WHERE address = ? AND sub_id = ? AND period_index = ? AND kind = 'reminder_short'")
      .bind(s.subscriber, s.id, k)
      .first();
    if (already) continue;
    const price = BigInt(s.price);
    // Other renewals due before this one also need the money: count what the wallet must cover.
    const [bal, allowance] = await Promise.all([balanceOf(ctx, s.subscriber), allowanceOf(ctx, s.subscriber)]);
    if (bal >= price && allowance >= price) continue;
    const lang = await langOf(ctx, s.subscriber);
    const shortBy = bal < price ? price - bal : 0n;
    const sent = await notify(ctx, {
      address: s.subscriber,
      subId: s.id,
      periodIndex: k,
      kind: "reminder_short",
      facts: await subFacts(
        ctx,
        s,
        {
          when: fmtTime(next),
          whenRelative: fmtRelative(next - t, lang),
          shortBy: shortBy > 0n ? amountText(shortBy) : undefined,
          reason: bal < price ? "InsufficientBalance" : "InsufficientAllowance",
        },
        t,
      ),
    });
    if (sent) report.reminders++;
  }
  return report;
}

/** Send one chargeMany and record the outcome per subscription. */
export async function chargeBatch(ctx: Ctx, ids: number[]): Promise<{ hash: Hash; charged: number; failed: number }> {
  const wallet = walletFor(ctx, "billing");
  const args = [ids.map(BigInt)] as const;
  await ctx.client.simulateContract({
    account: wallet.account,
    address: ctx.dep.renew,
    abi: renewAbi,
    functionName: "chargeMany",
    args,
  });
  const gas = await ctx.client.estimateContractGas({
    account: wallet.account,
    address: ctx.dep.renew,
    abi: renewAbi,
    functionName: "chargeMany",
    args,
  });
  // The tour's quick charges and the minute-by-minute run share this wallet: take the pending nonce
  // and try again if the other one just used it.
  let hash: Hash | undefined;
  let lastErr: unknown;
  for (let i = 0; i < 3 && !hash; i++) {
    try {
      hash = await wallet.writeContract({
        address: ctx.dep.renew,
        abi: renewAbi,
        functionName: "chargeMany",
        args,
        type: "legacy",
        gas: (gas * 13n) / 10n,
        nonce: await nextNonce(ctx, wallet.account.address),
      });
    } catch (e) {
      lastErr = e;
      const msg = e instanceof Error ? e.message.toLowerCase() : "";
      if (!msg.includes("nonce") && !msg.includes("replacement") && !msg.includes("already known")) throw e;
      await new Promise((res) => setTimeout(res, 1000));
    }
  }
  if (!hash) throw lastErr;
  const receipt = await waitReceipt(ctx, hash);
  await ingestLogs(ctx, receipt.logs);

  const evs = parseEventLogs({ abi: renewAbi, logs: receipt.logs });
  let charged = 0;
  let failed = 0;
  const t = await chainNow(ctx);
  for (const e of evs) {
    if (e.eventName !== "Charged" && e.eventName !== "ChargeFailed") continue;
    const result = e.eventName === "Charged" ? "Charged" : CHARGE_RESULT[Number(e.args.reason)];
    if (e.eventName === "Charged") charged++;
    else failed++;
    await ctx.env.DB.prepare(
      `INSERT INTO attempts (sub_id, period_index, tries, last_at, last_result, last_tx) VALUES (?, ?, 1, ?, ?, ?)
       ON CONFLICT(sub_id, period_index) DO UPDATE SET tries = tries + 1, last_at = excluded.last_at,
         last_result = excluded.last_result, last_tx = excluded.last_tx`,
    )
      .bind(Number(e.args.subId), Number(e.args.periodIndex), t, result, hash)
      .run();
  }
  return { hash, charged, failed };
}
