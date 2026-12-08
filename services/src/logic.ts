/**
 * Pure mirrors of Renew's on-chain rules, so the API can answer quickly without an RPC call per row.
 * The contract stays authoritative: the billing assistant re-checks `isDue` on chain before charging.
 */

export interface SubRow {
  id: number;
  plan_id: number;
  merchant: string;
  subscriber: string;
  price: string;
  period: number;
  grace: number;
  max_periods: number;
  start_at: number;
  paid_through: number;
  cancelled: number;
  cancelled_at?: number | null;
  ended_by_merchant?: number;
  tx_hash?: string;
}

export type Status = "Active" | "PastDue" | "Lapsed" | "Cancelled" | "Ended";

export function periodIndex(s: SubRow, t: number): number {
  return Math.floor((t - s.start_at) / s.period);
}

export function periodStart(s: SubRow, k: number): number {
  return s.start_at + k * s.period;
}

/** Same as Renew.status(). */
export function statusOf(s: SubRow, t: number): Status {
  if (s.cancelled) return "Cancelled";
  const k = periodIndex(s, t);
  if (k >= s.max_periods) return "Ended";
  if (k < s.paid_through) return "Active";
  if (t <= periodStart(s, k) + s.grace) return "PastDue";
  return "Lapsed";
}

/** Same as Renew._due(): is period k chargeable right now? */
export function dueOf(s: SubRow, t: number): { due: boolean; k: number } {
  const k = periodIndex(s, t);
  const due = !s.cancelled && k < s.max_periods && k >= s.paid_through && t <= periodStart(s, k) + s.grace;
  return { due, k };
}

/** Same as Renew.nextChargeAt(): 0 if nothing more will be charged. */
export function nextChargeAt(s: SubRow, t: number): number {
  if (s.cancelled) return 0;
  const k = periodIndex(s, t);
  let n: number;
  if (k >= s.paid_through && t <= periodStart(s, k) + s.grace) n = k;
  else n = Math.max(k + 1, s.paid_through);
  if (n >= s.max_periods) return 0;
  return periodStart(s, n);
}

/** Same as Renew.remainingCommitment(). */
export function remainingCommitment(s: SubRow, t: number): bigint {
  if (s.cancelled) return 0n;
  const k = periodIndex(s, t);
  if (k >= s.max_periods) return 0n;
  let from = k < s.paid_through ? s.paid_through : k;
  if (from === k && t > periodStart(s, k) + s.grace) from = k + 1;
  if (from >= s.max_periods) return 0n;
  return BigInt(s.max_periods - from) * BigInt(s.price);
}

/**
 * How long the billing assistant waits between attempts for a failed period.
 * A quarter of the grace window, between 30 seconds and 6 hours:
 * a 2-minute demo grace retries every 30 s, a 3-day grace every 6 h.
 */
export function retryInterval(grace: number): number {
  return Math.min(6 * 3600, Math.max(30, Math.floor(grace / 4)));
}

/** How early to warn a subscriber whose wallet can't cover the next renewal. */
export function reminderLead(period: number): number {
  return Math.min(3 * 86400, Math.max(60, Math.floor(period / 3)));
}

export interface ChargeEv {
  name: "Charged" | "ChargeFailed";
  period_index: number;
  tx_hash: string;
  ts: number;
  amount?: string | null;
  reason?: string | null;
}

export type CellState = "paid" | "recovered" | "failing" | "due" | "lapsed" | "future" | "skipped";

export interface TimelineCell {
  period: number;
  startsAt: number;
  graceEndsAt: number;
  state: CellState;
  failures: number;
  paidTx?: string;
  paidAt?: number;
  failTxs: string[];
  lastReason?: string;
}

/**
 * One cell per period, for the renewal timeline in the app and the merchant dashboard.
 * `extra` future periods are appended after the current one (bounded by maxPeriods).
 */
export function timeline(s: SubRow, events: ChargeEv[], t: number, extra = 3): TimelineCell[] {
  const k = Math.min(periodIndex(s, t), s.max_periods - 1);
  const last = Math.min(s.max_periods - 1, k + (s.cancelled ? 0 : extra));
  const cells: TimelineCell[] = [];
  const cancelledAt = s.cancelled ? (s.cancelled_at ?? t) : Infinity;
  for (let p = 0; p <= last; p++) {
    const startsAt = periodStart(s, p);
    const graceEndsAt = startsAt + s.grace;
    const evs = events.filter((e) => e.period_index === p);
    const paid = evs.find((e) => e.name === "Charged");
    const fails = evs.filter((e) => e.name === "ChargeFailed");
    const cell: TimelineCell = {
      period: p,
      startsAt,
      graceEndsAt,
      state: "future",
      failures: fails.length,
      failTxs: fails.map((f) => f.tx_hash),
      lastReason: fails.at(-1)?.reason ?? undefined,
    };
    if (paid) {
      cell.state = fails.length > 0 ? "recovered" : "paid";
      cell.paidTx = paid.tx_hash;
      cell.paidAt = paid.ts;
    } else if (cancelledAt <= graceEndsAt) {
      // cancelled before this period could be collected: nothing is owed for it
      cell.state = "skipped";
    } else if (startsAt > t) {
      cell.state = "future";
    } else if (t <= graceEndsAt) {
      cell.state = fails.length > 0 ? "failing" : "due";
    } else {
      cell.state = "lapsed";
    }
    cells.push(cell);
  }
  return cells;
}

/** Monthly-equivalent revenue of one subscription (period-normalised to 30 days). */
export function monthlyEquivalent(price: bigint, period: number): bigint {
  return (price * 2_592_000n) / BigInt(period);
}
