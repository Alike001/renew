"use client";

import Link from "next/link";
import { useApi, type ActivityEvent } from "@/lib/api";
import { addrUrl, relative, short, txUrl, usd } from "@/lib/format";
import { repoUrl } from "@/lib/env";
import { ExternalIcon } from "@/components/Icons";
import { describe } from "@/components/ui";
import { ADDR, TX } from "@/components/landing/data";

interface Stats {
  subscriptions: number;
  renewals: number;
  failedAttempts: number;
  recovered: number;
  volume: string;
}

const GROUPS: { title: string; why: string; rows: [string, string][] }[] = [
  {
    title: "A subscription's whole life",
    why: "Subscription #4, from the live tour on production. Six transactions, one of them refused by the contract.",
    rows: [
      ["Subscribed with two signatures, first period paid, no gas", TX.subscribe],
      ["Renewed by itself, one minute later", TX.renew],
      ["Couldn't renew: balance too low, recorded as ChargeFailed", TX.failed],
      ["Recovered after a top-up", TX.recovered],
      ["Cancelled with one signature, no gas", TX.cancel],
      ["Charge sent after the cancel: refused, ChargeNotPossible(NotDue)", TX.refused],
    ],
  },
  {
    title: "Nobody clicked anything",
    why: "Subscription #1 ran all 20 periods; 19 were collected by the billing assistant on its own.",
    rows: [["The first automatic renewal", TX.firstAuto]],
  },
  {
    title: "An AI agent inside its rules",
    why: "An agent account made by the factory, funded by signature, then driven by Claude through the Renew MCP server.",
    rows: [
      ["Agent account created, gasless", TX.agentCreate],
      ["Funded by signature (EIP-3009 transferWithAuthorization)", TX.agentFund],
      ["The agent subscribed to a 0.05 tUSD8 plan, inside its policy", TX.agentSub],
      ["The agent cancelled it", TX.agentCancel],
    ],
  },
];

export default function ProofPage() {
  const stats = useApi<Stats>("/v1/stats", { refetchMs: 15000 });
  const activity = useApi<{ events: ActivityEvent[] }>("/v1/activity?limit=25", { refetchMs: 8000 });
  const plans = useApi<{ plans: { id: number; metadata: { name?: string } }[] }>("/v1/plans");
  const names = new Map((plans.data?.plans ?? []).map((p) => [p.id, p.metadata.name ?? `plan #${p.id}`]));
  const now = Math.floor(Date.now() / 1000);
  return (
    <main className="shell">
      <section className="stack" style={{ maxWidth: 760 }}>
        <span className="eyebrow">Proof</span>
        <h1>Don&apos;t take our word for it.</h1>
        <p className="lead">Every number on Renew is counted from the contract&apos;s own events on QDay Aevum. Every claim below is a transaction you can open.</p>
      </section>

      <section className="strip" aria-label="Counted from the contract's events">
        <div className="kpi"><span className="label">Subscriptions</span><span className="value">{stats.data?.subscriptions ?? "·"}</span><span className="hint">on Aevum, all time</span></div>
        <div className="kpi"><span className="label">Automatic renewals</span><span className="value">{stats.data?.renewals ?? "·"}</span><span className="hint">nobody clicked anything</span></div>
        <div className="kpi"><span className="label">Failed, then recovered</span><span className="value">{stats.data ? `${stats.data.recovered} / ${stats.data.failedAttempts}` : "·"}</span><span className="hint">recovered / failed attempts</span></div>
        <div className="kpi"><span className="label">Paid through Renew</span><span className="value">{stats.data ? usd(stats.data.volume) : "·"}</span><span className="hint">tUSD8</span></div>
      </section>

      {GROUPS.map((g) => (
        <section className="card stack" key={g.title}>
          <div className="stack" style={{ gap: 4 }}>
            <h2 style={{ fontSize: 24 }}>{g.title}</h2>
            <p className="small muted">{g.why}</p>
          </div>
          <div className="list">
            {g.rows.map(([label, tx]) => (
              <a key={tx} className="row between" href={txUrl(tx) ?? "#"} target="_blank" rel="noreferrer" style={{ color: "inherit", textDecoration: "none", flexWrap: "nowrap" }}>
                <span style={{ minWidth: 0, flex: 1 }}>{label}</span>
                <span className="row mono small muted" style={{ gap: 6, whiteSpace: "nowrap" }}>{short(tx)} <ExternalIcon /></span>
              </a>
            ))}
          </div>
        </section>
      ))}

      <div className="grid-2">
        <section className="card stack">
          <h3>Contracts (verified source)</h3>
          <div className="list small">
            {([["Renew", ADDR.renew], ["AgentAccountFactory", ADDR.factory], ["tUSD8 (FiatToken v2.2)", ADDR.token], ["Demo business", ADDR.merchant], ["Agent account", ADDR.agent]] as const).map(([n, a]) => (
              <a key={a} className="row between" href={addrUrl(a) ?? "#"} target="_blank" rel="noreferrer" style={{ color: "inherit", textDecoration: "none" }}>
                <span>{n}</span><span className="mono muted">{short(a)}</span>
              </a>
            ))}
          </div>
          <p className="small muted">The rules each test tries to break are listed in <a href={`${repoUrl}/blob/main/docs/SECURITY.md`} target="_blank" rel="noreferrer">SECURITY.md</a>: 46 contract tests, including fuzzing and a fork of Aevum with the real tUSD8.</p>
        </section>
        <section className="card stack">
          <div className="row between"><h3>Latest on chain</h3><span className="pill good"><span className="dot live" /> live</span></div>
          <div className="list" style={{ maxHeight: 360, overflowY: "auto" }}>
            {(activity.data?.events ?? []).map((e) => {
              const d = describe(e, names);
              return (
                <a key={`${e.tx_hash}-${e.log_index}`} className="row" href={txUrl(e.tx_hash) ?? "#"} target="_blank" rel="noreferrer" style={{ flexWrap: "nowrap", color: "inherit", textDecoration: "none" }}>
                  <span className={`event-icon ${d.tone}`}>{d.icon}</span>
                  <span className="small" style={{ flex: 1 }}>{d.text}</span>
                  <span className="tiny faint" style={{ whiteSpace: "nowrap" }}>{relative(e.ts, now)}</span>
                </a>
              );
            })}
          </div>
        </section>
      </div>
      <p className="small muted">Want to make one yourself? <Link href="/try">Run the live tour</Link>: about three minutes, no wallet.</p>
    </main>
  );
}
