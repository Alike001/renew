"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import { renewAbi } from "@aevum-kit/aevum";
import Link from "next/link";
import { useEffect, useState } from "react";
import { isAddress, parseUnits, type Address } from "viem";
import { useAccount, usePublicClient, useSignMessage, useWriteContract } from "wagmi";
import { api, useApi, useConfig, type ActivityEvent, type Plan, type Subscription } from "@/lib/api";
import { chain, FAUCET_URL } from "@/lib/env";
import { explain } from "@/lib/errors";
import { duration, relative, short, txUrl, usd, usd2, when } from "@/lib/format";
import { ActionButton, Code, ConsentCard, CopyButton, Empty, Proof, reasonText, StatusPill, useFlash } from "@/components/ui";

interface MStats {
  monthlyRecurringRevenue: string;
  subscribers: Record<string, number>;
  open: number;
  payments: number;
  renewals: number;
  collected: string;
  fees: string;
  recovered: string;
  recoveredCount: number;
  series: { day: string; collected: string }[];
}

/** The tour bank: runs the live tour and the 30-minute heartbeat plan, so its numbers move. */
const LIVE_BUSINESS = "0xA25466B5b01C8398760f97047530922B4A1c9284";

export default function MerchantPage() {
  const { address } = useAccount();
  const { data: cfg } = useConfig();
  const [viewing, setViewing] = useState<Address | null>(null);
  useEffect(() => {
    const a = new URLSearchParams(window.location.search).get("address");
    if (a && isAddress(a)) setViewing(a);
  }, []);
  const who = viewing ?? address ?? null;
  if (!who) {
    return (
      <main className="shell narrow">
        <div className="stack">
          <span className="eyebrow">For business</span>
          <h1>Bill customers every month, even when their cards fail.</h1>
          <p className="lead">
            Create a plan, share a pay link, and Renew collects every renewal for you in tUSD8, straight into your wallet. Your customers pay from their own stablecoin wallet, so there is no card to decline and no card partner to switch it off. You get signed webhooks, an API, and a dashboard that shows the revenue retries saved.
          </p>
        </div>
        <div className="row">
          <ConnectButton.Custom>{({ openConnectModal }) => <button className="btn primary lg" onClick={openConnectModal}>Connect as a business</button>}</ConnectButton.Custom>
          {cfg ? <Link className="btn lg" href={`/merchant?address=${LIVE_BUSINESS}`} onClick={() => setViewing(LIVE_BUSINESS)}>View the demo business</Link> : null}
        </div>
      </main>
    );
  }
  return <Dashboard who={who} own={!!address && address.toLowerCase() === who.toLowerCase()} />;
}

type Tab = "overview" | "payments" | "subscribers" | "plans" | "developers";
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "overview", label: "Overview", icon: "M3 11 12 4l9 7v9h-6v-6H9v6H3z" },
  { id: "payments", label: "Payments", icon: "M7 7h13l-3-3M17 17H4l3 3" },
  { id: "subscribers", label: "Subscribers", icon: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M17 3a4 4 0 0 1 0 8M22 21c0-3-1.5-5-4-5.6" },
  { id: "plans", label: "Plans", icon: "M4 5h16v14H4zM4 10h16M9 15h3" },
  { id: "developers", label: "Developers", icon: "M8 7l-5 5 5 5M16 7l5 5-5 5" },
];

interface Payment {
  key: string;
  kind: "first" | "renewed" | "recovered" | "failed" | "failedLater" | "failedDone" | "cancelled" | "ended" | "subscribed";
  e: ActivityEvent;
  plan?: string;
  /** For a failed period: how many attempts were made (one row per period, not per attempt). */
  tries?: number;
}

/** Turns the contract's events into a payments ledger: a charge that follows a failure for the same period is a recovery. */
function ledger(events: ActivityEvent[], subs: Subscription[], names: Map<number, string>): Payment[] {
  const failed = new Set(events.filter((e) => e.name === "ChargeFailed").map((e) => `${e.sub_id}:${e.period_index}`));
  const paid = new Set(events.filter((e) => e.name === "Charged").map((e) => `${e.sub_id}:${e.period_index}`));
  const bySub = new Map(subs.map((x) => [x.id, x]));
  const out: Payment[] = [];
  const failRow = new Map<string, Payment>();
  for (const e of events) {
    const k = `${e.tx_hash}-${e.log_index}`;
    const sub = e.sub_id != null ? bySub.get(e.sub_id) : undefined;
    const plan = (e.plan_id != null ? names.get(e.plan_id) : undefined) ?? sub?.plan?.name ?? (sub ? names.get(sub.planId) : undefined);
    const ev = { ...e, subscriber: e.subscriber ?? sub?.subscriber ?? null };
    const pk = `${e.sub_id}:${e.period_index}`;
    if (e.name === "Charged") out.push({ key: k, e: ev, plan, kind: e.period_index === 0 ? "first" : failed.has(pk) ? "recovered" : "renewed" });
    else if (e.name === "ChargeFailed") {
      // Events arrive newest first: the first one seen for a period is its latest attempt.
      const row = failRow.get(pk);
      if (row) row.tries = (row.tries ?? 1) + 1;
      else {
        const curK = sub ? Math.floor((Date.now() / 1000 - sub.startAt) / sub.period) : -1;
        const retrying = sub?.status === "PastDue" && e.period_index === curK;
        const r: Payment = { key: k, e: ev, plan, kind: paid.has(pk) ? "failedLater" : retrying ? "failed" : "failedDone", tries: 1 };
        failRow.set(pk, r);
        out.push(r);
      }
    }
    else if (e.name === "Cancelled") out.push({ key: k, e: ev, plan, kind: "cancelled" });
    else if (e.name === "EndedByMerchant") out.push({ key: k, e: ev, plan, kind: "ended" });
  }
  return out;
}

const KIND: Record<Payment["kind"], { label: string; tone: string; sign: string }> = {
  first: { label: "First payment", tone: "good", sign: "+" },
  renewed: { label: "Renewed by itself", tone: "good", sign: "+" },
  recovered: { label: "Recovered by retry", tone: "rec", sign: "+" },
  failed: { label: "Failed, retrying", tone: "warn", sign: "" },
  failedLater: { label: "Failed, recovered later", tone: "warn", sign: "" },
  failedDone: { label: "Failed, period skipped", tone: "slate", sign: "" },
  cancelled: { label: "Cancelled by customer", tone: "slate", sign: "" },
  ended: { label: "Ended by you", tone: "slate", sign: "" },
  subscribed: { label: "Subscribed", tone: "good", sign: "" },
};

function Dashboard({ who, own }: { who: Address; own: boolean }) {
  const stats = useApi<MStats>(`/v1/merchants/${who}/stats`, { refetchMs: 10000 });
  const plans = useApi<{ plans: Plan[] }>(`/v1/plans?merchant=${who}`, { refetchMs: 15000 });
  const subs = useApi<{ subscriptions: Subscription[] }>(`/v1/subscriptions?merchant=${who}`, { refetchMs: 10000 });
  const activity = useApi<{ events: ActivityEvent[] }>(`/v1/activity?merchant=${who}&limit=200`, { refetchMs: 6000 });
  const [tab, setTab] = useState<Tab>("overview");
  const [creating, setCreating] = useState(false);
  const [flash, setFlash] = useFlash(7000);
  useEffect(() => {
    const h = window.location.hash.slice(1) as Tab;
    if (TABS.some((t) => t.id === h)) setTab(h);
  }, []);
  const go = (t: Tab) => {
    setTab(t);
    history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${t}`);
  };
  const names = new Map((plans.data?.plans ?? []).map((p) => [p.id, p.metadata.name ?? `plan #${p.id}`]));
  const s = stats.data;
  const now = Math.floor(Date.now() / 1000);
  const churned = (s?.subscribers.Cancelled ?? 0) + (s?.subscribers.Ended ?? 0);
  const pays = ledger(activity.data?.events ?? [], subs.data?.subscriptions ?? [], names);
  const business = plans.data?.plans[0]?.metadata.business ?? "Your business";
  const [origin, setOrigin] = useState("https://renew.iamalikex.tech");
  useEffect(() => setOrigin(window.location.origin), []);

  return (
    <main className="app">
      <aside className="app-side" aria-label="Dashboard sections">
        <div className="app-biz">
          <span className="app-biz-av">{business.slice(0, 1)}</span>
          <span><b>{business}</b><small className="mono">{short(who)}</small></span>
        </div>
        <nav>
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? "on" : ""} onClick={() => go(t.id)} aria-current={tab === t.id ? "page" : undefined}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={t.icon} /></svg>
              {t.label}
              {t.id === "payments" && pays.some((x) => x.kind === "failed") ? <i className="app-dot" /> : null}
            </button>
          ))}
        </nav>
        <p className="app-side-note">Every number here is counted from the contract&apos;s events on QDay Aevum. Payouts land in this wallet the moment a charge clears.</p>
      </aside>

      <div className="app-main">
        <header className="app-top">
          <div>
            <h1>{TABS.find((t) => t.id === tab)?.label}</h1>
            <p>{tab === "overview" ? "Revenue that renews by itself, and what retries won back." : tab === "payments" ? "Every charge, failure and recovery, each with its transaction." : tab === "subscribers" ? "Who pays you, how far along they are, and when they renew next." : tab === "plans" ? "What you sell. Share a link or drop in a two-line button." : "Webhooks, API keys and the code to gate a feature."}</p>
          </div>
          <div className="row">
            {!own ? <span className="pill slate">Viewing only</span> : null}
            {plans.data?.plans.length ? <CopyButton text={`${origin}/b/${who}`} label="Copy your plans page" /> : null}
            {own ? <button className="btn sm primary" onClick={() => { go("plans"); setCreating(true); }}>New plan</button> : null}
          </div>
        </header>

        {tab === "overview" ? (
          <>
            <section className="app-kpis">
              <Kpi label="Monthly recurring revenue" value={s ? usd2(s.monthlyRecurringRevenue) : "–"} unit="tUSD8" hint="open subscriptions, scaled to 30 days" />
              <Kpi label="Paying subscribers" value={s ? String(s.open) : "–"} hint={`${s?.subscribers.PastDue ?? 0} past due · ${churned} churned`} />
              <Kpi label="Collected" value={s ? usd2(s.collected) : "–"} unit="tUSD8" hint={`${s?.payments ?? 0} payments · ${s?.renewals ?? 0} renewed by themselves`} />
              <Kpi label="Recovered by retries" value={s ? usd2(s.recovered) : "–"} unit="tUSD8" hint={`${s?.recoveredCount ?? 0} payments a declined card would have lost`} tone="good" />
            </section>
            <section className="app-row">
              <div className="panel">
                <div className="panel-h"><h3>Collected, last 14 days</h3><span className="small muted">tUSD8 after the 0.5% fee</span></div>
                {s ? <Area series={s.series} /> : <div className="area-empty" />}
              </div>
              <div className="panel">
                <div className="panel-h"><h3>Recent payments</h3><button className="link-btn" onClick={() => go("payments")}>See all</button></div>
                <PayList pays={pays.slice(0, 6)} names={names} now={now} />
              </div>
            </section>
            <section className="panel">
              <div className="panel-h"><h3>Subscribers by status</h3><button className="link-btn" onClick={() => go("subscribers")}>See all</button></div>
              <StatusBar counts={s?.subscribers ?? {}} />
            </section>
          </>
        ) : null}

        {tab === "payments" ? <Payments pays={pays} names={names} now={now} /> : null}

        {tab === "subscribers" ? (
          <section className="panel">
            {subs.data?.subscriptions.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Subscriber</th><th>Plan</th><th>Status</th><th>Paid</th><th>Next renewal</th>{own ? <th /> : null}</tr></thead>
                  <tbody>
                    {subs.data.subscriptions.slice(0, 100).map((x) => (
                      <tr key={x.id}>
                        <td className="mono small"><Link href={`/me?address=${x.subscriber}`}>{short(x.subscriber)}</Link></td>
                        <td className="small">{x.plan?.name ?? `#${x.planId}`}</td>
                        <td><StatusPill status={x.status} /></td>
                        <td className="num small"><Progress a={x.paidCount ?? x.paidThrough} b={x.maxPeriods} /></td>
                        <td className="small muted">{x.nextChargeAt && ["Active", "PastDue"].includes(x.status) ? relative(x.nextChargeAt, now) : "–"}</td>
                        {own ? <td>{["Active", "PastDue", "Lapsed"].includes(x.status) ? <EndButton subId={x.id} onDone={() => subs.refetch()} /> : null}</td> : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty>No subscribers yet. Share a plan&apos;s pay link to get the first one.</Empty>
            )}
          </section>
        ) : null}

        {tab === "plans" ? (
          <section className="stack">
            {flash ? <div className="note good fade-msg" style={{ display: "flex", animationDuration: "7s" }} role="status"><div>{flash}</div></div> : null}
            {own && (creating || !plans.data?.plans.length) ? (
              <CreatePlan
                defaultBusiness={plans.data?.plans.find((x) => x.metadata.business)?.metadata.business ?? ""}
                onClose={plans.data?.plans.length ? () => setCreating(false) : undefined}
                onCreated={async (name) => {
                  await plans.refetch();
                  setCreating(false);
                  setFlash(`"${name}" is live. Copy its checkout link below and send it to a customer.`);
                }}
              />
            ) : null}
            <div className="grid-2">
              {(plans.data?.plans ?? []).map((p) => <PlanCard key={p.id} p={p} own={own} origin={origin} onChange={() => plans.refetch()} />)}
            </div>
            {!own && !plans.data?.plans.length ? <Empty>No plans yet.</Empty> : null}
          </section>
        ) : null}

        {tab === "developers" ? (own ? <Developers who={who} plans={plans.data?.plans ?? []} /> : <Empty>Connect this business&apos;s wallet to manage webhooks and API keys. The <Link href="/docs/webhooks">webhook docs</Link> show what Renew sends.</Empty>) : null}
      </div>
    </main>
  );
}

function Kpi({ label, value, unit, hint, tone }: { label: string; value: string; unit?: string; hint: string; tone?: "good" }) {
  return (
    <div className={`app-kpi${tone ? ` ${tone}` : ""}`}>
      <span className="label">{label}</span>
      <span className="value">{value}{unit ? <small>{unit}</small> : null}</span>
      <span className="hint">{hint}</span>
    </div>
  );
}

function Progress({ a, b }: { a: number; b: number }) {
  return (
    <span className="prog" title={`${a} of ${b} periods paid`}>
      <i><s style={{ width: `${b ? Math.min(100, (a / b) * 100) : 0}%` }} /></i>
      <b>{a}/{b}</b>
    </span>
  );
}

function StatusBar({ counts }: { counts: Record<string, number> }) {
  const order: [string, string][] = [["Active", "good"], ["PastDue", "warn"], ["Lapsed", "bad"], ["Cancelled", "slate"], ["Ended", "faint"]];
  const total = order.reduce((n, [k]) => n + (counts[k] ?? 0), 0);
  if (!total) return <span className="small muted">No subscribers yet.</span>;
  return (
    <div className="sbar">
      <div className="sbar-track">{order.map(([k, t]) => (counts[k] ? <i key={k} className={t} style={{ flex: counts[k] }} title={`${k}: ${counts[k]}`} /> : null))}</div>
      <div className="sbar-legend">{order.map(([k, t]) => <span key={k}><i className={t} />{k === "PastDue" ? "Past due, retrying" : k} <b>{counts[k] ?? 0}</b></span>)}</div>
    </div>
  );
}

function PayList({ pays, names, now }: { pays: Payment[]; names: Map<number, string>; now: number }) {
  if (!pays.length) return <span className="small muted">Charges, failures, recoveries and cancellations appear here as they happen.</span>;
  return (
    <div className="paylist">
      {pays.map((p) => {
        const k = KIND[p.kind];
        return (
          <a key={p.key} className="pay-row" href={txUrl(p.e.tx_hash) ?? "#"} target="_blank" rel="noreferrer">
            <span className={`pay-ic ${k.tone}`} aria-hidden="true">{k.sign === "+" ? "↙" : p.kind.startsWith("failed") ? "!" : "×"}</span>
            <span className="pay-what"><b>{k.label}</b><small>{p.plan ?? "Subscription"} · {short(p.e.subscriber)}</small></span>
            <span className={`pay-amt ${k.tone}`}>{p.e.amount && k.sign ? `+${usd(p.e.amount)}` : p.kind === "failed" ? "retrying" : "–"}</span>
            <span className="pay-when">{relative(p.e.ts, now)}</span>
          </a>
        );
      })}
    </div>
  );
}

const FILTERS: { id: string; label: string; kinds: Payment["kind"][] }[] = [
  { id: "all", label: "All", kinds: [] },
  { id: "paid", label: "Paid", kinds: ["first", "renewed", "recovered"] },
  { id: "recovered", label: "Recovered", kinds: ["recovered"] },
  { id: "failed", label: "Failed", kinds: ["failed", "failedLater", "failedDone"] },
  { id: "closed", label: "Cancelled or ended", kinds: ["cancelled", "ended"] },
];

function Payments({ pays, names, now }: { pays: Payment[]; names: Map<number, string>; now: number }) {
  const [q, setQ] = useState("");
  const [f, setF] = useState("all");
  const kinds = FILTERS.find((x) => x.id === f)?.kinds ?? [];
  const rows = pays.filter((p) => (!kinds.length || kinds.includes(p.kind)) && (!q || `${p.e.subscriber} ${p.e.tx_hash} ${p.plan ?? ""}`.toLowerCase().includes(q.toLowerCase())));
  const csv = () => {
    const head = "time,type,plan,subscriber,period,amount_tusd8,fee_tusd8,tx";
    const body = rows.map((p) => [new Date(p.e.ts * 1000).toISOString(), KIND[p.kind].label, p.plan ?? "", p.e.subscriber ?? "", (p.e.period_index ?? 0) + 1, p.e.amount ? usd(p.e.amount) : "", p.e.fee ? usd(p.e.fee) : "", p.e.tx_hash].join(","));
    const url = URL.createObjectURL(new Blob([[head, ...body].join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "renew-payments.csv";
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <section className="panel">
      <div className="pay-tools">
        <input className="input" placeholder="Search wallet, plan or transaction" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search payments" />
        <div className="chips" role="group" aria-label="Filter payments">
          {FILTERS.map((x) => <button key={x.id} className={f === x.id ? "on" : ""} onClick={() => setF(x.id)}>{x.label} <span>{x.kinds.length ? pays.filter((p) => x.kinds.includes(p.kind)).length : pays.length}</span></button>)}
        </div>
        <button className="btn sm" onClick={csv} disabled={!rows.length}>Export CSV</button>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>What happened</th><th>Plan</th><th>Subscriber</th><th>Period</th><th style={{ textAlign: "right" }}>Amount</th><th>When</th><th>Proof</th></tr></thead>
          <tbody>
            {rows.map((p) => {
              const k = KIND[p.kind];
              return (
                <tr key={p.key}>
                  <td><span className={`kind ${k.tone}`}>{k.label}</span>{p.kind.startsWith("failed") && p.e.reason ? <small className="muted"> · {reasonText(p.e.reason)}{p.tries && p.tries > 1 ? `, ${p.tries} tries` : ""}</small> : null}</td>
                  <td className="small">{p.plan ?? "–"}</td>
                  <td className="mono small"><Link href={`/me?address=${p.e.subscriber}`}>{short(p.e.subscriber)}</Link></td>
                  <td className="num small">{p.e.period_index != null ? p.e.period_index + 1 : "–"}</td>
                  <td className={`num small pay-amt ${k.tone}`} style={{ textAlign: "right" }}>{p.e.amount && k.sign ? `+${usd(p.e.amount)}` : "–"}</td>
                  <td className="small muted">{relative(p.e.ts, now)}</td>
                  <td><span className="row" style={{ gap: 8, flexWrap: "nowrap" }}>{k.sign === "+" && p.e.sub_id != null && p.e.period_index != null ? <Link className="small" href={`/receipt/${p.e.sub_id}/${p.e.period_index + 1}`}>Receipt</Link> : null}<Proof tx={p.e.tx_hash} label="" /></span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length ? <Empty>Nothing matches.</Empty> : null}
      </div>
    </section>
  );
}

function Area({ series }: { series: { day: string; collected: string }[] }) {
  const vals = series.map((d) => Number(BigInt(d.collected)) / 1e6);
  const max = Math.max(...vals, 0.0001);
  const W = 600, H = 180, P = 8;
  const x = (i: number) => P + (i * (W - 2 * P)) / Math.max(1, vals.length - 1);
  const y = (v: number) => H - P - (v / max) * (H - 2 * P - 14);
  const line = vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const [hover, setHover] = useState<number | null>(null);
  const hi = hover ?? vals.length - 1;
  return (
    <div className="area">
      <div className="area-read"><b className="num">{vals[hi]?.toFixed(2) ?? "0.00"}</b> tUSD8 <span className="muted">on {hover == null ? "today" : series[hi]?.day.slice(5)}</span></div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Collected per day for the last 14 days" onMouseLeave={() => setHover(null)}>
        {[0.25, 0.5, 0.75].map((g) => <line key={g} x1={P} x2={W - P} y1={H * g} y2={H * g} stroke="var(--line)" strokeDasharray="3 4" />)}
        <path d={`${line} L${x(vals.length - 1)} ${H - P} L${x(0)} ${H - P} Z`} fill="var(--ink)" opacity="0.06" />
        <path d={line} fill="none" stroke="var(--ink)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        {vals.map((v, i) => (
          <g key={i} onMouseEnter={() => setHover(i)}>
            <rect x={x(i) - (W / vals.length) / 2} y={0} width={W / vals.length} height={H} fill="transparent" />
            {i === hi ? <circle cx={x(i)} cy={y(v)} r="4" fill="var(--paper)" stroke="var(--ink)" strokeWidth="2" vectorEffect="non-scaling-stroke" /> : null}
          </g>
        ))}
      </svg>
      <div className="row between tiny faint"><span>{series[0]?.day.slice(5)}</span><span>today</span></div>
    </div>
  );
}

function useTx() {
  const client = usePublicClient({ chainId: chain.id });
  const { writeContractAsync } = useWriteContract();
  const { data: cfg } = useConfig();
  return async (functionName: "createPlan" | "setPlanActive" | "endByMerchant", args: readonly unknown[], onSent?: () => void) => {
    if (!cfg || !client) throw new Error("Still loading.");
    const hash = await writeContractAsync({ address: cfg.renew, abi: renewAbi, functionName, args, chainId: chain.id } as never);
    onSent?.();
    // The API waits for the receipt (retrying dropped RPC polls) and indexes it, so the dashboard updates at once.
    const r = await api<{ status: string }>("/v1/index-tx", { body: { txHash: hash } }).catch(async () => {
      const x = await client.waitForTransactionReceipt({ hash, pollingInterval: 1500, retryCount: 10 });
      return { status: x.status };
    });
    if (r.status !== "success") throw new Error("The transaction reverted.");
    return { txHash: hash };
  };
}

function EndButton({ subId, onDone }: { subId: number; onDone: () => void }) {
  const tx = useTx();
  return (
    <ActionButton className="btn sm ghost" run={() => tx("endByMerchant", [BigInt(subId)])} onDone={onDone} pendingLabel="Ending…" confirm={{ title: "End this subscription?", body: "The subscriber won't be charged again.", yes: "Yes, end it" }}>
      End
    </ActionButton>
  );
}

function PlanCard({ p, own, origin, onChange }: { p: Plan; own: boolean; origin: string; onChange: () => void }) {
  const tx = useTx();
  const [active, setActive] = useState(p.active);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setActive(p.active), [p.active]);
  const link = `${origin}/pay/${p.id}`;
  const toggle = async () => {
    setBusy(true);
    setErr(null);
    try {
      await tx("setPlanActive", [BigInt(p.id), !active]);
      setActive(!active);
      onChange();
    } catch (e) {
      setErr(explain(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`card stack plan-card${active ? "" : " paused"}`}>
      <div className="row between" style={{ alignItems: "flex-start" }}>
        <div className="stack" style={{ gap: 2, minWidth: 0 }}>
          <h3>{p.metadata.name ?? "Untitled plan"}</h3>
          <span className="small muted"><span className="num">{usd(p.price)} tUSD8</span> every {p.periodText}{p.period < 3600 ? " (demo)" : ""}</span>
        </div>
        {own ? (
          <button className={`switch${active ? " on" : ""}`} role="switch" aria-checked={active} onClick={toggle} disabled={busy} title={active ? "Pause new sign-ups" : "Take new sign-ups again"}>
            <i />
            <span>{busy ? (active ? "Pausing…" : "Resuming…") : active ? "Live" : "Paused"}</span>
          </button>
        ) : (
          <span className={`pill ${active ? "good" : "warn"}`}>{active ? "Live" : "Paused"}</span>
        )}
      </div>
      <div className="row small muted" style={{ gap: 14 }}>
        <span>{p.openSubscriptions ?? 0} subscribed now</span>
        <span>failed payments retried for {duration(p.grace)}</span>
        <Proof tx={p.txHash} label="On chain" />
      </div>
      {!active ? <span className="small" style={{ color: "var(--warn)" }}>Paused: its checkout takes no new subscribers. People already subscribed keep renewing.</span> : null}
      {busy ? <span className="small muted">Confirm in your wallet. Aevum confirms in a few seconds.</span> : null}
      {err ? <span className="small fade-msg" role="alert" style={{ color: "var(--bad)" }}>{err}</span> : null}
      <div className="plan-actions">
        <CopyButton text={link} label="Copy pay link" />
        <CopyButton text={`<script src="${origin}/button.js" data-plan="${p.id}" async></script>`} label="Copy site button" />
        <Link className="btn sm ghost" href={`/pay/${p.id}`}>Open</Link>
      </div>
    </div>
  );
}

const PERIODS = [
  { label: "3 minutes (testnet demo)", s: 180 },
  { label: "10 minutes (testnet demo)", s: 600 },
  { label: "1 day", s: 86400 },
  { label: "1 week", s: 604800 },
  { label: "30 days", s: 2592000 },
];

function CreatePlan({ onCreated, onClose, defaultBusiness = "" }: { onCreated: (name: string) => void; onClose?: () => void; defaultBusiness?: string }) {
  const tx = useTx();
  const { address } = useAccount();
  const [name, setName] = useState("Pro");
  // Prefilled from the business's earlier plans, so each plan shows the same name to customers.
  const [business, setBusiness] = useState(defaultBusiness);
  const [sent, setSent] = useState(false);
  const [price, setPrice] = useState("0.01");
  const [period, setPeriod] = useState(180);
  // Demo periods retry for two thirds of the period, in whole minutes; real ones for 6 hours or 3 days.
  const grace = period >= 86400 * 7 ? 3 * 86400 : period >= 86400 ? 21600 : Math.floor((period * 2) / 3 / 60) * 60;
  const graceText = duration(grace);
  const periodText = period === 2592000 ? "month" : period === 604800 ? "week" : period === 86400 ? "day" : `${period / 60} minutes`;
  let units = 0n;
  try {
    units = parseUnits(price || "0", 6);
  } catch {
    units = 0n;
  }
  return (
    <div className="card stack create-plan">
      <div className="row between">
        <h3>New plan</h3>
        {onClose ? <button className="btn sm ghost" onClick={onClose} aria-label="Close">Close</button> : null}
      </div>
      <p className="small muted" style={{ marginTop: -6 }}>On testnet, keep the price small: your test customers only have a little tUSD8.</p>
      <div className="grid-2" style={{ gap: 12 }}>
        <label className="field"><span>Plan name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></label>
        <label className="field"><span>Business name</span><input className="input" value={business} onChange={(e) => setBusiness(e.target.value)} placeholder="Acme AI" maxLength={40} /></label>
        <label className="field"><span>Price (tUSD8)</span><input className="input num" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
        <label className="field">
          <span>Renews every</span>
          <select className="input" value={period} onChange={(e) => setPeriod(Number(e.target.value))}>
            {PERIODS.map((p) => <option key={p.s} value={p.s}>{p.label}</option>)}
          </select>
        </label>
      </div>
      <ConsentCard business={business || "Your business"} plan={name || "Plan"} price={units.toString()} periodText={periodText} graceText={graceText} periods={12} />
      <ActionButton
        className="btn primary"
        disabled={!units || !name}
        run={async () => {
          setSent(false);
          try {
            return await tx("createPlan", [address, units, period, grace, JSON.stringify({ name, business: business || undefined })], () => setSent(true));
          } finally {
            setSent(false);
          }
        }}
        onDone={() => onCreated(name)}
        pendingLabel={sent ? "Creating on Aevum…" : "Confirm in your wallet…"}
      >
        Create plan
      </ActionButton>
      <span className="tiny faint">Creating a plan is one transaction from your wallet (about 0.0002 tQDAY of gas, <a href={FAUCET_URL} target="_blank" rel="noreferrer">faucet</a>). Payouts go to this wallet.</span>
    </div>
  );
}

function pretty(body: string) {
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}

function Developers({ who, plans }: { who: Address; plans: Plan[] }) {
  const { signMessageAsync } = useSignMessage();
  const [token, setToken] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const me = useApi<{ merchant: { api_key_hint?: string; webhook_url?: string } }>(token ? "/v1/merchant/me" : null, { token: token ?? undefined });
  const deliveries = useApi<{ deliveries: { id: number; type: string; status: string; tries: number; last_code: number | null; last_error: string | null; created_at: number; payload?: string }[] }>(
    token ? "/v1/merchant/deliveries" : null,
    { token: token ?? undefined, refetchMs: 8000 },
  );
  useEffect(() => {
    const t = sessionStorage.getItem(`renew:session:${who.toLowerCase()}`);
    if (t) setToken(t);
  }, [who]);
  useEffect(() => {
    if (me.data?.merchant.webhook_url) setUrl(me.data.merchant.webhook_url);
  }, [me.data]);
  useEffect(() => {
    if (me.error?.status === 401) {
      sessionStorage.removeItem(`renew:session:${who.toLowerCase()}`);
      setToken(null);
    }
  }, [me.error, who]);

  const signIn = async () => {
    const { message } = await api<{ message: string }>(`/v1/sign-in-message?purpose=merchant&address=${who}`);
    const signature = await signMessageAsync({ account: who, message });
    const r = await api<{ token: string }>("/v1/merchant/session", { body: { address: who, message, signature } });
    sessionStorage.setItem(`renew:session:${who.toLowerCase()}`, r.token);
    setToken(r.token);
  };
  const [planId, setPlanId] = useState<number>(plans[0]?.id ?? 1);

  // Renew's own test inbox: a random name, kept per business in this browser.
  const inboxMatch = url.match(/\/api\/v1\/hook-inbox\/([a-z0-9]{16,40})$/);
  const inbox = inboxMatch ? inboxMatch[1] : null;
  const box = useApi<{ items: { id: number; at: number; type: string | null; signature: string; body: string }[] }>(inbox ? `/v1/hook-inbox/${inbox}` : null, { refetchMs: 3000 });
  const startInbox = async () => {
    const k = `renew:inbox:${who.toLowerCase()}`;
    let key = localStorage.getItem(k);
    if (!key) {
      key = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
      localStorage.setItem(k, key);
    }
    const next = `${window.location.origin}/api/v1/hook-inbox/${key}`;
    setUrl(next);
    const r = await api<{ secret?: string }>("/v1/merchant/webhook", { method: "PUT", body: { url: next }, token: token ?? undefined });
    if (r.secret) setSecret(r.secret);
    await me.refetch();
    await api("/v1/merchant/webhook/test", { body: {}, token: token ?? undefined });
    await Promise.all([deliveries.refetch(), box.refetch()]);
  };

  return (
    <section className="stack">
      {!token ? (
        <div className="card row between">
          <span className="small muted">Sign a message (no gas) to manage API keys and webhooks for this business.</span>
          <ActionButton className="btn primary" run={signIn} pendingLabel="Sign in your wallet…">Sign in as this business</ActionButton>
        </div>
      ) : !me.data ? (
        <Empty>Loading your webhook and API settings…</Empty>
      ) : (
        <div className="grid-2">
          <div className="card stack">
            <h3>Webhooks</h3>
            <p className="small muted">Renew POSTs <code>subscription.created</code>, <code>charge.succeeded</code>, <code>charge.failed</code>, <code>charge.recovered</code>, <code>subscription.lapsed</code> and <code>subscription.cancelled</code>, signed with HMAC-SHA256, retried with backoff.</p>
            <label className="field"><span>Endpoint URL</span><input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://your-app.com/webhooks/renew" /></label>
            {!inbox ? (
              <div className="note info small">
                <div className="stack" style={{ gap: 6 }}>
                  <span>No server yet? Renew can give you a test inbox: every event lands below, signature and all.</span>
                  <div><ActionButton className="btn sm" run={startInbox} pendingLabel="Setting up…">Use a test inbox</ActionButton></div>
                </div>
              </div>
            ) : null}
            <div className="row">
              <ActionButton className="btn sm primary" run={async () => { const r = await api<{ secret?: string }>("/v1/merchant/webhook", { method: "PUT", body: { url }, token }); if (r.secret) setSecret(r.secret); await me.refetch(); }} pendingLabel="Saving…" doneLabel="Saved">Save</ActionButton>
              <ActionButton className="btn sm" run={async () => { const r = await api<{ secret?: string }>("/v1/merchant/webhook?rotate=1", { method: "PUT", body: { url }, token }); setSecret(r.secret ?? null); }} pendingLabel="…">Rotate secret</ActionButton>
              <ActionButton className="btn sm" run={async () => { await api("/v1/merchant/webhook/test", { body: {}, token }); await Promise.all([deliveries.refetch(), box.refetch()]); }} pendingLabel="Sending…">Send a test</ActionButton>
            </div>
            {secret ? <div className="note info"><div className="stack" style={{ gap: 6 }}><span>Signing secret (shown once):</span><code style={{ wordBreak: "break-all" }}>{secret}</code></div></div> : null}
            {inbox ? (
              <div className="stack" style={{ gap: 6 }}>
                <div className="row between"><b className="small">Your test inbox</b><span className="tiny faint">what your server would receive</span></div>
                <div className="list inbox-list">
                  {(box.data?.items ?? []).map((it) => (
                    <details key={it.id} className="inbox-item">
                      <summary className="small">
                        <span className="mono">{it.type ?? "event"}</span>
                        <span className="pill good tiny">received · signed</span>
                        <span className="tiny faint">{when(it.at, true)}</span>
                      </summary>
                      <pre className="tiny">{pretty(it.body)}</pre>
                      <span className="tiny faint mono" style={{ wordBreak: "break-all" }}>Renew-Signature: {it.signature}</span>
                    </details>
                  ))}
                  {!box.data?.items.length ? <span className="small muted">Nothing yet. Press Send a test, or wait for a real charge.</span> : null}
                </div>
              </div>
            ) : null}
            <span className="small muted">Deliveries</span>
            <div className="list" style={{ maxHeight: 240, overflowY: "auto" }}>
              {(deliveries.data?.deliveries ?? []).map((d) => (
                <div key={d.id} className="delivery-row small">
                  <span className="mono">{d.type}{d.payload?.includes('"test":true') ? <span className="tiny muted"> (test)</span> : null}</span>
                  <span className={`pill ${d.status === "delivered" ? "good" : d.status === "failed" ? "bad" : "warn"}`} title={d.last_error ?? undefined}>
                    {d.status === "delivered" ? "delivered" : d.status === "failed" ? "gave up" : "retrying"}
                    {d.last_code && d.status !== "delivered" ? ` · your server said ${d.last_code}` : ""}
                  </span>
                  <span className="tiny faint">{when(d.created_at)} · {d.tries} {d.tries === 1 ? "try" : "tries"}</span>
                  {d.status !== "delivered" ? <ActionButton className="btn sm ghost" run={async () => { await api(`/v1/merchant/deliveries/${d.id}/retry`, { body: {}, token }); await deliveries.refetch(); }} pendingLabel="…">Retry</ActionButton> : <span />}
                </div>
              ))}
              {!deliveries.data?.deliveries.length ? <span className="small muted">No deliveries yet. Save a URL, then press Send a test.</span> : null}
              {deliveries.data?.deliveries.some((d) => d.last_code === 404 && d.status !== "delivered") ? (
                <span className="small muted">404 means that URL doesn&apos;t exist. Use the test inbox above, or on webhook.site copy the unique URL it gives you (https://webhook.site/…), not the home page.</span>
              ) : null}
            </div>
          </div>
          <div className="card stack">
            <h3>API key</h3>
            <p className="small muted">For your server: read subscriptions and check access. {me.data?.merchant.api_key_hint ? <>Current key: <code>{me.data.merchant.api_key_hint}</code></> : "No key yet."}</p>
            <ActionButton className="btn sm" run={async () => { const r = await api<{ apiKey: string }>("/v1/merchant/api-key", { body: {}, token }); setApiKey(r.apiKey); await me.refetch(); }} pendingLabel="…">
              {me.data?.merchant.api_key_hint ? "Replace key" : "Create key"}
            </ActionButton>
            {apiKey ? <div className="note info"><div className="stack" style={{ gap: 6 }}><span>Your key (shown once):</span><code style={{ wordBreak: "break-all" }}>{apiKey}</code></div></div> : null}
            <div className="row between" style={{ marginTop: 8 }}>
              <h3>Gate a feature</h3>
              {plans.length > 1 ? (
                <select className="input" style={{ width: "auto", minHeight: 34 }} value={planId} onChange={(e) => setPlanId(Number(e.target.value))} aria-label="Plan for the example">
                  {plans.map((p) => <option key={p.id} value={p.id}>{p.metadata.name ?? `Plan ${p.id}`}</option>)}
                </select>
              ) : null}
            </div>
            <Code>{`// Is this wallet paid up for "${plans.find((p) => p.id === planId)?.metadata.name ?? "your plan"}" (plan id ${planId})?
const r = await fetch(
  "https://renew.iamalikex.tech/api/v1/access?plan=${planId}&subscriber=" + wallet
).then((r) => r.json());
if (r.access) unlockPro();   // true while Active, or retrying in grace`}</Code>
            <h3 style={{ marginTop: 8 }}>Verify a webhook</h3>
            <Code>{`import crypto from "node:crypto";
// header: Renew-Signature: t=1733650000,v1=<hex>
function verify(raw, header, secret) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  const mac = crypto.createHmac("sha256", secret).update(\`\${t}.\${raw}\`).digest("hex");
  const fresh = Math.abs(Date.now() / 1000 - Number(t)) < 300;
  return fresh && crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(v1));
}`}</Code>
          </div>
        </div>
      )}
    </section>
  );
}
