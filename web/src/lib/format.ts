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

/**
 * Notices are written once on the server, in UTC ("10 Dec, 09:15 UTC"), because Telegram has no
 * idea where the reader is. On the web we know: show those times in the viewer's own clock.
 */
export function localTimes(text: string): string {
  return text.replace(/\b(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec),? (\d{2}):(\d{2})(?::(\d{2}))? UTC\b/g, (m, d, mon, hh, mm) => {
    const y = new Date().getUTCFullYear();
    const ms = Date.UTC(y, MONTHS.indexOf(mon), Number(d), Number(hh), Number(mm));
    if (Number.isNaN(ms)) return m;
    return when(Math.floor(ms / 1000));
  });
}

/** 118 → "2 minutes", 21600 → "6 hours", 259200 → "3 days". */
export function duration(seconds: number): string {
  const unit = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  if (seconds >= 86400 && seconds % 86400 < 3600) return unit(Math.round(seconds / 86400), "day");
  if (seconds >= 3600) return unit(Math.round(seconds / 3600), "hour");
  if (seconds >= 60) return unit(Math.round(seconds / 60), "minute");
  return unit(seconds, "second");
}

/** Money for headline numbers: always two decimals (2.239745 → "2.24"). */
export const usd2 = (v: string | bigint | null | undefined) => (v == null ? "—" : (Number(BigInt(v)) / 1e6).toFixed(2));
