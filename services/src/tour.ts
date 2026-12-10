import { cancelTypedData, mandateTypedData, permitTypedData, randomNonce, renewAbi, type Mandate } from "@aevum-kit/aevum";
import { getAddress, parseAbi, parseEventLogs, type Address, type Hash, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { chargeBatch } from "./billing";
import { chainNow, lower, now, walletFor, type Ctx } from "./env";
import { ingestLogs } from "./indexer";
import { explainRevert, relay, RelayError } from "./relayer";

/**
 * The wallet-free tour behind /try. Everything happens for real on the chain, with a throwaway
 * wallet per visitor:
 *   start   → the tour bank sends the wallet exactly two payments, then it subscribes (gasless)
 *   renewal → one minute later the billing assistant collects period 2
 *   failure → the wallet is now empty, so period 3 fails on chain (ChargeFailed) and a notice goes out
 *   top up  → the bank tops the wallet up and "Pay now" recovers the period
 *   cancel  → one signature, relayed
 *   attack  → a charge is sent anyway; the chain refuses it (a mined, reverted transaction)
 * The tour plan's payout is the bank itself, so tour money goes round in a loop.
 */

export const TOUR_PRICE = 50_000n; // 0.05 tUSD8
export const TOUR_PERIOD = 90;
export const TOUR_GRACE = 85;
const TOUR_MAX_PERIODS = 5n;
const TOUR_TTL = 15 * 60;
const MAX_ACTIVE = 12;

const tokenAbi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function nonces(address) view returns (uint256)",
  "function transfer(address to, uint256 value) returns (bool)",
]);

export type TourStep = "funded" | "subscribed" | "topped_up" | "paid_now" | "cancelled" | "refused";
interface StepRecord {
  step: TourStep;
  txHash: Hash;
  at: number;
  ok: boolean;
  note?: string;
}

interface TourRow {
  id: string;
  pk: string;
  address: string;
  sub_id: number | null;
  nudged_period: number;
  nudged_at: number;
  steps: string;
  created_at: number;
}

function bank(ctx: Ctx) {
  if (!ctx.env.TOUR_BANK_PRIVATE_KEY) throw new RelayError(503, "TourOff", "The tour is switched off on this server.");
  return walletFor(ctx, "bank");
}

/** The bank's one-minute plan: from TOUR_PLAN_ID, else the bank's existing tour plan, else create it. */
export async function tourPlan(ctx: Ctx): Promise<number> {
  if (ctx.env.TOUR_PLAN_ID) return Number(ctx.env.TOUR_PLAN_ID);
  const b = bank(ctx);
  const found = await ctx.env.DB.prepare("SELECT id FROM plans WHERE merchant = ? AND period = ? AND price = ? AND active = 1 ORDER BY id LIMIT 1")
    .bind(lower(b.account.address), TOUR_PERIOD, TOUR_PRICE.toString())
    .first<{ id: number }>();
  if (found) return found.id;
  const metadata = JSON.stringify({ name: "Tour plan", business: "Renew live tour", every: "90 seconds" });
  const receipt = await relay(
    ctx,
    "tour-plan",
    { address: ctx.dep.renew, abi: renewAbi, functionName: "createPlan", args: [b.account.address, TOUR_PRICE, TOUR_PERIOD, TOUR_GRACE, metadata] },
    undefined,
    { role: "bank" },
  );
  await ingestLogs(ctx, receipt.logs);
  const row = await ctx.env.DB.prepare("SELECT id FROM plans WHERE tx_hash = ?").bind(receipt.transactionHash).first<{ id: number }>();
  if (!row) throw new RelayError(502, "TourPlan", "Couldn't create the tour plan.");
  return row.id;
}

async function load(ctx: Ctx, id: string): Promise<TourRow> {
  const row = await ctx.env.DB.prepare("SELECT * FROM tours WHERE id = ?").bind(id).first<TourRow>();
  if (!row) throw new RelayError(404, "TourNotFound", "This tour has ended. Start a new one.");
  if (row.created_at + TOUR_TTL < now()) throw new RelayError(410, "TourExpired", "This tour has expired. Start a new one.");
  return row;
}

async function record(ctx: Ctx, t: TourRow, s: StepRecord) {
  const steps = JSON.parse(t.steps) as StepRecord[];
  steps.push(s);
  t.steps = JSON.stringify(steps);
  await ctx.env.DB.prepare("UPDATE tours SET steps = ? WHERE id = ?").bind(t.steps, t.id).run();
}

const keyOf = (t: TourRow) => privateKeyToAccount(t.pk as Hex);

async function bankTransfer(ctx: Ctx, to: Address, value: bigint) {
  return relay(ctx, "tour-fund", { address: ctx.dep.token, abi: tokenAbi, functionName: "transfer", args: [to, value] }, undefined, { role: "bank" });
}

export async function startTour(ctx: Ctx, ip: string) {
  const active = await ctx.env.DB.prepare("SELECT COUNT(*) AS n FROM tours WHERE created_at > ?").bind(now() - TOUR_TTL).first<{ n: number }>();
  if ((active?.n ?? 0) >= MAX_ACTIVE) throw new RelayError(429, "TourBusy", "A lot of people are on the tour right now. Try again in a few minutes.");
  const mine = await ctx.env.DB.prepare("SELECT COUNT(*) AS n FROM tours WHERE ip = ? AND created_at > ?").bind(ip, now() - 3600).first<{ n: number }>();
  if ((mine?.n ?? 0) >= 10) throw new RelayError(429, "TourLimit", "You've taken the tour 10 times this hour. Try again in a little while.");
  bank(ctx);
  const pk = generatePrivateKey();
  const me = privateKeyToAccount(pk);
  const id = crypto.randomUUID();
  await ctx.env.DB.prepare("INSERT INTO tours (id, pk, address, ip, created_at) VALUES (?, ?, ?, ?, ?)").bind(id, pk, lower(me.address), ip, now()).run();
  // The setup runs one transaction per poll (see setUp), so no request waits on two transactions:
  // proxies in front of the API cut requests at about 30 seconds.
  return tourState(ctx, id);
}

/**
 * Setup, one step per call: fund the wallet with exactly two payments, then subscribe it.
 * A step that fails or is cut off is simply tried again by a later poll (the lock lasts 25 s),
 * and each step first checks whether it already happened, so nothing is done twice.
 */
async function setUp(ctx: Ctx, t: TourRow & { work_at?: number }) {
  if (t.sub_id != null) return;
  const at = now();
  const lock = await ctx.env.DB.prepare("UPDATE tours SET work_at = ? WHERE id = ? AND work_at < ?").bind(at, t.id, at - 25).run();
  if (!lock.meta.changes) return;
  const me = keyOf(t);
  const steps = JSON.parse(t.steps) as StepRecord[];
  try {
    if (!steps.some((x) => x.step === "funded")) {
      const bal = await ctx.client.readContract({ address: ctx.dep.token, abi: tokenAbi, functionName: "balanceOf", args: [me.address] });
      if (bal < TOUR_PRICE * 2n) {
        const fund = await bankTransfer(ctx, me.address, TOUR_PRICE * 2n);
        await record(ctx, t, { step: "funded", txHash: fund.transactionHash, at: now(), ok: true, note: "0.10 tUSD8 from the tour bank" });
      }
    } else {
      // Already subscribed by a step that was cut off before it could record it?
      const had = await ctx.env.DB.prepare("SELECT id, tx_hash FROM subscriptions WHERE subscriber = ? ORDER BY id DESC LIMIT 1").bind(lower(me.address)).first<{ id: number; tx_hash: Hash }>();
      let subId: number;
      let txHash: Hash;
      if (had) {
        subId = had.id;
        txHash = had.tx_hash;
      } else {
        const planId = await tourPlan(ctx);
        const chainT = await chainNow(ctx);
        const m: Mandate = {
          subscriber: me.address,
          planId: BigInt(planId),
          price: TOUR_PRICE,
          period: BigInt(TOUR_PERIOD),
          grace: BigInt(TOUR_GRACE),
          maxPeriods: TOUR_MAX_PERIODS,
          nonce: randomNonce(),
          deadline: BigInt(chainT + 600),
        };
        const mandateSig = await me.signTypedData(mandateTypedData(ctx.chain.id, ctx.dep.renew, m));
        const nonce = await ctx.client.readContract({ address: ctx.dep.token, abi: tokenAbi, functionName: "nonces", args: [me.address] });
        const value = TOUR_PRICE * TOUR_MAX_PERIODS;
        const permitSig = await me.signTypedData(permitTypedData(ctx.chain.id, ctx.dep.token, me.address, ctx.dep.renew, value, nonce, BigInt(chainT + 600)));
        const sub = await relay(ctx, "tour-subscribe", {
          address: ctx.dep.renew,
          abi: renewAbi,
          functionName: "subscribe",
          args: [m, mandateSig, { value, deadline: BigInt(chainT + 600), signature: permitSig }],
        });
        const ev = parseEventLogs({ abi: renewAbi, logs: sub.logs, eventName: "Subscribed" })[0];
        subId = ev ? Number(ev.args.subId) : await subIdFrom(ctx, sub.transactionHash);
        txHash = sub.transactionHash;
      }
      t.sub_id = subId;
      await ctx.env.DB.prepare("UPDATE tours SET sub_id = ?, last_error = NULL WHERE id = ?").bind(subId, t.id).run();
      await record(ctx, t, { step: "subscribed", txHash, at: now(), ok: true, note: "Two signatures, no gas. Period 1 paid." });
    }
    // Free the lock so the next poll takes the next step straight away.
    await ctx.env.DB.prepare("UPDATE tours SET work_at = 0, last_error = NULL WHERE id = ?").bind(t.id).run();
  } catch (e) {
    console.error("[tour] setup", e);
    const msg = e instanceof RelayError ? e.message : "The chain was slow to answer.";
    await ctx.env.DB.prepare("UPDATE tours SET work_at = ?, last_error = ? WHERE id = ?").bind(now() - 18, msg, t.id).run();
  }
}

async function subIdFrom(ctx: Ctx, txHash: Hash): Promise<number> {
  const row = await ctx.env.DB.prepare("SELECT id FROM subscriptions WHERE tx_hash = ?").bind(txHash).first<{ id: number }>();
  if (!row) throw new RelayError(502, "TourSubscribe", "Subscribed, but the subscription wasn't indexed yet.");
  return row.id;
}

/**
 * The tour's clock runs at second precision: while someone is watching, a due period is attempted
 * as soon as it opens (once per period), instead of waiting for the next cron pass.
 */
async function nudge(ctx: Ctx, t: TourRow) {
  if (t.sub_id == null) return;
  const [due, k] = await ctx.client.readContract({ address: ctx.dep.renew, abi: renewAbi, functionName: "isDue", args: [BigInt(t.sub_id)] });
  if (!due) return;
  const p = Number(k);
  const at = now();
  if (p === t.nudged_period) {
    // Already tried this period. Try again only if nothing landed on chain for it (a dropped
    // transaction, a nonce clash with the billing run), at most every 15 seconds.
    if (t.nudged_at > at - 15) return;
    const seen = await ctx.env.DB.prepare("SELECT 1 FROM events WHERE sub_id = ? AND period_index = ? AND name IN ('Charged','ChargeFailed') LIMIT 1")
      .bind(t.sub_id, p)
      .first();
    if (seen) return;
  } else if (p < t.nudged_period) return;
  const claimed = await ctx.env.DB.prepare(
    "UPDATE tours SET nudged_period = ?, nudged_at = ? WHERE id = ? AND (nudged_period < ? OR (nudged_period = ? AND nudged_at <= ?))",
  )
    .bind(p, at, t.id, p, p, at - 15)
    .run();
  if (!claimed.meta.changes) return;
  t.nudged_period = p;
  t.nudged_at = at;
  await chargeBatch(ctx, [t.sub_id]);
}

/**
 * The tour's background work: set the wallet up, then collect each period the moment it's due.
 * It runs after the response is sent (waitUntil), so a poll returns at once and a cut connection
 * can't stop a charge halfway.
 */
export async function tourWork(ctx: Ctx, id: string) {
  try {
    let t = await load(ctx, id);
    if (t.sub_id == null) {
      await setUp(ctx, t);
      t = await load(ctx, id);
    }
    await nudge(ctx, t);
  } catch (e) {
    console.error("[tour] work", e);
  }
}

export async function tourState(ctx: Ctx, id: string) {
  const t = await load(ctx, id);
  // Worked out from the tour's own record, not read from a node: Aevum's nodes can lag a few blocks,
  // and a balance read from a lagging one jumped back and forth. This moves in step with the timeline.
  const steps = JSON.parse(t.steps) as StepRecord[];
  const paidIn = steps.reduce((n, x) => n + (x.step === "funded" ? TOUR_PRICE * 2n : x.step === "topped_up" ? TOUR_PRICE : 0n), 0n);
  const charged = t.sub_id == null ? { n: 0 } : await ctx.env.DB.prepare("SELECT COUNT(*) AS n FROM events WHERE sub_id = ? AND name = 'Charged'").bind(t.sub_id).first<{ n: number }>();
  const spent = BigInt(charged?.n ?? 0) * TOUR_PRICE;
  const balance = paidIn > spent ? paidIn - spent : 0n;
  return {
    id: t.id,
    address: getAddress(t.address),
    subId: t.sub_id,
    balance: balance.toString(),
    price: TOUR_PRICE.toString(),
    period: TOUR_PERIOD,
    grace: TOUR_GRACE,
    steps: JSON.parse(t.steps) as StepRecord[],
    setupError: t.sub_id == null ? ((t as TourRow & { last_error?: string | null }).last_error ?? null) : null,
    expiresAt: t.created_at + TOUR_TTL,
    serverTime: await chainNow(ctx),
  };
}

/**
 * The bank tops the wallet up, then "Pay now" collects the failed period right away.
 * Money only moves when a period is waiting with time left in its grace window, and never twice.
 */
export async function tourTopUp(ctx: Ctx, id: string) {
  const t = await load(ctx, id);
  if (t.sub_id == null) throw new RelayError(400, "TourNotStarted", "The tour hasn't subscribed yet.");
  const row = await ctx.env.DB.prepare("SELECT start_at, period, grace FROM subscriptions WHERE id = ?").bind(t.sub_id).first<{ start_at: number; period: number; grace: number }>();
  const [due, k] = await ctx.client.readContract({ address: ctx.dep.renew, abi: renewAbi, functionName: "isDue", args: [BigInt(t.sub_id)] });
  const at = await chainNow(ctx);
  const opensIn = row ? Math.max(0, row.start_at + (Number(k) + 1) * row.period - at) : 0;
  const left = row ? row.start_at + Number(k) * row.period + row.grace - at : 60;
  if (!due) throw new RelayError(409, "TourNotDue", `No payment is waiting right now. The next period opens in ${opensIn}s; it will fail too, and you can top up then.`);
  if (left < 12) throw new RelayError(409, "TourTooLate", `Only ${left}s left in this period's grace window, too close to make it. The next period opens in ${opensIn}s; top up then.`);
  const balance = await ctx.client.readContract({ address: ctx.dep.token, abi: tokenAbi, functionName: "balanceOf", args: [getAddress(t.address)] });
  if (balance < TOUR_PRICE) {
    const fund = await bankTransfer(ctx, getAddress(t.address), TOUR_PRICE);
    await record(ctx, t, { step: "topped_up", txHash: fund.transactionHash, at: now(), ok: true, note: "0.05 tUSD8 added" });
  }
  try {
    const paid = await relay(ctx, "tour-pay-now", { address: ctx.dep.renew, abi: renewAbi, functionName: "charge", args: [BigInt(t.sub_id)] });
    await record(ctx, t, { step: "paid_now", txHash: paid.transactionHash, at: now(), ok: true, note: "Recovered: the failed period is paid" });
  } catch (e) {
    console.error("[tour] pay now", e);
    throw new RelayError(409, "TourTooLate", "The grace window closed just before the payment landed. The wallet keeps the top-up; press again when the next period fails.");
  }
  return tourState(ctx, id);
}

export async function tourCancel(ctx: Ctx, id: string) {
  const t = await load(ctx, id);
  if (t.sub_id == null) throw new RelayError(400, "TourNotStarted", "The tour hasn't subscribed yet.");
  const me = keyOf(t);
  const deadline = BigInt((await chainNow(ctx)) + 600);
  const sig = await me.signTypedData(cancelTypedData(ctx.chain.id, ctx.dep.renew, BigInt(t.sub_id), deadline));
  let txHash: Hash;
  try {
    const r = await relay(ctx, "tour-cancel", { address: ctx.dep.renew, abi: renewAbi, functionName: "cancelBySig", args: [BigInt(t.sub_id), deadline, sig] });
    txHash = r.transactionHash;
  } catch (e) {
    // A second tap after a slow first one: the subscription is already closed, so show that cancel.
    if (!(e instanceof RelayError) || e.code !== "AlreadyClosed") throw e;
    const prev = await ctx.env.DB.prepare("SELECT tx_hash FROM events WHERE sub_id = ? AND name = 'Cancelled' ORDER BY block DESC LIMIT 1")
      .bind(t.sub_id)
      .first<{ tx_hash: Hash }>();
    if (!prev) throw e;
    txHash = prev.tx_hash;
  }
  const done = (JSON.parse(t.steps) as StepRecord[]).some((x) => x.step === "cancelled");
  if (!done) await record(ctx, t, { step: "cancelled", txHash, at: now(), ok: true, note: "One signature, no gas" });
  return tourState(ctx, id);
}

/** Try to take money anyway. The chain refuses, and the refusal itself is a transaction anyone can check. */
export async function tourAttack(ctx: Ctx, id: string) {
  const t = await load(ctx, id);
  if (t.sub_id == null) throw new RelayError(400, "TourNotStarted", "The tour hasn't subscribed yet.");
  const steps = JSON.parse(t.steps) as StepRecord[];
  if (steps.filter((s) => s.step === "refused").length >= 2) throw new RelayError(429, "TourLimit", "The chain already refused twice. That's the point!");
  let reason = "Refused";
  try {
    await ctx.client.simulateContract({ address: ctx.dep.renew, abi: renewAbi, functionName: "charge", args: [BigInt(t.sub_id)], account: walletFor(ctx, "relayer").account });
    // Simulation passed: this period is genuinely due, so don't take it as an attack.
    throw new RelayError(400, "TourDue", "A payment is actually due right now, so this wouldn't be refused. Cancel first.");
  } catch (e) {
    if (e instanceof RelayError && e.code === "TourDue") throw e;
    reason = explainRevert(e).code;
  }
  const r = await relay(ctx, "tour-attack", { address: ctx.dep.renew, abi: renewAbi, functionName: "charge", args: [BigInt(t.sub_id)] }, undefined, { expectRevertGas: 150_000n });
  const readable = reason.startsWith("ChargeNotPossible:") ? `ChargeNotPossible(${reason.split(":")[1]})` : reason;
  await record(ctx, t, { step: "refused", txHash: r.transactionHash, at: now(), ok: r.status === "success", note: readable });
  return tourState(ctx, id);
}
