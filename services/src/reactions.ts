import { erc20Abi, formatUsd8, parsePlanMetadata } from "@aevum-kit/aevum";
import type { Address } from "viem";
import { chainNow, type Ctx } from "./env";
import { nextChargeAt, type SubRow } from "./logic";
import { notify } from "./notify";
import { enqueueWebhook } from "./webhooks";
import { fmtTime, type Facts } from "./wording";

interface EventRow {
  block: number;
  log_index: number;
  tx_hash: string;
  ts: number;
  name: string;
  sub_id: number | null;
  plan_id: number | null;
  period_index: number | null;
  subscriber: string | null;
  merchant: string | null;
  amount: string | null;
  fee: string | null;
  reason: string | null;
  data: string;
}

export const amountText = (raw: string | bigint) => `${formatUsd8(raw)} tUSD8`;

export async function planLabel(ctx: Ctx, planId: number) {
  const p = await ctx.env.DB.prepare("SELECT metadata FROM plans WHERE id = ?").bind(planId).first<{ metadata: string }>();
  const m = parsePlanMetadata(p?.metadata ?? "");
  return { plan: m.name ?? `Plan #${planId}`, business: m.business ?? "the business" };
}

export async function subFacts(ctx: Ctx, s: SubRow, extra: Partial<Facts> = {}, at?: number): Promise<Facts> {
  const t = at ?? (await chainNow(ctx));
  const label = await planLabel(ctx, s.plan_id);
  const next = nextChargeAt(s, t);
  return { ...label, amount: amountText(s.price), next: next ? fmtTime(next) : undefined, ...extra };
}

async function subRow(ctx: Ctx, id: number) {
  return ctx.env.DB.prepare("SELECT * FROM subscriptions WHERE id = ?").bind(id).first<SubRow>();
}

function subPayload(s: SubRow) {
  return {
    subscriptionId: s.id,
    planId: s.plan_id,
    subscriber: s.subscriber,
    price: s.price,
    period: s.period,
    grace: s.grace,
    maxPeriods: s.max_periods,
    startAt: s.start_at,
  };
}

/** Turn newly indexed events into subscriber notices and merchant webhooks. Each event is handled once. */
export async function react(ctx: Ctx, limit = 50): Promise<number> {
  const db = ctx.env.DB;
  const { results } = await db
    .prepare("SELECT * FROM events WHERE reacted = 0 ORDER BY block, log_index LIMIT ?")
    .bind(limit)
    .all<EventRow>();
  for (const e of results) {
    try {
      await reactOne(ctx, e);
    } catch (err) {
      console.warn(`reaction failed for ${e.name} ${e.tx_hash}`, err);
      continue; // retried next tick
    }
    await db.prepare("UPDATE events SET reacted = 1 WHERE block = ? AND log_index = ?").bind(e.block, e.log_index).run();
  }
  return results.length;
}

async function reactOne(ctx: Ctx, e: EventRow) {
  const key = `${e.name}:${e.block}:${e.log_index}`;
  const chain = { txHash: e.tx_hash, block: e.block, timestamp: e.ts };

  if (e.name === "PlanCreated" || e.name === "PlanActiveSet") {
    const p = await ctx.env.DB.prepare("SELECT * FROM plans WHERE id = ?").bind(e.plan_id).first<Record<string, unknown>>();
    if (e.merchant && p) {
      await enqueueWebhook(ctx, e.merchant, key, e.name === "PlanCreated" ? "plan.created" : "plan.updated", { plan: p, chain });
    }
    return;
  }

  if (e.sub_id == null) return;
  const s = await subRow(ctx, e.sub_id);
  if (!s) return;
  const merchant = e.merchant ?? s.merchant;
  const t = await chainNow(ctx);

  switch (e.name) {
    case "Subscribed": {
      await notify(ctx, {
        address: s.subscriber,
        subId: s.id,
        periodIndex: 0,
        kind: "subscribed",
        facts: await subFacts(ctx, s, {}, Math.max(t, e.ts)),
        txHash: e.tx_hash,
      });
      await enqueueWebhook(ctx, merchant, key, "subscription.created", { subscription: subPayload(s), chain });
      return;
    }
    case "Charged": {
      const failedBefore = await ctx.env.DB.prepare(
        "SELECT COUNT(*) AS n FROM events WHERE name = 'ChargeFailed' AND sub_id = ? AND period_index = ? AND block <= ?",
      )
        .bind(s.id, e.period_index, e.block)
        .first<{ n: number }>();
      const recovered = (failedBefore?.n ?? 0) > 0;
      const facts = await subFacts(ctx, s, { amount: amountText(e.amount ?? s.price) });
      if (recovered) {
        await notify(ctx, { address: s.subscriber, subId: s.id, periodIndex: e.period_index, kind: "recovered", facts, txHash: e.tx_hash });
      } else if (e.period_index !== 0) {
        await notify(ctx, { address: s.subscriber, subId: s.id, periodIndex: e.period_index, kind: "renewed", facts, txHash: e.tx_hash });
      }
      await enqueueWebhook(ctx, merchant, key, recovered ? "charge.recovered" : "charge.succeeded", {
        subscription: subPayload(s),
        periodIndex: e.period_index,
        amount: e.amount,
        fee: e.fee,
        chain,
      });
      return;
    }
    case "ChargeFailed": {
      const graceEnds = s.start_at + (e.period_index ?? 0) * s.period + s.grace;
      const bal = await balanceOf(ctx, s.subscriber);
      const short = BigInt(s.price) > bal ? BigInt(s.price) - bal : 0n;
      await notify(ctx, {
        address: s.subscriber,
        subId: s.id,
        periodIndex: e.period_index,
        kind: "charge_failed",
        facts: await subFacts(ctx, s, {
          reason: e.reason ?? undefined,
          graceEnds: fmtTime(graceEnds),
          shortBy: short > 0n ? amountText(short) : undefined,
        }),
        txHash: e.tx_hash,
      });
      await enqueueWebhook(ctx, merchant, key, "charge.failed", {
        subscription: subPayload(s),
        periodIndex: e.period_index,
        reason: e.reason,
        retryUntil: graceEnds,
        chain,
      });
      return;
    }
    case "Cancelled": {
      await notify(ctx, {
        address: s.subscriber,
        subId: s.id,
        periodIndex: null,
        kind: "cancelled",
        facts: await subFacts(ctx, s, { next: undefined }),
        txHash: e.tx_hash,
      });
      await enqueueWebhook(ctx, merchant, key, "subscription.cancelled", { subscription: subPayload(s), by: e.subscriber, chain });
      return;
    }
    case "EndedByMerchant": {
      await notify(ctx, {
        address: s.subscriber,
        subId: s.id,
        periodIndex: null,
        kind: "ended",
        facts: await subFacts(ctx, s, { next: undefined }),
        txHash: e.tx_hash,
      });
      await enqueueWebhook(ctx, merchant, key, "subscription.ended", { subscription: subPayload(s), chain });
      return;
    }
  }
}


export async function balanceOf(ctx: Ctx, who: string): Promise<bigint> {
  return ctx.client.readContract({ address: ctx.dep.token, abi: erc20Abi, functionName: "balanceOf", args: [who as Address] });
}

export async function allowanceOf(ctx: Ctx, who: string): Promise<bigint> {
  return ctx.client.readContract({
    address: ctx.dep.token,
    abi: erc20Abi,
    functionName: "allowance",
    args: [who as Address, ctx.dep.renew],
  });
}
