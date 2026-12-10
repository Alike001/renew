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
export const TOUR_PERIOD = 60;
export const TOUR_GRACE = 55;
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
  const metadata = JSON.stringify({ name: "Tour plan", business: "Renew live tour", every: "minute" });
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
  if ((mine?.n ?? 0) >= 4) throw new RelayError(429, "TourLimit", "You've taken the tour a few times this hour. Try again later.");

  const planId = await tourPlan(ctx);
  const pk = generatePrivateKey();
  const me = privateKeyToAccount(pk);
  const t: TourRow = { id: crypto.randomUUID(), pk, address: lower(me.address), sub_id: null, nudged_period: -1, steps: "[]", created_at: now() };
  await ctx.env.DB.prepare("INSERT INTO tours (id, pk, address, ip, created_at) VALUES (?, ?, ?, ?, ?)").bind(t.id, pk, t.address, ip, t.created_at).run();

  // Exactly two payments: the first one now, and one renewal. The third will fail on its own.
  const fund = await bankTransfer(ctx, me.address, TOUR_PRICE * 2n);
  // Wait until the node we read from sees the money, so the subscribe isn't refused for a stale balance.
  for (let i = 0; i < 10; i++) {
    const bal = await ctx.client.readContract({ address: ctx.dep.token, abi: tokenAbi, functionName: "balanceOf", args: [me.address] }).catch(() => 0n);
    if (bal >= TOUR_PRICE * 2n) break;
    await new Promise((res) => setTimeout(res, 1500));
  }
  await record(ctx, t, { step: "funded", txHash: fund.transactionHash, at: now(), ok: true, note: "0.10 tUSD8 from the tour bank" });

  const at = await chainNow(ctx);
  const m: Mandate = {
    subscriber: me.address,
    planId: BigInt(planId),
    price: TOUR_PRICE,
    period: BigInt(TOUR_PERIOD),
    grace: BigInt(TOUR_GRACE),
    maxPeriods: TOUR_MAX_PERIODS,
    nonce: randomNonce(),
    deadline: BigInt(at + 600),
  };
  const mandateSig = await me.signTypedData(mandateTypedData(ctx.chain.id, ctx.dep.renew, m));
  const nonce = await ctx.client.readContract({ address: ctx.dep.token, abi: tokenAbi, functionName: "nonces", args: [me.address] });
  const value = TOUR_PRICE * TOUR_MAX_PERIODS;
  const permitSig = await me.signTypedData(permitTypedData(ctx.chain.id, ctx.dep.token, me.address, ctx.dep.renew, value, nonce, BigInt(at + 600)));
  const sub = await relay(ctx, "tour-subscribe", {
    address: ctx.dep.renew,
    abi: renewAbi,
    functionName: "subscribe",
    args: [m, mandateSig, { value, deadline: BigInt(at + 600), signature: permitSig }],
  });
  const ev = parseEventLogs({ abi: renewAbi, logs: sub.logs, eventName: "Subscribed" })[0];
  const subId = ev ? Number(ev.args.subId) : await subIdFrom(ctx, sub.transactionHash);
  t.sub_id = subId;
  await ctx.env.DB.prepare("UPDATE tours SET sub_id = ? WHERE id = ?").bind(subId, t.id).run();
  await record(ctx, t, { step: "subscribed", txHash: sub.transactionHash, at: now(), ok: true, note: "Two signatures, no gas. Period 1 paid." });
  return tourState(ctx, t.id);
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
  if (!due || Number(k) <= t.nudged_period) return;
  const claimed = await ctx.env.DB.prepare("UPDATE tours SET nudged_period = ? WHERE id = ? AND nudged_period < ?").bind(Number(k), t.id, Number(k)).run();
  if (!claimed.meta.changes) return;
  t.nudged_period = Number(k);
  await chargeBatch(ctx, [t.sub_id]);
}

export async function tourState(ctx: Ctx, id: string, opts: { nudge?: boolean } = {}) {
  const t = await load(ctx, id);
  if (opts.nudge) await nudge(ctx, t).catch((e) => console.error("[tour] nudge", e));
  const balance = await ctx.client.readContract({ address: ctx.dep.token, abi: tokenAbi, functionName: "balanceOf", args: [getAddress(t.address)] });
  return {
    id: t.id,
    address: getAddress(t.address),
    subId: t.sub_id,
    balance: balance.toString(),
    price: TOUR_PRICE.toString(),
    period: TOUR_PERIOD,
    grace: TOUR_GRACE,
    steps: JSON.parse(t.steps) as StepRecord[],
    expiresAt: t.created_at + TOUR_TTL,
    serverTime: await chainNow(ctx),
  };
}

/** The bank tops the wallet up, then "Pay now" collects the open period right away. */
export async function tourTopUp(ctx: Ctx, id: string) {
  const t = await load(ctx, id);
  if (t.sub_id == null) throw new RelayError(400, "TourNotStarted", "The tour hasn't subscribed yet.");
  const fund = await bankTransfer(ctx, getAddress(t.address), TOUR_PRICE);
  await record(ctx, t, { step: "topped_up", txHash: fund.transactionHash, at: now(), ok: true, note: "0.05 tUSD8 added" });
  const [due] = await ctx.client.readContract({ address: ctx.dep.renew, abi: renewAbi, functionName: "isDue", args: [BigInt(t.sub_id)] });
  if (due) {
    const paid = await relay(ctx, "tour-pay-now", { address: ctx.dep.renew, abi: renewAbi, functionName: "charge", args: [BigInt(t.sub_id)] });
    await record(ctx, t, { step: "paid_now", txHash: paid.transactionHash, at: now(), ok: true, note: "Recovered: the failed period is paid" });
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
