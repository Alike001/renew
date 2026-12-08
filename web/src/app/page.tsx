"use client";

import Link from "next/link";
import { useApi, useConfig, type ActivityEvent, type Plan } from "@/lib/api";
import { relative, usd } from "@/lib/format";
import { ArrowIcon, BlockIcon, BotIcon, CheckIcon, CrossIcon, RetryIcon, ShieldIcon } from "@/components/Icons";
import { describe, Proof } from "@/components/ui";

interface Stats {
  subscriptions: number;
  renewals: number;
  failedAttempts: number;
  recovered: number;
  volume: string;
}

export default function Home() {
  const { data: cfg } = useConfig();
  const stats = useApi<Stats>("/v1/stats", { refetchMs: 10000 });
  const activity = useApi<{ events: ActivityEvent[] }>("/v1/activity?limit=8", { refetchMs: 6000 });
  const plans = useApi<{ plans: Plan[] }>("/v1/plans");
  const names = new Map((plans.data?.plans ?? []).map((p) => [p.id, p.metadata.name ?? `plan #${p.id}`]));
  const now = Math.floor(Date.now() / 1000);
  const live = cfg?.demo.livePlan ?? 1;

  return (
    <main className="shell">
      <section className="hero">
        <div className="stack-lg">
          <span className="eyebrow">Stablecoin subscriptions on QDay Aevum</span>
          <h1>
            Card declined? Pay with the dollars <em>you already hold.</em>
          </h1>
          <p className="lead">
            Renew is a card on file for stablecoins. Subscribe once with two signatures. It renews by itself, tells you before it does, and cancels in one tap. The contract
            makes sure a business can never take more than you agreed.
          </p>
          <div className="row">
            <Link className="btn primary lg" href="/try">Try it live in 3 minutes, no wallet <ArrowIcon /></Link>
            <Link className="btn lg" href={`/pay/${live}`}>Subscribe with my wallet</Link>
          </div>
          <span className="small muted">Running on QDay Aevum testnet with tUSD8. Test tokens only.</span>
        </div>
        <div className="versus" aria-label="A declined card renewal next to a Renew renewal">
          <div className="receipt declined">
            <div className="head"><span className="event-icon bad"><CrossIcon /></span>Naira card</div>
            <div className="line"><span>ChatGPT Plus</span><span>$20.00</span></div>
            <div className="line"><span>Status</span><span style={{ color: "var(--bad)" }}>DECLINED</span></div>
            <div className="line"><span>Reason</span><span>FX limit</span></div>
            <hr className="divider" />
            <div className="small" style={{ fontFamily: "var(--font-body)" }}>Your subscription was paused. Update your payment method.</div>
          </div>
          <div className="receipt ok">
            <div className="head"><span className="event-icon good"><CheckIcon /></span>Renew</div>
            <div className="line"><span>Writer Pro</span><span>20.00 tUSD8</span></div>
            <div className="line"><span>Status</span><span style={{ color: "var(--good)" }}>RENEWED</span></div>
            <div className="line"><span>Gas</span><span>0</span></div>
            <hr className="divider" />
            <div className="small" style={{ fontFamily: "var(--font-body)" }}>Paid from your wallet. Next renewal 8 Jan. Cancel any time.</div>
          </div>
        </div>
      </section>

      <section className="strip" aria-label="Live from the chain">
        <div className="kpi"><span className="label">Subscriptions</span><span className="value">{stats.data?.subscriptions ?? "—"}</span><span className="hint">on Aevum, all time</span></div>
        <div className="kpi"><span className="label">Automatic renewals</span><span className="value">{stats.data?.renewals ?? "—"}</span><span className="hint">nobody clicked anything</span></div>
        <div className="kpi"><span className="label">Recovered after a failure</span><span className="value">{stats.data?.recovered ?? "—"}</span><span className="hint">revenue cards would lose</span></div>
        <div className="kpi"><span className="label">Paid through Renew</span><span className="value">{stats.data ? usd(stats.data.volume) : "—"}</span><span className="hint">tUSD8</span></div>
      </section>

      <section className="stack-lg">
        <div className="stack" style={{ maxWidth: 680 }}>
          <span className="eyebrow">The problem</span>
          <h2>Millions of people can&apos;t pay for the software they use.</h2>
          <p className="muted">
            Nigerian naira cards are routinely declined, or capped at $20–50 a month, by dollar merchants. ChatGPT Plus is the most common reason Nigerians get a virtual card at
            all. People in other countries with currency controls hit the same wall, and many of them already hold dollar stablecoins. But on chain there is no &quot;card on file&quot;: you either pay by hand every month, or sign an unlimited approval and hope.
            Renew is the missing piece. A bounded, cancellable mandate that a business can collect on, and that the chain enforces.
          </p>
        </div>
        <div className="grid-3">
          <div className="card stack">
            <span className="step-num">1</span>
            <h3>Subscribe once</h3>
            <p className="small muted">Two signatures: the mandate (price, period, how many periods) and a tUSD8 permit. No gas, because Renew&apos;s relayer pays it.</p>
          </div>
          <div className="card stack">
            <span className="step-num">2</span>
            <h3>It renews by itself</h3>
            <p className="small muted">The billing assistant charges each period on time. You get a reminder first, a warning if you&apos;re short, and failed charges are retried for a grace window.</p>
          </div>
          <div className="card stack">
            <span className="step-num">3</span>
            <h3>Cancel in one tap</h3>
            <p className="small muted">One signature. From that block on, the contract refuses every charge. Or revoke everything at once.</p>
          </div>
        </div>
      </section>

      <section className="grid-2">
        <div className="card stack">
          <div className="row"><ShieldIcon /><h3>What the contract guarantees</h3></div>
          <ul className="stack small" style={{ margin: 0, paddingLeft: 18 }}>
            <li>Never more than the signed price, never twice in a period.</li>
            <li>Never after you cancel, and never past the number of periods you agreed to.</li>
            <li>No back-charging: a period not paid within its grace window is skipped for good.</li>
            <li>One bad wallet never blocks a batch: failures are recorded on chain, everyone else is charged.</li>
            <li>Agents can subscribe only within limits their owner set, enforced by ERC-1271.</li>
          </ul>
        </div>
        <div className="card stack">
          <div className="row between"><h3>Live on Aevum right now</h3><span className="pill good"><span className="dot live" /> live</span></div>
          <div className="list">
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
            {!activity.data?.events.length ? <span className="small muted">Waiting for the first event…</span> : null}
          </div>
        </div>
      </section>

      <section className="stack">
        <h2>Pick your door</h2>
        <div className="grid-3">
          <Link href="/me" className="card door">
            <RetryIcon />
            <h3>I&apos;m subscribing</h3>
            <p className="small muted">See everything you pay for, what renews when, whether your balance covers it, and cancel anything.</p>
            <span className="arrow">My subscriptions →</span>
          </Link>
          <Link href="/merchant" className="card door">
            <CheckIcon />
            <h3>I run a business</h3>
            <p className="small muted">Create a plan, share a checkout link or button, get signed webhooks, and see the revenue that retries recovered.</p>
            <span className="arrow">Business dashboard →</span>
          </Link>
          <Link href="/agents" className="card door">
            <BotIcon />
            <h3>I&apos;m building an AI agent</h3>
            <p className="small muted">Give an agent its own account that can subscribe to data and tools, but only within limits you set. Works over MCP.</p>
            <span className="arrow">Agent accounts →</span>
          </Link>
        </div>
      </section>

      <section className="card soft row between">
        <div className="stack" style={{ gap: 4 }}>
          <h3>See it refuse a charge</h3>
          <p className="small muted">The tour ends by trying to take money from a cancelled subscription. The chain says no, and you can open that failed transaction yourself.</p>
        </div>
        <Link className="btn primary" href="/try"><BlockIcon /> Take the live tour</Link>
      </section>
    </main>
  );
}
