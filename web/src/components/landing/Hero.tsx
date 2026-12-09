"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useApi, useConfig, type ActivityEvent, type SubDetail } from "@/lib/api";
import { relative, short, txUrl, usd } from "@/lib/format";
import { ArrowIcon, CheckIcon } from "@/components/Icons";
import { RenewCard } from "@/components/RenewCard";
import { DECLINES, TX } from "./data";

interface Stats {
  subscriptions: number;
  renewals: number;
  failedAttempts: number;
  recovered: number;
  volume: string;
}

export function Hero() {
  const { data: cfg } = useConfig();
  const live = cfg?.demo.livePlan ?? 4;
  const stats = useApi<Stats>("/v1/stats", { refetchMs: 15000 });
  const activity = useApi<{ events: ActivityEvent[] }>("/v1/activity?limit=60", { refetchMs: 8000 });
  const lastRenewal = activity.data?.events.find((e) => e.name === "Charged" && (e.period_index ?? 0) > 0);
  const detail = useApi<SubDetail>(lastRenewal?.sub_id != null ? `/v1/subscriptions/${lastRenewal.sub_id}` : null, { refetchMs: 15000 });
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  return (
    <section className="night hero2">
      <div className="shell">
        <div className="hero-grid">
          <div className="stack-lg">
            <span className="chip"><span className="dot live" /> Live on QDay Aevum · paid in tUSD8</span>
            <h1>
              Your naira card got <span className="strike">declined</span>.<br />
              Your subscription <span className="glow">renews anyway.</span>
            </h1>
            <p className="lead">
              Pay for AI tools, music and software with the dollar stablecoins you already hold. Sign once. Renew charges each period by itself, warns you before you run
              short, and stops the second you cancel. The contract makes sure no business ever takes more than you agreed.
            </p>
            <div className="row">
              <Link className="btn mint lg" href="/try">Try it free, no wallet <ArrowIcon /></Link>
              <Link className="btn night-ghost lg" href={`/pay/${live}`}>Subscribe with my wallet</Link>
            </div>
            <span className="hero-note">3 minutes, in your browser, on real Aevum transactions you can open. Test tokens only.</span>
          </div>
          <TwoWays lastTx={lastRenewal?.tx_hash ?? TX.renew} />
        </div>

        <div className="loop" aria-label="The latest real renewal on Aevum">
          <div className="who">
            <span className="tiny muted">Latest renewal on Aevum</span>
            <b>{detail.data?.subscription.plan?.name ?? "Quill Pro"}</b>
            <span className="tiny muted">{detail.data ? `${usd(detail.data.subscription.price)} tUSD8 · subscription #${detail.data.subscription.id}` : "loading…"}</span>
          </div>
          <div className="steps">
            <LoopStep tx={detail.data?.subscription.txHash} label="Signed once" />
            <span className="bar" />
            <LoopStep tx={lastRenewal?.tx_hash} label={lastRenewal ? `Renewed by itself · period ${(lastRenewal.period_index ?? 0) + 1}` : "Renewed by itself"} />
            <span className="bar" />
            <LoopStep tx={lastRenewal?.tx_hash} label={lastRenewal?.merchant ? `Paid ${short(lastRenewal.merchant)}` : "Business paid"} />
          </div>
          <div className="when">
            {lastRenewal ? <>{relative(lastRenewal.ts, now)}<br />nobody clicked anything</> : "waiting for the chain…"}
          </div>
        </div>
      </div>
      <div className="shell">
        <div className="stats2" aria-label="Counted from the contract's events">
          <div><b>{stats.data?.subscriptions ?? "·"}</b><span>subscriptions on Aevum</span></div>
          <div><b>{stats.data?.renewals ?? "·"}</b><span>renewals nobody clicked</span></div>
          <div><b>{stats.data?.recovered ?? "·"}</b><span>recovered after a short balance</span></div>
          <div><b>{stats.data ? usd(stats.data.volume) : "·"}</b><span>tUSD8 paid through Renew</span></div>
        </div>
      </div>
    </section>
  );
}

function LoopStep({ tx, label }: { tx?: string | null; label: string }) {
  const url = txUrl(tx);
  const inner = (<><i><CheckIcon /></i>{label}</>);
  return url ? <a className="st" href={url} target="_blank" rel="noreferrer" title="Open on the Aevum explorer">{inner}</a> : <span className="st">{inner}</span>;
}

/** The same renewal, two ways: a naira card declined for a rotating real reason; a Renew card renewed. */
function TwoWays({ lastTx }: { lastTx: string }) {
  const [i, setI] = useState(0);
  const [phase, setPhase] = useState<"try" | "done">("try");
  useEffect(() => {
    const a = setTimeout(() => setPhase("done"), 1100);
    const b = setTimeout(() => {
      setPhase("try");
      setI((n) => (n + 1) % DECLINES.length);
    }, 4200);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [i]);
  const d = DECLINES[i];
  return (
    <div className="twoways" aria-label="The same renewal, paid two ways">
      <div className="lane">
        <div className="lane-label"><b>Naira debit card</b><span>renewal day</span></div>
        <RenewCard
          variant="naira"
          issuer="Naira debit card"
          number="•••• 4821"
          title="ChatGPT Plus"
          amount="20.00"
          unit="USD"
          every="a month"
          stamp={phase === "done" ? { text: "Declined", tone: "bad", sub: d.short } : null}
          footLeft={phase === "try" ? "Charging…" : "Subscription paused"}
          footRight="VALID 09/28"
          key={`n-${i}-${phase}`}
          className={phase === "done" ? "shake" : ""}
        />
        <div className="why-line" aria-live="polite">{phase === "done" ? `✕ ${d.problem}.` : " "}</div>
      </div>
      <div className="lane">
        <div className="lane-label"><b>Renew card</b><span>same day</span></div>
        <RenewCard
          issuer="Locked to one business"
          number="0 gas"
          title="AI writer, monthly"
          amount="20.00"
          every="a month · up to 12 times"
          pips={["paid", "paid", "paid", phase === "done" ? "paid" : "due", "future", "future", "future", "future", "future", "future", "future", "future"]}
          stamp={phase === "done" ? { text: "Renewed", tone: "good", sub: "from your own wallet" } : null}
          footLeft={phase === "try" ? "Renewing…" : "Next renewal in 30 days"}
          footRight={<a href={txUrl(lastTx) ?? "#"} target="_blank" rel="noreferrer" style={{ color: "inherit" }}>tx {short(lastTx)}</a>}
          key={`r-${i}-${phase}`}
        />
        <div className="why-line ok">{phase === "done" ? `✓ ${d.fix}.` : " "}</div>
      </div>
    </div>
  );
}
