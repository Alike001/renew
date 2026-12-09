"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import { renewAbi } from "@aevum-kit/aevum";
import Link from "next/link";
import { useEffect, useState } from "react";
import { isAddress, parseUnits, type Address } from "viem";
import { useAccount, usePublicClient, useSignMessage, useWriteContract } from "wagmi";
import { api, useApi, useConfig, type ActivityEvent, type Plan, type Subscription } from "@/lib/api";
import { chain, FAUCET_URL } from "@/lib/env";
import { relative, short, usd, when } from "@/lib/format";
import { ActionButton, Code, ConsentCard, CopyButton, describe, Empty, Proof, StatusPill } from "@/components/ui";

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
          <h1>Get paid every month, from anywhere.</h1>
          <p className="lead">
            Create a plan, share a link, and Renew collects every renewal for you in tUSD8. Your customers don&apos;t need a card that works in your country. You get signed webhooks,
            an API, and a dashboard that shows the revenue retries saved.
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

function Dashboard({ who, own }: { who: Address; own: boolean }) {
  const stats = useApi<MStats>(`/v1/merchants/${who}/stats`, { refetchMs: 10000 });
  const plans = useApi<{ plans: Plan[] }>(`/v1/plans?merchant=${who}`, { refetchMs: 15000 });
  const subs = useApi<{ subscriptions: Subscription[] }>(`/v1/subscriptions?merchant=${who}`, { refetchMs: 10000 });
  const activity = useApi<{ events: ActivityEvent[] }>(`/v1/activity?merchant=${who}&limit=30`, { refetchMs: 6000 });
  const names = new Map((plans.data?.plans ?? []).map((p) => [p.id, p.metadata.name ?? `plan #${p.id}`]));
  const s = stats.data;
  const now = Math.floor(Date.now() / 1000);
  const churned = (s?.subscribers.Cancelled ?? 0) + (s?.subscribers.Ended ?? 0);

  return (
    <main className="shell">
      <section className="row between" style={{ alignItems: "flex-end" }}>
        <div className="stack" style={{ gap: 6 }}>
          <span className="eyebrow">Business dashboard</span>
          <h1 style={{ fontSize: "clamp(28px,4vw,40px)" }}>{plans.data?.plans[0]?.metadata.business ?? "Your business"}</h1>
          <span className="small muted mono">{who}</span>
        </div>
        {!own ? <span className="pill slate">Viewing only</span> : null}
      </section>

      <section className="grid-4">
        <div className="card kpi"><span className="label">Monthly recurring revenue</span><span className="value">{s ? usd(s.monthlyRecurringRevenue) : "—"}</span><span className="hint">tUSD8, normalised to 30 days</span></div>
        <div className="card kpi"><span className="label">Paying subscribers</span><span className="value">{s?.open ?? "—"}</span><span className="hint">{s?.subscribers.PastDue ?? 0} past due · {churned} churned</span></div>
        <div className="card kpi"><span className="label">Collected</span><span className="value">{s ? usd(s.collected) : "—"}</span><span className="hint">{s?.payments ?? 0} payments · {s?.renewals ?? 0} automatic renewals</span></div>
        <div className="card kpi" style={{ borderColor: "var(--good-line)" }}><span className="label">Recovered by retries</span><span className="value" style={{ color: "var(--good)" }}>{s ? usd(s.recovered) : "—"}</span><span className="hint">{s?.recoveredCount ?? 0} payments a card would have lost</span></div>
      </section>

      {s ? <Bars series={s.series} /> : null}

      <section className="split">
        <div className="stack">
          <div className="row between"><h2>Subscribers</h2><span className="small muted">{subs.data?.subscriptions.length ?? 0} total</span></div>
          {subs.data?.subscriptions.length ? (
            <div className="card table-wrap" style={{ padding: 6 }}>
              <table className="table">
                <thead><tr><th>Subscriber</th><th>Plan</th><th>Status</th><th>Paid</th><th>Next</th>{own ? <th /> : null}</tr></thead>
                <tbody>
                  {subs.data.subscriptions.slice(0, 50).map((x) => (
                    <tr key={x.id}>
                      <td className="mono small"><Link href={`/me?address=${x.subscriber}`}>{short(x.subscriber)}</Link></td>
                      <td className="small">{x.plan?.name ?? `#${x.planId}`}</td>
                      <td><StatusPill status={x.status} /></td>
                      <td className="num small">{x.paidThrough}/{x.maxPeriods}</td>
                      <td className="small muted">{x.nextChargeAt ? relative(x.nextChargeAt, now) : "—"}</td>
                      {own ? <td>{["Active", "PastDue", "Lapsed"].includes(x.status) ? <EndButton subId={x.id} onDone={() => subs.refetch()} /> : null}</td> : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>No subscribers yet. Share a plan&apos;s checkout link to get the first one.</Empty>
          )}
        </div>
        <div className="stack">
          <h2>Activity</h2>
          <div className="card list" style={{ maxHeight: 520, overflowY: "auto", padding: "6px 18px" }}>
            {(activity.data?.events ?? []).map((e) => {
              const d = describe(e, names);
              return (
                <div key={`${e.tx_hash}-${e.log_index}`} className="row" style={{ flexWrap: "nowrap" }}>
                  <span className={`event-icon ${d.tone}`}>{d.icon}</span>
                  <span className="small" style={{ flex: 1 }}>{d.text}</span>
                  <span className="tiny faint" style={{ whiteSpace: "nowrap" }}>{relative(e.ts, now)}</span>
                  <Proof tx={e.tx_hash} label="" />
                </div>
              );
            })}
            {!activity.data?.events.length ? <span className="small muted">Charges, failures, recoveries and cancellations appear here as they happen.</span> : null}
          </div>
        </div>
      </section>

      <section className="stack">
        <h2>Plans</h2>
        <div className="grid-2">
          {(plans.data?.plans ?? []).map((p) => <PlanCard key={p.id} p={p} own={own} onChange={() => plans.refetch()} />)}
          {own ? <CreatePlan onCreated={() => plans.refetch()} /> : null}
        </div>
      </section>

      {own ? <Developers who={who} plans={plans.data?.plans ?? []} /> : null}
    </main>
  );
}

function Bars({ series }: { series: { day: string; collected: string }[] }) {
  const max = series.reduce((m, d) => (BigInt(d.collected) > m ? BigInt(d.collected) : m), 1n);
  return (
    <div className="card stack">
      <div className="row between"><h3>Collected, last 14 days</h3><span className="small muted">tUSD8, after the 0.5% fee</span></div>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${series.length}, 1fr)`, gap: 6, alignItems: "end", height: 120 }}>
        {series.map((d) => {
          const h = Number((BigInt(d.collected) * 100n) / max);
          return (
            <div key={d.day} title={`${d.day}: ${usd(d.collected)} tUSD8`} style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end", height: "100%" }}>
              <div style={{ height: `${Math.max(h, BigInt(d.collected) > 0n ? 4 : 1)}%`, background: BigInt(d.collected) > 0n ? "var(--accent)" : "var(--line)", borderRadius: 6 }} />
            </div>
          );
        })}
      </div>
      <div className="row between tiny faint"><span>{series[0]?.day.slice(5)}</span><span>today</span></div>
    </div>
  );
}

function useTx() {
  const client = usePublicClient({ chainId: chain.id });
  const { writeContractAsync } = useWriteContract();
  const { data: cfg } = useConfig();
  return async (functionName: "createPlan" | "setPlanActive" | "endByMerchant", args: readonly unknown[]) => {
    if (!cfg || !client) throw new Error("Still loading.");
    const hash = await writeContractAsync({ address: cfg.renew, abi: renewAbi, functionName, args, chainId: chain.id } as never);
    const r = await client.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error("The transaction reverted.");
    return { txHash: hash };
  };
}

function EndButton({ subId, onDone }: { subId: number; onDone: () => void }) {
  const tx = useTx();
  return (
    <ActionButton className="btn sm ghost" run={() => tx("endByMerchant", [BigInt(subId)])} onDone={onDone} pendingLabel="…" confirm="End this subscription? The subscriber won't be charged again.">
      End
    </ActionButton>
  );
}

function PlanCard({ p, own, onChange }: { p: Plan; own: boolean; onChange: () => void }) {
  const tx = useTx();
  const [origin, setOrigin] = useState("https://renew.iamalikex.tech");
  useEffect(() => setOrigin(window.location.origin), []);
  const link = `${origin}/pay/${p.id}`;
  return (
    <div className="card stack">
      <div className="row between">
        <div className="stack" style={{ gap: 2 }}>
          <h3>{p.metadata.name ?? `Plan #${p.id}`}</h3>
          <span className="small muted"><span className="num">{usd(p.price)} tUSD8</span> every {p.periodText} · retried for {p.graceText}</span>
        </div>
        <span className={`pill ${p.active ? "good" : "warn"}`}>{p.active ? "Live" : "Paused"}</span>
      </div>
      <div className="row small muted" style={{ gap: 14 }}>
        <span>{p.openSubscriptions ?? 0} open</span>
        <span>Plan #{p.id}</span>
        <Proof tx={p.txHash} label="Created on chain" />
      </div>
      <div className="row">
        <CopyButton text={link} label="Copy checkout link" />
        <CopyButton text={`<script src="${origin}/button.js" data-plan="${p.id}" async></script>`} label="Copy button" />
        <Link className="btn sm ghost" href={`/pay/${p.id}`}>Open checkout</Link>
        {own ? (
          <ActionButton className="btn sm ghost" run={() => tx("setPlanActive", [BigInt(p.id), !p.active])} onDone={onChange} pendingLabel="…">
            {p.active ? "Pause" : "Resume"}
          </ActionButton>
        ) : null}
      </div>
    </div>
  );
}

const PERIODS = [
  { label: "1 minute (demo)", s: 60 },
  { label: "3 minutes (demo)", s: 180 },
  { label: "1 day", s: 86400 },
  { label: "1 week", s: 604800 },
  { label: "30 days", s: 2592000 },
];

function CreatePlan({ onCreated }: { onCreated: () => void }) {
  const tx = useTx();
  const { address } = useAccount();
  const [name, setName] = useState("Pro");
  const [business, setBusiness] = useState("");
  const [price, setPrice] = useState("5");
  const [period, setPeriod] = useState(2592000);
  const grace = period >= 86400 * 7 ? 3 * 86400 : period >= 86400 ? 21600 : Math.floor(period * 0.66);
  const graceText = grace >= 86400 ? `${grace / 86400} days` : grace >= 3600 ? `${grace / 3600} hours` : `${grace} seconds`;
  const periodText = period === 2592000 ? "month" : period === 604800 ? "week" : period === 86400 ? "day" : period === 180 ? "3 minutes" : "minute";
  let units = 0n;
  try {
    units = parseUnits(price || "0", 6);
  } catch {
    units = 0n;
  }
  return (
    <div className="card stack">
      <h3>New plan</h3>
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
        run={() => tx("createPlan", [address, units, period, grace, JSON.stringify({ name, business: business || undefined })])}
        onDone={onCreated}
        pendingLabel="Confirm in your wallet…"
      >
        Create plan
      </ActionButton>
      <span className="tiny faint">Creating a plan is one transaction from your wallet (about 0.0002 tQDAY of gas, <a href={FAUCET_URL} target="_blank" rel="noreferrer">faucet</a>). Payouts go to this wallet.</span>
    </div>
  );
}

function Developers({ who, plans }: { who: Address; plans: Plan[] }) {
  const { signMessageAsync } = useSignMessage();
  const [token, setToken] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const me = useApi<{ merchant: { api_key_hint?: string; webhook_url?: string } }>(token ? "/v1/merchant/me" : null, { token: token ?? undefined });
  const deliveries = useApi<{ deliveries: { id: number; type: string; status: string; tries: number; last_code: number | null; last_error: string | null; created_at: number }[] }>(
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
  const planId = plans[0]?.id ?? 1;

  return (
    <section className="stack">
      <h2>Developers</h2>
      {!token ? (
        <div className="card row between">
          <span className="small muted">Sign a message (no gas) to manage API keys and webhooks for this business.</span>
          <ActionButton className="btn primary" run={signIn} pendingLabel="Sign in your wallet…">Sign in as this business</ActionButton>
        </div>
      ) : (
        <div className="grid-2">
          <div className="card stack">
            <h3>Webhooks</h3>
            <p className="small muted">Renew POSTs <code>subscription.created</code>, <code>charge.succeeded</code>, <code>charge.failed</code>, <code>charge.recovered</code>, <code>subscription.lapsed</code> and <code>subscription.cancelled</code>, signed with HMAC-SHA256, retried with backoff.</p>
            <label className="field"><span>Endpoint URL</span><input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://your-app.com/webhooks/renew" /></label>
            <div className="row">
              <ActionButton className="btn sm primary" run={async () => { const r = await api<{ secret?: string }>("/v1/merchant/webhook", { method: "PUT", body: { url }, token }); if (r.secret) setSecret(r.secret); await me.refetch(); }} pendingLabel="Saving…">Save</ActionButton>
              <ActionButton className="btn sm" run={async () => { const r = await api<{ secret?: string }>("/v1/merchant/webhook?rotate=1", { method: "PUT", body: { url }, token }); setSecret(r.secret ?? null); }} pendingLabel="…">Rotate secret</ActionButton>
              <ActionButton className="btn sm" run={async () => { await api("/v1/merchant/webhook/test", { body: {}, token }); await deliveries.refetch(); }} pendingLabel="Sending…">Send a test</ActionButton>
            </div>
            {secret ? <div className="note info"><div className="stack" style={{ gap: 6 }}><span>Signing secret (shown once):</span><code style={{ wordBreak: "break-all" }}>{secret}</code></div></div> : null}
            <div className="list" style={{ maxHeight: 240, overflowY: "auto" }}>
              {(deliveries.data?.deliveries ?? []).map((d) => (
                <div key={d.id} className="row between small">
                  <span className="mono">{d.type}</span>
                  <span className={`pill ${d.status === "delivered" ? "good" : d.status === "failed" ? "bad" : "warn"}`}>{d.status}{d.last_code ? ` · ${d.last_code}` : ""}</span>
                  <span className="tiny faint">{when(d.created_at)} · {d.tries} tries</span>
                  {d.status !== "delivered" ? <ActionButton className="btn sm ghost" run={async () => { await api(`/v1/merchant/deliveries/${d.id}/retry`, { body: {}, token }); await deliveries.refetch(); }} pendingLabel="…">Retry</ActionButton> : null}
                </div>
              ))}
              {!deliveries.data?.deliveries.length ? <span className="small muted">No deliveries yet.</span> : null}
            </div>
          </div>
          <div className="card stack">
            <h3>API key</h3>
            <p className="small muted">For your server: read subscriptions and check access. {me.data?.merchant.api_key_hint ? <>Current key: <code>{me.data.merchant.api_key_hint}</code></> : "No key yet."}</p>
            <ActionButton className="btn sm" run={async () => { const r = await api<{ apiKey: string }>("/v1/merchant/api-key", { body: {}, token }); setApiKey(r.apiKey); await me.refetch(); }} pendingLabel="…">
              {me.data?.merchant.api_key_hint ? "Replace key" : "Create key"}
            </ActionButton>
            {apiKey ? <div className="note info"><div className="stack" style={{ gap: 6 }}><span>Your key (shown once):</span><code style={{ wordBreak: "break-all" }}>{apiKey}</code></div></div> : null}
            <h3 style={{ marginTop: 8 }}>Gate a feature</h3>
            <Code>{`// Is this wallet paid up for plan ${planId}?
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
