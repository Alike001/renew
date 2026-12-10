"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import { erc20Abi } from "@aevum-kit/aevum";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { isAddress, type Address } from "viem";
import { useReadContract, useSignMessage } from "wagmi";
import { api, useApi, useConfig, type Notice, type SubDetail, type Subscription } from "@/lib/api";
import { useRenew } from "@/lib/actions";
import { chain, FAUCET_URL } from "@/lib/env";
import { localTimes, relative, short, usd, when } from "@/lib/format";
import { BellIcon, ShieldIcon, WarnIcon } from "@/components/Icons";
import { ActionButton, Countdown, Empty, LiveStatusPill, liveStatusLine, Proof, shownStatus, Timeline, TimelineLegend, useChainClock, useFlash } from "@/components/ui";
import { RenewCard } from "@/components/RenewCard";
import { SubCard as LiveCard } from "@/components/SubCard";

const OPEN = new Set(["Active", "PastDue", "Lapsed"]);

export default function MePage() {
  const renew = useRenew();
  const [viewing, setViewing] = useState<Address | null>(null);
  useEffect(() => {
    const a = new URLSearchParams(window.location.search).get("address");
    if (a && isAddress(a)) setViewing(a);
  }, []);
  const who = viewing ?? renew.address ?? null;
  const readOnly = !!viewing && viewing.toLowerCase() !== renew.address?.toLowerCase();

  if (!who) {
    return (
      <main className="shell">
        <div className="split" style={{ alignItems: "center" }}>
          <div className="stack-lg">
            <span className="eyebrow">My subscriptions</span>
            <h1>Everything you pay for, in one place you control.</h1>
            <p className="lead">Each subscription is locked to one business: its price, how often, how many times. See what renews when, whether your balance covers it, and close any of them with one signature.</p>
            <div className="row">
              <ConnectButton.Custom>{({ openConnectModal }) => <button className="btn primary lg" onClick={openConnectModal}>Connect wallet</button>}</ConnectButton.Custom>
              <Link className="btn lg" href="/me?address=0x5Cc0f945C90F7B3aAC0Db856622469766B918150" onClick={() => setViewing("0x5Cc0f945C90F7B3aAC0Db856622469766B918150")}>View the demo subscriber</Link>
            </div>
          </div>
          <div className="stage" style={{ position: "static" }}>
            <RenewCard issuer="Quill" number="Sub #7" title="Quill Pro" amount="0.10" every="every 3 min · up to 12" pips={["paid", "paid", "recovered", "paid", "due", "future", "future", "future", "future", "future", "future", "future"]} footLeft="Next in 1:42" footRight="4 of 12 paid" />
            <p className="say">A green bar is a paid period, a ringed one was paid after a retry, amber means it&apos;s due. Nothing outside these limits can ever be charged.</p>
          </div>
        </div>
      </main>
    );
  }
  return <Dashboard who={who} readOnly={readOnly} />;
}

function Dashboard({ who, readOnly }: { who: Address; readOnly: boolean }) {
  const { data: cfg } = useConfig();
  const renew = useRenew();
  const subs = useApi<{ subscriptions: Subscription[] }>(`/v1/subscriptions?subscriber=${who}`, { refetchMs: 8000 });
  const inbox = useApi<{ notifications: Notice[]; unread: number; profile: { lang: string; telegramLinked: boolean } }>(`/v1/inbox/${who}`, { refetchMs: 10000 });
  const read = { chainId: chain.id, query: { enabled: !!cfg, refetchInterval: 8000 } } as const;
  const balance = useReadContract({ address: cfg?.token, abi: erc20Abi, functionName: "balanceOf", args: [who], ...read });
  const allowance = useReadContract({ address: cfg?.token, abi: erc20Abi, functionName: "allowance", args: cfg ? [who, cfg.renew] : undefined, ...read });
  const list = subs.data?.subscriptions ?? [];
  const open = list.filter((s) => OPEN.has(s.status));
  const closed = list.filter((s) => !OPEN.has(s.status));
  const now = Math.floor(Date.now() / 1000);

  const calendar = useMemo(() => moneyCalendar(open, now, balance.data ?? 0n), [open, now, balance.data]);
  const needAllowance = open.reduce((a, s) => a + BigInt(s.remainingCommitment), 0n);
  const allowanceLow = allowance.data !== undefined && open.length > 0 && allowance.data < (calendar.next30 > 0n ? calendar.firstCharge : 0n);

  const refresh = () => Promise.all([subs.refetch(), inbox.refetch(), balance.refetch(), allowance.refetch()]);

  return (
    <main className="shell">
      <section className="row between" style={{ alignItems: "flex-end" }}>
        <div className="stack" style={{ gap: 6 }}>
          <span className="eyebrow">My subscriptions</span>
          <h1 style={{ fontSize: "clamp(28px,4vw,40px)" }}>{open.length ? `${open.length} running` : "Nothing running"}</h1>
          <span className="small muted mono">{who}</span>
        </div>
        {readOnly ? <span className="pill slate">Viewing only</span> : null}
      </section>

      <section className="grid-3">
        <div className="card kpi">
          <span className="label">Wallet balance</span>
          <span className="value">{usd(balance.data ?? 0n)}<span className="small muted"> tUSD8</span></span>
          <span className="hint"><a href={FAUCET_URL} target="_blank" rel="noreferrer">Top up from the faucet</a></span>
        </div>
        <div className="card kpi">
          <span className="label">Renewals in the next 30 days</span>
          <span className="value">{usd(calendar.next30)}<span className="small muted"> tUSD8</span></span>
          <span className="hint">{calendar.count} payment{calendar.count === 1 ? "" : "s"} across {open.length} subscription{open.length === 1 ? "" : "s"}</span>
        </div>
        <div className="card kpi">
          <span className="label">Renew may still collect</span>
          <span className="value">{usd(allowance.data ?? 0n)}<span className="small muted"> tUSD8</span></span>
          <span className="hint">Your approval. Committed: {usd(needAllowance)}</span>
        </div>
      </section>

      {calendar.shortAt ? (
        <div className="note warn" role="status">
          <WarnIcon />
          <div>
            {calendar.shortAt <= now + 5 ? (
              <><strong>Your balance is {usd(calendar.shortBy)} tUSD8 short for the renewal that&apos;s due now.</strong> Top up and press Pay now. If you don&apos;t, Renew retries during the grace window, then skips that period. It is never charged later.</>
            ) : (
              <><strong>Short by {usd(calendar.shortBy)} tUSD8 for the renewal {relative(calendar.shortAt, now)}</strong> ({when(calendar.shortAt)}){calendar.shortIndex > 0 ? <>. Your balance covers the {calendar.shortIndex} renewal{calendar.shortIndex === 1 ? "" : "s"} before it</> : null}. Top up before then to keep everything running. If you don&apos;t, that period is retried during its grace window, then skipped. It is never charged later.</>
            )}
          </div>
        </div>
      ) : open.length ? (
        <div className="note good"><ShieldIcon /><div>Your balance covers every renewal in the next 30 days.</div></div>
      ) : null}
      {allowanceLow && !readOnly ? (
        <div className="note warn">
          <WarnIcon />
          <div className="stack" style={{ gap: 8 }}>
            <span>Renew&apos;s approval is too low for your next renewal, so it will fail. Did you revoke everything? Approve again to resume.</span>
            <ActionButton className="btn sm" run={() => renew.approve(needAllowance)} onDone={refresh} pendingLabel="Sign in your wallet…">
              Approve {usd(needAllowance)} tUSD8 (no gas)
            </ActionButton>
          </div>
        </div>
      ) : null}

      <section className="stack">
        <h2>Open subscriptions</h2>
        {subs.isLoading ? <Empty>Loading…</Empty> : open.length ? open.map((s) => <SubCard key={s.id} s={s} readOnly={readOnly} onChange={refresh} />) : (
          <Empty>
            No subscriptions yet. <Link href="/pay/4">Try the 3-minute demo plan</Link> or <Link href="/try">take the live tour</Link>.
          </Empty>
        )}
      </section>

      <div className="grid-2">
        <section className="card stack">
          <div className="row between">
            <div className="row" style={{ gap: 8 }}><BellIcon /><h3>Inbox</h3>{inbox.data?.unread ? <span className="pill accent">{inbox.data.unread} new</span> : null}</div>
            {!readOnly && inbox.data?.unread ? <button className="btn sm ghost" onClick={() => api(`/v1/inbox/${who}/read`, { body: {} }).then(() => inbox.refetch())}>Mark all read</button> : null}
          </div>
          {inbox.data?.notifications.length ? (
            <div className="list" style={{ maxHeight: 420, overflowY: "auto" }}>
              {inbox.data.notifications.map((n) => (
                <div key={n.id} className="stack" style={{ gap: 2 }}>
                  <div className="row between">
                    <strong className="small">{!n.read_at ? "• " : ""}{n.title}</strong>
                    <span className="tiny faint">{when(n.created_at)}</span>
                  </div>
                  <span className="small muted">{localTimes(n.body)}</span>
                  {n.tx_hash ? <Proof tx={n.tx_hash} /> : null}
                </div>
              ))}
            </div>
          ) : (
            <p className="small muted">Reminders, receipts and warnings appear here.</p>
          )}
        </section>
        <section className="stack">
          {!readOnly ? <Settings who={who} lang={inbox.data?.profile.lang ?? "en"} telegramLinked={!!inbox.data?.profile.telegramLinked} onSaved={() => inbox.refetch()} /> : null}
          {!readOnly ? (
            <div className="card stack">
              <h3>Revoke everything</h3>
              <p className="small muted">One signature sets Renew&apos;s approval to zero. From then on nothing can be collected from this wallet, for any subscription, until you approve again.</p>
              <ActionButton
                className="btn danger"
                run={renew.revokeAll}
                onDone={refresh}
                pendingLabel="Sign in your wallet…"
                doneLabel="Revoked. Renew can't collect anything from this wallet now."
                confirm={{ title: "Stop every renewal from this wallet?", body: "Renew's approval goes to zero. Your subscriptions stay open but can't be charged until you approve again.", yes: "Yes, revoke everything" }}
              >
                Revoke all approvals (no gas)
              </ActionButton>
            </div>
          ) : null}
        </section>
      </div>

      {closed.length ? (
        <section className="stack">
          <h2>History</h2>
          {closed.map((s) => <SubCard key={s.id} s={s} readOnly onChange={refresh} />)}
        </section>
      ) : null}
    </main>
  );
}

function SubCard({ s, readOnly, onChange }: { s: Subscription; readOnly: boolean; onChange: () => void }) {
  const d = useApi<SubDetail>(`/v1/subscriptions/${s.id}`, { refetchMs: s.period <= 600 ? 4000 : 20000 });
  const renew = useRenew();
  const now = useChainClock(d.data?.serverTime);
  const sub = d.data?.subscription ?? s;
  const k = Math.min(sub.maxPeriods, Math.max(0, Math.floor((now - sub.startAt) / sub.period) + 1));
  const left = Math.max(0, sub.maxPeriods - Math.max(sub.paidThrough, k));
  const isOpen = OPEN.has(sub.status);
  return (
    <div className="card sub-row">
      <LiveCard sub={sub} cells={d.data?.timeline} now={now} />
      <div className="stack">
      <div className="row between" style={{ alignItems: "flex-start" }}>
        <div className="stack" style={{ gap: 4 }}>
          <div className="row"><h3>{sub.plan?.name ?? `Plan #${sub.planId}`}</h3><LiveStatusPill status={sub.status} cells={d.data?.timeline} /></div>
          <span className="small muted">{sub.plan?.business ?? short(sub.merchant)} · <span className="num">{usd(sub.price)} tUSD8</span> every {sub.periodText}</span>
          <span className="small">{liveStatusLine(sub.status, d.data?.timeline)}</span>
          {isOpen && sub.period < 3600 ? <span className="tiny faint">A demo plan: it renews every {sub.periodText} so you can watch it work. A real plan renews monthly.</span> : null}
        </div>
        {isOpen && sub.nextChargeAt ? <Countdown target={sub.nextChargeAt} now={now} total={sub.period} /> : null}
      </div>
      {d.data ? <Timeline cells={d.data.timeline.slice(-14)} /> : null}
      {d.data && d.data.timeline.length > 14 ? <span className="tiny faint">Showing the latest periods. Each cell opens its transaction.</span> : null}
      <div className="row between">
        <div className="row small muted" style={{ gap: 16 }}>
          <span>Paid <b className="num">{sub.paidCount ?? sub.paidThrough}</b> of {sub.maxPeriods}</span>
          {isOpen ? <span>{left} left · at most <b className="num">{usd(sub.remainingCommitment)}</b> more</span> : null}
          {isOpen && sub.nextChargeAt ? <span>Next: {when(sub.nextChargeAt)}</span> : null}
          <Proof tx={sub.txHash} label="Subscription on chain" />
          {sub.paidThrough > 0 ? <Link href={`/receipt/${sub.id}/${sub.paidThrough}`}>Latest receipt</Link> : null}
        </div>
        {!readOnly && isOpen ? (
          <div className="row">
            {sub.status === "PastDue" && shownStatus(sub.status, d.data?.timeline) !== "Renewing" ? (
              <ActionButton className="btn sm primary" run={() => renew.payNow(sub.id)} onDone={() => { onChange(); d.refetch(); }} pendingLabel="Paying…" doneLabel="Paid.">Pay now</ActionButton>
            ) : null}
            <ActionButton
              className="btn sm danger"
              run={() => renew.cancel(sub.id)}
              onDone={() => { onChange(); d.refetch(); }}
              pendingLabel="Sign to cancel…"
              doneLabel="Cancelled."
              confirm={{ title: `Cancel ${sub.plan?.name ?? "this subscription"}?`, body: "Nothing more will be taken. It's one signature, no gas.", yes: "Yes, cancel it" }}
            >
              Cancel
            </ActionButton>
          </div>
        ) : null}
      </div>
      {d.data && sub.period < 3600 ? <TimelineLegend /> : null}
      </div>
    </div>
  );
}

function Settings({ who, lang, telegramLinked, onSaved }: { who: Address; lang: string; telegramLinked: boolean; onSaved: () => void }) {
  const { data: cfg } = useConfig();
  const { signMessageAsync } = useSignMessage();
  const [pick, setPick] = useState(lang);
  const [msg, setMsg] = useFlash(4000);
  useEffect(() => setPick(lang), [lang]);

  async function signed(purpose: string, extra = "") {
    const { message } = await api<{ message: string }>(`/v1/sign-in-message?purpose=${purpose}&address=${who}${extra}`);
    const signature = await signMessageAsync({ account: who, message });
    return { address: who, message, signature };
  }

  return (
    <div className="card stack">
      <h3>Notices</h3>
      <label className="field">
        <span>Language for reminders and receipts</span>
        <select className="input" value={pick} onChange={(e) => setPick(e.target.value)}>
          {(cfg?.languages ?? [{ code: "en", name: "English" }]).map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
        </select>
      </label>
      <ActionButton
        className="btn sm"
        disabled={pick === lang}
        run={async () => {
          await api("/v1/profile", { method: "PUT", body: await signed("settings", `&lang=${pick}`) });
          setMsg("Saved. New notices use this language.");
          onSaved();
        }}
        pendingLabel="Sign in your wallet…"
      >
        Save language (signature, no gas)
      </ActionButton>
      {cfg?.telegramBot ? (
        telegramLinked ? (
          <span className="pill good">Telegram linked</span>
        ) : (
          <ActionButton
            className="btn sm"
            run={async () => {
              const r = await api<{ url: string }>("/v1/telegram/link", { body: await signed("telegram") });
              window.open(r.url, "_blank");
            }}
            pendingLabel="Sign in your wallet…"
          >
            Get reminders on Telegram
          </ActionButton>
        )
      ) : null}
      {msg ? <span className="small fade-msg ok-msg" style={{ animationDuration: "4s" }}>{msg}</span> : null}
    </div>
  );
}

/** Upcoming renewals in the next 30 days against the balance: when would it run short? */
function moneyCalendar(open: Subscription[], now: number, balance: bigint) {
  const horizon = now + 30 * 86400;
  const charges: { at: number; amount: bigint }[] = [];
  for (const s of open) {
    if (!s.nextChargeAt) continue;
    for (let at = s.nextChargeAt, n = 0; at <= horizon && n < 400; at += s.period, n++) {
      const k = Math.floor((at - s.startAt) / s.period);
      if (k >= s.maxPeriods) break;
      charges.push({ at, amount: BigInt(s.price) });
    }
  }
  charges.sort((a, b) => a.at - b.at);
  let cum = 0n;
  let shortAt: number | null = null;
  let shortBy = 0n;
  let shortIndex = 0;
  charges.forEach((c, i) => {
    cum += c.amount;
    if (!shortAt && cum > balance) {
      shortAt = c.at;
      shortBy = cum - balance;
      shortIndex = i;
    }
  });
  return { next30: cum, count: charges.length, shortAt: shortAt as number | null, shortBy, shortIndex, firstCharge: charges[0]?.amount ?? 0n };
}
