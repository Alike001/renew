import type { ReactNode } from "react";
import type { CellState } from "@/lib/api";

export type CardVariant = "renew" | "naira" | "agent";
export type StampTone = "good" | "bad" | "warn" | "slate";

export interface RenewCardProps {
  variant?: CardVariant;
  /** Small line at the top: the business, or the bank for a naira card. */
  issuer: string;
  /** The subscription's name. */
  title: string;
  /** Formatted amount, e.g. "0.10". */
  amount: string;
  unit?: string;
  /** "every 3 minutes", "a month". */
  every?: string;
  /** Card "number": "Sub #4", "•••• 4821". */
  number?: string;
  stamp?: { text: string; tone: StampTone; sub?: string } | null;
  /** One pip per period. */
  pips?: CellState[];
  footLeft?: ReactNode;
  footRight?: ReactNode;
  closed?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * The one picture of Renew: a subscription is a card locked to one business,
 * with a limit per period, a number of periods, and a way to close it.
 */
export function RenewCard({ variant = "renew", issuer, title, amount, unit = "tUSD8", every, number, stamp, pips, footLeft, footRight, closed, className = "", style }: RenewCardProps) {
  return (
    <div className={`rcard ${variant}${closed ? " closed" : ""} ${className}`} style={style} role="group" aria-label={`${title}, ${amount} ${unit} ${every ?? ""}${stamp ? `, ${stamp.text}` : ""}`}>
      <div className="rc-top">
        <span className="rc-mark" aria-hidden="true">{variant === "naira" ? <NairaMark /> : variant === "agent" ? <AgentMark /> : <LoopMark />}</span>
        <span className="rc-issuer">{issuer}</span>
        {number ? <span className="rc-number mono">{number}</span> : null}
      </div>
      <div className="rc-mid">
        <span className="rc-title">{title}</span>
        <span className="rc-amount">
          <b className="num">{amount}</b> <small>{unit}</small>
          {every ? <em>{every}</em> : null}
        </span>
      </div>
      {pips?.length ? (
        <div className="rc-pips" aria-label={`${pips.filter((p) => p === "paid" || p === "recovered").length} of ${pips.length} periods paid`}>
          {pips.map((p, i) => <i key={i} className={p} />)}
        </div>
      ) : null}
      <div className="rc-foot">
        <span>{footLeft}</span>
        <span>{footRight}</span>
      </div>
      {stamp ? (
        <div className={`rc-stamp ${stamp.tone} stamp-in`} aria-hidden="true">
          {stamp.text}
          {stamp.sub ? <small>{stamp.sub}</small> : null}
        </div>
      ) : null}
    </div>
  );
}

const LoopMark = () => (
  <svg viewBox="0 0 32 32" width="26" height="26">
    <path d="M22.5 12.2A7.5 7.5 0 1 0 23.4 17" stroke="currentColor" strokeWidth="2.6" fill="none" strokeLinecap="round" />
    <path d="M23.8 7.8v5h-5" stroke="currentColor" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="16" cy="16" r="2.6" fill="currentColor" />
  </svg>
);
const NairaMark = () => (
  <svg viewBox="0 0 32 32" width="30" height="24">
    <rect x="2" y="5" width="28" height="22" rx="4" fill="#d9c27a" />
    <path d="M2 12h28M2 20h28M11 5v22M21 5v22" stroke="#b49a4c" strokeWidth="1.2" />
  </svg>
);
const AgentMark = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
    <rect x="4" y="8" width="16" height="12" rx="3" />
    <path d="M12 4v4" />
    <circle cx="9" cy="14" r="1" fill="currentColor" />
    <circle cx="15" cy="14" r="1" fill="currentColor" />
  </svg>
);
