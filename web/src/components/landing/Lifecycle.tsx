"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { CellState } from "@/lib/api";
import { short, txUrl } from "@/lib/format";
import { ArrowIcon, ExternalIcon } from "@/components/Icons";
import { RenewCard, type StampTone } from "@/components/RenewCard";
import { TX } from "./data";

interface Step {
  title: string;
  line: string;
  say: string;
  pips: CellState[];
  stamp: { text: string; tone: StampTone; sub?: string } | null;
  closed?: boolean;
  notice?: { from: string; text: string };
  event: string;
  tx: string;
  bad?: boolean;
  foot: string;
}

const P = (s: string): CellState[] => s.split("").map((c) => ({ p: "paid", r: "recovered", f: "failing", d: "due", s: "skipped", _: "future" } as Record<string, CellState>)[c]);

/** Subscription #4 on Aevum, from the production tour: every step happened, every hash opens. */
const STEPS: Step[] = [
  {
    title: "Subscribe once",
    line: "Two signatures. No gas.",
    say: "You sign what you're agreeing to: this price, this often, at most this many times. A second signature lets Renew collect exactly that much tUSD8. The first period is paid in the same transaction.",
    pips: P("p____"),
    stamp: { text: "Active", tone: "good", sub: "first period paid" },
    event: "Subscribed + Charged(period 1)",
    tx: TX.subscribe,
    foot: "Cancel any time",
  },
  {
    title: "It renews by itself",
    line: "Nobody clicks anything.",
    say: "Renew's billing assistant charges each period the moment it's due, in batches. Anyone may call charge(), but the contract only lets it take what you signed, once per period.",
    pips: P("pp___"),
    stamp: { text: "Renewed", tone: "good" },
    notice: { from: "Renew · Tour plan renewed", text: "Paid 0.05 tUSD8 for Tour plan. Next renewal: in 1 minute." },
    event: "Charged(period 2)",
    tx: TX.renew,
    foot: "Next renewal in 1 min",
  },
  {
    title: "Short on the day",
    line: "Warned, kept on, retried.",
    say: "The wallet was short. A card would decline and pause you. Renew records the failure on chain, keeps your access on through the grace window, tells you how much to add, and retries.",
    pips: P("ppf__"),
    stamp: { text: "Past due", tone: "warn", sub: "access stays on" },
    notice: { from: "Renew, in Pidgin · Tour plan no fit renew", text: "We no fit collect 0.05 tUSD8 for Tour plan because money for your wallet no reach. We go try again soon. Top up before the grace window close make e no stop." },
    event: "ChargeFailed(InsufficientBalance)",
    tx: TX.failed,
    foot: "Grace window: 55 s left",
  },
  {
    title: "Recovered",
    line: "Top up, and it's paid.",
    say: "The subscriber topped up. The next retry collected the missed period, and the business's dashboard counts it as revenue recovered: money a card would have lost.",
    pips: P("ppr__"),
    stamp: { text: "Recovered", tone: "good", sub: "paid after a retry" },
    event: "Charged(period 3) after a failure",
    tx: TX.recovered,
    foot: "Back to normal",
  },
  {
    title: "Cancel in one tap",
    line: "One signature. Done.",
    say: "Cancelling is a signature, relayed for free. The card closes on chain: no email to support, no trusting the business to stop.",
    pips: P("pprss"),
    stamp: { text: "Closed", tone: "slate", sub: "by the subscriber" },
    closed: true,
    event: "Cancelled",
    tx: TX.cancel,
    foot: "Nothing more can be taken",
  },
  {
    title: "Then someone tries to charge",
    line: "The chain says no.",
    say: "A charge was sent anyway, after the cancel. The contract refused it. Open the transaction: the explorer shows the failure as ChargeNotPossible(NotDue). This is what “enforced on chain” looks like.",
    pips: P("pprss"),
    stamp: { text: "Refused", tone: "bad", sub: "ChargeNotPossible" },
    closed: true,
    event: "reverted: ChargeNotPossible(1)",
    tx: TX.refused,
    bad: true,
    foot: "0 tUSD8 moved",
  },
];

const DUR = 6000;

export function Lifecycle() {
  const [i, setI] = useState(0);
  const [auto, setAuto] = useState(true);
  useEffect(() => {
    if (!auto) return;
    const t = setTimeout(() => setI((n) => (n + 1) % STEPS.length), DUR);
    return () => clearTimeout(t);
  }, [i, auto]);
  const s = STEPS[i];
  const pick = (n: number) => {
    setAuto(false);
    setI(n);
  };
  return (
    <div className="life">
      <div className="stack-lg">
        <div className="life-steps" role="tablist" aria-label="A subscription, step by step" style={{ ["--dur" as string]: `${DUR}ms` }}>
          {STEPS.map((st, n) => (
            <button key={st.title} role="tab" aria-selected={n === i} onClick={() => pick(n)}>
              <span className="n">{n + 1}</span>
              <span className="t"><b>{st.title}</b><span>{st.line}</span></span>
              {auto ? <span className="prog"><i key={`${i}-${n}`} /></span> : null}
            </button>
          ))}
        </div>
        <Link className="btn primary lg" href="/try" style={{ alignSelf: "flex-start" }}>Run all six yourself, free <ArrowIcon /></Link>
      </div>
      <div className="stage" role="tabpanel" aria-live="polite">
        <div className="row between">
          <span className="eyebrow">Step {i + 1} of 6 · subscription #4</span>
          <span className="tiny muted">real, on Aevum testnet</span>
        </div>
        <RenewCard
          key={i}
          issuer="Renew live tour"
          number="Sub #4"
          title="Tour plan"
          amount="0.05"
          every="every minute · up to 5"
          pips={s.pips}
          stamp={s.stamp}
          closed={s.closed}
          footLeft={s.foot}
          footRight={short(s.tx)}
        />
        <p className="say fade-up" key={`say-${i}`}>{s.say}</p>
        {s.notice ? (
          <div className="notice-bubble fade-up" key={`n-${i}`}><b>{s.notice.from}</b>{s.notice.text}</div>
        ) : null}
        <a className={`chain${s.bad ? " bad" : ""}`} href={txUrl(s.tx) ?? "#"} target="_blank" rel="noreferrer" style={{ color: "inherit", textDecoration: "none" }}>
          <span>On chain: <code>{s.event}</code></span>
          <span className="row" style={{ gap: 6 }}>{short(s.tx)} <ExternalIcon /></span>
        </a>
      </div>
    </div>
  );
}
