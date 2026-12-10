"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { ActivityEvent, CellState, Status, TimelineCell } from "@/lib/api";
import { explain } from "@/lib/errors";
import { clock, short, txUrl, usd, when } from "@/lib/format";
import { BlockIcon, CheckIcon, ClockIcon, CopyIcon, CrossIcon, DashIcon, ExternalIcon, RetryIcon, WarnIcon } from "./Icons";

// ---------- status ----------

const STATUS: Record<Status, { tone: string; label: string; icon: ReactNode; line: string }> = {
  Active: { tone: "good", label: "Active", icon: <CheckIcon />, line: "Paid up. Renews by itself." },
  PastDue: { tone: "warn", label: "Past due", icon: <WarnIcon />, line: "This period isn't paid yet. Retrying, and access stays on during the grace window." },
  Lapsed: { tone: "slate", label: "Skipped a period", icon: <DashIcon />, line: "The last period wasn't paid in time, so it was skipped. It will never be charged later. The next one renews as normal." },
  Cancelled: { tone: "slate", label: "Cancelled", icon: <CrossIcon />, line: "Cancelled. Nothing more can be taken, and that's enforced on chain." },
  Ended: { tone: "slate", label: "Ended", icon: <CheckIcon />, line: "All periods are done, or the business ended it." },
};

export function StatusPill({ status }: { status: Status }) {
  const s = STATUS[status] ?? STATUS.Ended;
  return (
    <span className={`pill ${s.tone}`}>
      {s.icon}
      {s.label}
    </span>
  );
}
export const statusLine = (s: Status) => STATUS[s]?.line ?? "";

/**
 * The contract calls a period "past due" from the second it opens until it's paid. Renew usually
 * collects it within a few seconds, so until a charge has actually failed we say "Renewing".
 */
export function shownStatus(status: Status, cells?: TimelineCell[]): Status | "Renewing" {
  if (status !== "PastDue" || !cells) return status;
  const cur = cells.find((c) => c.state === "due" || c.state === "failing");
  return cur && cur.state === "due" ? "Renewing" : status;
}

export function LiveStatusPill({ status, cells }: { status: Status; cells?: TimelineCell[] }) {
  const s = shownStatus(status, cells);
  if (s === "Renewing") return <span className="pill accent"><span className="spinner" style={{ width: 10, height: 10 }} /> Renewing</span>;
  return <StatusPill status={s} />;
}

export const liveStatusLine = (status: Status, cells?: TimelineCell[]) =>
  shownStatus(status, cells) === "Renewing" ? "This period just opened. Renew is collecting it now; it takes a few seconds." : statusLine(status);

// ---------- money ----------

export function Amount({ value, big, unit = "tUSD8" }: { value: string | number | bigint | null | undefined; big?: boolean; unit?: string }) {
  return (
    <span className={`amount${big ? " big" : ""}`}>
      {usd(value)}
      <span className="unit">{unit}</span>
    </span>
  );
}

// ---------- proof ----------

export function Proof({ tx, label = "On-chain proof" }: { tx?: string | null; label?: string }) {
  const url = txUrl(tx);
  if (!tx) return null;
  if (!url) return <span className="proof mono" title={tx}>{short(tx)}</span>;
  return (
    <a className="proof" href={url} target="_blank" rel="noreferrer" title={tx}>
      {label} <ExternalIcon />
    </a>
  );
}

// ---------- timeline ----------

const CELL: Record<CellState, { icon: ReactNode; label: string }> = {
  paid: { icon: <CheckIcon />, label: "Paid" },
  recovered: { icon: <RetryIcon />, label: "Paid after a retry" },
  failing: { icon: <WarnIcon />, label: "Not paid yet, retrying" },
  due: { icon: <ClockIcon />, label: "Due now" },
  lapsed: { icon: <DashIcon />, label: "Skipped (not paid in time, never charged later)" },
  skipped: { icon: <CrossIcon />, label: "Not owed (cancelled)" },
  future: { icon: null, label: "Upcoming" },
};

export function Timeline({ cells, fresh }: { cells: TimelineCell[]; fresh?: Set<number> }) {
  return (
    <div className="timeline" role="list" aria-label="Renewal timeline">
      {cells.map((c) => {
        const meta = CELL[c.state];
        const tx = c.paidTx ?? c.failTxs.at(-1);
        const title = `Period ${c.period + 1} · ${meta.label}${c.paidAt ? ` · ${when(c.paidAt, true)}` : ` · from ${when(c.startsAt, true)}`}${c.failures ? ` · ${c.failures} failed attempt${c.failures > 1 ? "s" : ""}` : ""}`;
        const cls = `cell ${c.state}${fresh?.has(c.period) ? " new" : ""}`;
        const inner = (
          <>
            {meta.icon ?? <span>{c.period + 1}</span>}
            {c.failures > 0 && (c.state === "failing" || c.state === "recovered") ? <span className="badge">{c.failures}</span> : null}
            <span className="sr-only">{title}</span>
          </>
        );
        const url = txUrl(tx);
        return url ? (
          <a key={c.period} role="listitem" className={cls} href={url} target="_blank" rel="noreferrer" title={title}>
            {inner}
          </a>
        ) : (
          <span key={c.period} role="listitem" className={cls} title={title}>
            {inner}
          </span>
        );
      })}
    </div>
  );
}

export function TimelineLegend() {
  return (
    <div className="legend">
      <span><i className="cell paid" style={{ width: 12, height: 12 }} /> paid</span>
      <span><i className="cell failing" style={{ width: 12, height: 12 }} /> retrying</span>
      <span><i className="cell recovered" style={{ width: 12, height: 12 }} /> recovered</span>
      <span><i className="cell lapsed" style={{ width: 12, height: 12 }} /> skipped</span>
      <span><i className="cell future" style={{ width: 12, height: 12 }} /> upcoming</span>
    </div>
  );
}

// ---------- consent ----------

export function ConsentCard({
  business,
  plan,
  price,
  periodText,
  graceText,
  periods,
  signed,
}: {
  business: string;
  plan: string;
  price: string;
  periodText: string;
  graceText: string;
  periods: number;
  signed?: boolean;
}) {
  const every = /^\d/.test(periodText) ? `once every ${periodText}` : `once a ${periodText}`;
  return (
    <div className="card soft stack" aria-label="What you're agreeing to">
      <div className="row between">
        <h3>{signed ? "What you agreed to" : "What you're agreeing to"}</h3>
        <span className="pill accent">Enforced on chain</span>
      </div>
      <p>
        <strong>{business}</strong> can take <strong>up to {usd(price)} tUSD8 {every}</strong> for <strong>{periods} {periods === 1 ? "period" : "periods"}</strong>
        {" "}({usd(BigInt(price) * BigInt(periods))} tUSD8 at most, in total) for <strong>{plan}</strong>.
      </p>
      <ul className="stack small" style={{ margin: 0, paddingLeft: 18, gap: 4 }}>
        <li>It can <strong>never</strong> take more than that, take twice in a period, or take anything after you cancel.</li>
        <li>If a payment fails, it&apos;s retried for {graceText}. After that the period is skipped, never charged later.</li>
        <li>Cancel any time with one signature. No gas, no fee.</li>
      </ul>
    </div>
  );
}

// ---------- countdown ----------

export function Countdown({ target, now, total, label = "next renewal" }: { target: number | null; now: number; total: number; label?: string }) {
  const size = 92;
  const r = 40;
  const C = 2 * Math.PI * r;
  const left = target ? Math.max(0, target - now) : 0;
  const frac = target ? Math.min(1, left / Math.max(1, total)) : 0;
  return (
    <div className="ring" style={{ width: size, height: size }} role="timer" aria-label={`${label} in ${clock(left)}`}>
      <svg width={size} height={size}>
        <circle className="track" cx={size / 2} cy={size / 2} r={r} strokeWidth="6" fill="none" />
        <circle className="bar" cx={size / 2} cy={size / 2} r={r} strokeWidth="6" fill="none" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - frac)} />
      </svg>
      <div className="label">
        <b>{target ? (left > 0 ? clock(left) : "now") : "—"}</b>
        <small>{label}</small>
      </div>
    </div>
  );
}

/** A clock that ticks every second, aligned to the chain time the server reported. */
export function useChainClock(serverTime?: number) {
  const [offset, setOffset] = useState(0);
  const [t, setT] = useState(() => Math.floor(Date.now() / 1000));
  const last = useRef(0);
  useEffect(() => {
    if (!serverTime) return;
    // The server reports the latest block's time, which trails real time by up to a block or two.
    // Taking each report as-is made countdowns jump back and forth by a few seconds, so only a real
    // difference between this device's clock and the chain's (over 20 s) moves the offset.
    const o = serverTime - Math.floor(Date.now() / 1000);
    setOffset((cur) => (Math.abs(o - cur) > 20 ? o : cur));
  }, [serverTime]);
  useEffect(() => {
    const id = setInterval(() => setT(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  // Never tick backwards.
  const v = Math.max(t + offset, last.current);
  last.current = v;
  return v;
}

// ---------- async action button ----------

export function ActionButton({
  run,
  children,
  className = "btn",
  pendingLabel = "Waiting…",
  onDone,
  disabled,
  confirm,
  doneLabel,
}: {
  run: () => Promise<{ txHash?: string | null } | void | unknown>;
  children: ReactNode;
  className?: string;
  pendingLabel?: string;
  onDone?: (r: unknown) => void;
  disabled?: boolean;
  confirm?: string | { title: string; body?: string; yes: string; no?: string; tone?: "danger" | "neutral" };
  /** Shown briefly after success, with the transaction link when there is one. */
  doneLabel?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<{ tx: string | null } | null>(null);
  useEffect(() => {
    if (!ok) return;
    const id = setTimeout(() => setOk(null), 6000);
    return () => clearTimeout(id);
  }, [ok]);
  useEffect(() => {
    if (!err) return;
    const id = setTimeout(() => setErr(null), 12000);
    return () => clearTimeout(id);
  }, [err]);
  const go = async () => {
    setAsking(false);
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      const r = await run();
      const h = (r as { txHash?: string } | undefined)?.txHash ?? null;
      if (h || doneLabel) setOk({ tx: h });
      onDone?.(r);
    } catch (e) {
      console.error(e);
      setErr(explain(e));
    } finally {
      setBusy(false);
    }
  };
  const c = typeof confirm === "string" ? { title: confirm, yes: "Yes, go ahead" } : confirm;
  return (
    <span className="stack act" style={{ gap: 6 }}>
      <button className={className} disabled={busy || disabled || asking} onClick={() => (c ? setAsking(true) : go())}>
        {busy ? <><span className="spinner" /> {pendingLabel}</> : children}
      </button>
      {asking && c ? <ConfirmDialog c={c} onYes={go} onNo={() => setAsking(false)} /> : null}
      {err ? <span className="small fade-msg" style={{ color: "var(--bad)" }} role="alert">{err}</span> : null}
      {ok ? (
        <span className="small fade-msg ok-msg" role="status">
          <CheckIcon /> {doneLabel ?? "Done."} {ok.tx ? <Proof tx={ok.tx} label="See it on chain" /> : null}
        </span>
      ) : null}
    </span>
  );
}

/** A centred dialog over the page, so asking never pushes the layout around. */
function ConfirmDialog({ c, onYes, onNo }: { c: { title: string; body?: string; yes: string; no?: string; tone?: "danger" | "neutral" }; onYes: () => void; onNo: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onNo(); };
    window.addEventListener("keydown", k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", k); document.body.style.overflow = prev; };
  }, [onNo]);
  const danger = (c.tone ?? "danger") === "danger";
  return createPortal(
    <div className="dialog-back" onClick={onNo}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-label={c.title} onClick={(e) => e.stopPropagation()}>
        <h3>{c.title}</h3>
        {c.body ? <p className="small muted">{c.body}</p> : null}
        <div className="row dialog-actions">
          <button className="btn ghost" onClick={onNo}>{c.no ?? "Not now"}</button>
          <button className={`btn ${danger ? "danger-solid" : "primary"}`} onClick={onYes} autoFocus>{c.yes}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** A message that goes away by itself after a few seconds. */
export function useFlash(ms = 5000) {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!msg) return;
    const id = setTimeout(() => setMsg(null), ms);
    return () => clearTimeout(id);
  }, [msg, ms]);
  return [msg, setMsg] as const;
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      className="btn sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setOk(true);
        setTimeout(() => setOk(false), 1500);
      }}
    >
      {ok ? <CheckIcon /> : <CopyIcon />} {ok ? "Copied" : label}
    </button>
  );
}

export function Code({ children }: { children: string }) {
  return (
    <div className="copy">
      <pre className="code">{children}</pre>
      <CopyButton text={children} />
    </div>
  );
}

// ---------- activity ----------

export function describe(e: ActivityEvent, names?: Map<number, string>): { tone: string; icon: ReactNode; text: string } {
  const plan = e.plan_id != null ? names?.get(e.plan_id) ?? `plan #${e.plan_id}` : "a plan";
  const who = short(e.subscriber);
  switch (e.name) {
    case "Subscribed":
      return { tone: "accent", icon: <CheckIcon />, text: `${who} subscribed to ${plan}` };
    case "Charged":
      return e.period_index === 0
        ? { tone: "good", icon: <CheckIcon />, text: `First payment of ${usd(e.amount)} tUSD8 from ${who}` }
        : { tone: "good", icon: <RetryIcon />, text: `Renewed: ${usd(e.amount)} tUSD8 from ${who} (period ${(e.period_index ?? 0) + 1})` };
    case "ChargeFailed":
      return { tone: "warn", icon: <WarnIcon />, text: `Couldn't collect from ${who}: ${reasonText(e.reason)}. Will retry.` };
    case "Cancelled":
      return { tone: "slate", icon: <CrossIcon />, text: `${who} cancelled ${plan}` };
    case "EndedByMerchant":
      return { tone: "slate", icon: <CrossIcon />, text: `Business ended ${who}'s subscription` };
    case "PlanCreated":
      return { tone: "accent", icon: <CheckIcon />, text: `New plan: ${plan}` };
    case "AccountCreated":
      return { tone: "accent", icon: <CheckIcon />, text: `Agent account created` };
    default:
      return { tone: "slate", icon: <BlockIcon />, text: e.name };
  }
}

export function reasonText(r?: string | null): string {
  switch (r) {
    case "InsufficientBalance":
    case "2":
      return "balance too low";
    case "InsufficientAllowance":
    case "3":
      return "approval too low";
    case "TransferFailed":
    case "4":
      return "transfer failed";
    case "NotDue":
    case "1":
      return "nothing due";
    default:
      return r ?? "unknown";
  }
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="card soft center muted" style={{ padding: 28 }}>{children}</div>;
}

export function useFresh<T>(items: T[] | undefined, key: (t: T) => number): Set<number> {
  const seen = useRef<Set<number> | null>(null);
  const [fresh, setFresh] = useState<Set<number>>(new Set());
  useEffect(() => {
    if (!items) return;
    const ids = new Set(items.map(key));
    if (seen.current) {
      const n = new Set([...ids].filter((i) => !seen.current!.has(i)));
      if (n.size) setFresh(n);
    }
    seen.current = ids;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);
  return fresh;
}
