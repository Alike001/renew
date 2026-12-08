import { formatUsd8 } from "@aevum-kit/aevum";
import { EXPLORER } from "./env";

export const usd = (v: string | number | bigint | null | undefined, min = 2) => (v == null ? "—" : formatUsd8(BigInt(v), min));
export const short = (a?: string | null) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
export const txUrl = (h?: string | null) => (h && EXPLORER ? `${EXPLORER}/tx/${h}` : null);
export const addrUrl = (a?: string | null) => (a && EXPLORER ? `${EXPLORER}/address/${a}` : null);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "8 Dec, 14:03" in the viewer's local time. */
export function when(ts?: number | null, withSeconds = false): string {
  if (!ts) return "—";
  const d = new Date(ts * 1000);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = withSeconds ? `:${String(d.getSeconds()).padStart(2, "0")}` : "";
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${hh}:${mm}${ss}`;
}

/** "in 2 min", "3 h ago", "now". */
export function relative(ts: number | null | undefined, nowTs: number): string {
  if (!ts) return "—";
  const d = ts - nowTs;
  const a = Math.abs(d);
  const s = a < 5 ? "now" : a < 60 ? `${a}s` : a < 3600 ? `${Math.round(a / 60)} min` : a < 86400 ? `${Math.round(a / 3600)} h` : `${Math.round(a / 86400)} d`;
  if (s === "now") return "now";
  return d > 0 ? `in ${s}` : `${s} ago`;
}

/** "1:05" countdown. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** "every 3 minutes" / "every month" */
export const every = (periodText: string) => (/^\d/.test(periodText) ? `every ${periodText}` : `every ${periodText}`);

export const planName = (p?: { metadata?: { name?: string } } | null, id?: number) => p?.metadata?.name ?? (id != null ? `Plan #${id}` : "Plan");
