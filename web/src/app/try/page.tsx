"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { api, useApi, type Notice, type SubDetail } from "@/lib/api";
import { explain } from "@/lib/errors";
import { clock, localTimes, short, txUrl, usd, when } from "@/lib/format";
import { addrUrl } from "@/lib/format";
import { ArrowIcon, BellIcon, BlockIcon, CheckIcon, ExternalIcon } from "@/components/Icons";
import { Amount, Countdown, LiveStatusPill, Proof, Timeline, TimelineLegend, useChainClock, useFresh } from "@/components/ui";
import { RenewCard } from "@/components/RenewCard";
import { SubCard } from "@/components/SubCard";

interface TourStep {
  step: "funded" | "subscribed" | "topped_up" | "paid_now" | "cancelled" | "refused";
  txHash: string;
  at: number;
  ok: boolean;
  note?: string;
}
interface Tour {
  id: string;
  address: string;
  subId: number | null;
  balance: string;
  price: string;
  period: number;
  grace: number;
  steps: TourStep[];
  setupError?: string | null;
  expiresAt: number;
  serverTime: number;
}

const KEY = "renew:tour";

/** What the subscription on the right is showing, at each step of the tour. */
const CARD_SAY = [
  "This is a subscription: one business, one price, a set number of times. Start the tour and a real one is made for you on Aevum.",
  "Signed and paid: the first green bar is period 1, paid in the same transaction that made it. In 90 seconds Renew charges period 2 by itself.",
  "Period 2 renewed by itself. The wallet only held two payments, so period 3 is about to fail.",
  "Period 3 failed, so its bar is amber: past due, access still on, and Renew retries. Top up to recover it.",
  "Paid after a retry. The ringed bar is a recovered period: money a card would have lost. Now cancel.",
  "Closed. The periods left can never be charged. Now try to charge it anyway.",
  "Someone tried to charge the closed subscription. The contract refused, and no money moved.",
];

type Line = { at: number; text: string; amount?: string; tone: "in" | "out" | "fail" | "info"; tx?: string };

/** Every movement of the tour wallet's money, oldest first, so the balance never changes unexplained. */
function WalletLog({ steps, cells }: { steps: TourStep[]; cells: SubDetail["timeline"] }) {
  const lines: Line[] = [];
  for (const st of steps) {
    if (st.step === "funded") lines.push({ at: st.at, text: "Tour bank sent two payments' worth", amount: "+0.10", tone: "in", tx: st.txHash });
    if (st.step === "topped_up") lines.push({ at: st.at, text: "You topped up", amount: "+0.05", tone: "in", tx: st.txHash });
    if (st.step === "cancelled") lines.push({ at: st.at, text: "Cancelled: nothing more can be taken", tone: "info", tx: st.txHash });
    if (st.step === "refused") lines.push({ at: st.at, text: "A charge was tried anyway and refused on chain. Nothing moved", tone: "fail", tx: st.txHash });
  }
  for (const c of cells) {
    if (c.failures > 0) lines.push({ at: c.startsAt + 1, text: `Period ${c.period + 1} failed: balance too low${c.failures > 1 ? ` (${c.failures} tries)` : ""}`, tone: "fail", tx: c.failTxs.at(-1) });
    if (c.paidAt) lines.push({ at: c.paidAt, text: c.period === 0 ? "Period 1 paid when subscribing" : c.state === "recovered" ? `Period ${c.period + 1} paid after a retry (recovered)` : `Period ${c.period + 1} renewed by itself`, amount: "−0.05", tone: "out", tx: c.paidTx });
    if (c.state === "lapsed") lines.push({ at: c.graceEndsAt, text: `Period ${c.period + 1} skipped: never charged later`, tone: "info" });
  }
  lines.sort((a, b) => a.at - b.at);
  if (!lines.length) return <span className="small faint">Starting…</span>;
  return (
    <div className="wlog">
      {lines.map((l, i) => {
        const url = txUrl(l.tx);
        return (
          <div key={i} className={`wlog-row ${l.tone}`}>
            <span className="tiny faint num">{when(l.at, true).split(", ")[1]}</span>
            <span className="small">{url ? <a href={url} target="_blank" rel="noreferrer">{l.text}</a> : l.text}</span>
            <span className="small num">{l.amount ?? ""}</span>
          </div>
        );
      })}
    </div>
  );
}

export default function TryPage() {
  const [id, setId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [shake, setShake] = useState(false);

  useEffect(() => {
    const saved = sessionStorage.getItem(KEY);
    if (saved) setId(saved);
  }, []);

  const tour = useApi<Tour>(id ? `/v1/tour/${id}` : null, { refetchMs: 2000 });
  const t = tour.data;
  const sub = useApi<SubDetail>(t?.subId ? `/v1/subscriptions/${t.subId}` : null, { refetchMs: 2000 });
  const inbox = useApi<{ notifications: Notice[] }>(t ? `/v1/inbox/${t.address}` : null, { refetchMs: 3000 });
  const now = useChainClock(sub.data?.serverTime ?? t?.serverTime);
  const cells = sub.data?.timeline ?? [];
  const fresh = useFresh(
    cells.filter((c) => c.state !== "future" && c.state !== "due"),
    (c) => c.period * 10 + ["paid", "recovered", "failing", "lapsed", "skipped"].indexOf(c.state),
  );
  const freshPeriods = useMemo(() => new Set([...fresh].map((x) => Math.floor(x / 10))), [fresh]);

  useEffect(() => {
    if (tour.error && (tour.error.status === 404 || tour.error.status === 410)) {
      sessionStorage.removeItem(KEY);
      setId(null);
    }
  }, [tour.error]);

  const has = (s: TourStep["step"]) => !!t?.steps.some((x) => x.step === s);
  const stepTx = (s: TourStep["step"]) => t?.steps.filter((x) => x.step === s).at(-1);
  const c1 = cells[1];
  const c2 = cells[2];
  // Period 2 renewing by itself is the usual path. If the chain was too slow and it was skipped,
  // the tour moves on rather than wait for something that can't happen any more.
  const renewed = c1?.state === "paid" || c1?.state === "recovered" || c1?.state === "lapsed";
  const later = cells.filter((c) => c.period >= 2);
  const failed = later.some((c) => c.failures > 0 || c.state === "lapsed");
  // The wallet stays empty, so every later period fails too: each one is a fresh chance to recover.
  const failing = later.find((c) => c.state === "failing");
  const recoveredCell = later.find((c) => c.state === "recovered");
  const recovered = !!recoveredCell || has("paid_now");
  const ended = sub.data?.subscription.status === "Ended";
  const cancelled = has("cancelled");
  const refused = has("refused");
  const [skipRecover, setSkipRecover] = useState(false);
  const nextTry = later.find((c) => c.state === "future" || c.state === "due");

  const current = !t || t.subId == null ? 0 : !renewed ? 1 : !failed ? 2 : !recovered && !cancelled && !ended && !skipRecover ? 3 : !cancelled && !ended ? 4 : !refused ? 5 : 6;

  async function start() {
    setStarting(true);
    setErr(null);
    try {
      const r = await api<Tour>("/v1/tour", { body: {} });
      sessionStorage.setItem(KEY, r.id);
      setId(r.id);
    } catch (e) {
      setErr(explain(e));
    } finally {
      setStarting(false);
    }
  }
  async function act(path: string, label: string) {
    setBusy(label);
    setErr(null);
    try {
      await api(`/v1/tour/${id}/${path}`, { body: {} });
      await Promise.all([tour.refetch(), sub.refetch(), inbox.refetch()]);
      if (path === "charge-anyway") {
        setShake(true);
        setTimeout(() => setShake(false), 600);
      }
    } catch (e) {
      setErr(explain(e));
    } finally {
      setBusy(null);
    }
  }
  function reset() {
    sessionStorage.removeItem(KEY);
    setId(null);
  }

  const nextAt = sub.data?.subscription.nextChargeAt ?? null;
  const s = sub.data?.subscription;

  const steps: { title: string; body: React.ReactNode; action?: React.ReactNode; proof?: TourStep | undefined }[] = [
    {
      title: "Subscribe with two signatures",
      body: (
        <>A fresh wallet gets <b>0.10 tUSD8</b>: exactly two payments. It subscribes to a plan that renews <b>every 90 seconds</b> for 0.05. It signs, the relayer pays the gas, and the first payment is taken.</>
      ),
      action: !t ? (
        <button className="btn primary lg" onClick={start} disabled={starting}>
          {starting ? <><span className="spinner" /> Making a fresh wallet…</> : <>Start the live tour <ArrowIcon /></>}
        </button>
      ) : t.subId == null ? (
        <div className="stack" style={{ gap: 6 }}>
          <div className="setup-row">
            {has("funded") ? <CheckIcon /> : <span className="spinner" />}
            <span className="small">{has("funded") ? "0.10 tUSD8 sent to the tour wallet" : "Sending 0.10 tUSD8 to a fresh wallet…"}</span>
          </div>
          <div className={`setup-row${has("funded") ? "" : " faint"}`}>
            {has("funded") ? <span className="spinner" /> : <span className="setup-dot" />}
            <span className="small">Signing the subscription and paying period 1…</span>
          </div>
          {t.setupError ? <span className="tiny muted">Aevum was slow to answer, trying again: {t.setupError}</span> : null}
        </div>
      ) : null,
      proof: stepTx("subscribed"),
    },
    {
      title: "Watch it renew by itself",
      body: <>Nobody clicks anything. When the 90 seconds are up, Renew&apos;s billing assistant collects period 2 on chain.</>,
      proof: c1?.paidTx ? { step: "subscribed", txHash: c1.paidTx, at: c1.paidAt ?? 0, ok: true } : undefined,
    },
    {
      title: "The wallet runs dry",
      body: <>The wallet is now empty, so period 3 can&apos;t be paid. The attempt is recorded on chain as <code>ChargeFailed</code>. The subscriber gets a plain-language notice and keeps access during the grace window.</>,
      proof: c2?.failTxs?.length ? { step: "subscribed", txHash: c2.failTxs.at(-1)!, at: 0, ok: false } : undefined,
    },
    {
      title: "Top up and recover",
      body: recovered ? (
        <>Period {(recoveredCell?.period ?? 2) + 1} was paid after it failed, so it&apos;s marked <b>recovered</b>: revenue a card processor would have lost.</>
      ) : (
        <>Add 0.05 tUSD8 to the tour wallet and Renew collects the failed period straight away. It&apos;s marked <b>recovered</b>: revenue a card processor would have lost.</>
      ),
      action:
        current === 3 ? (
          <div className="stack" style={{ gap: 8 }}>
            {failing && failing.graceEndsAt - now < 12 && busy !== "top-up" ? (
              <div className="note info">
                <span className="spinner" />
                <div className="small">Period {failing.period + 1}&apos;s grace window is closing, too late to pay it. The next period fails too, and you can top up then.</div>
              </div>
            ) : failing ? (
              <>
                <button className="btn primary" onClick={() => act("top-up", "top-up")} disabled={!!busy}>
                  {busy === "top-up" ? <><span className="spinner" /> Sending 0.05, then paying it (two transactions)…</> : `Top up 0.05 and pay period ${failing.period + 1}`}
                </button>
                {failing.graceEndsAt > now ? (
                  <span className="small muted">
                    Period {failing.period + 1} is in its grace window for <b className="num">{clock(failing.graceEndsAt - now)}</b> more.
                  </span>
                ) : null}
              </>
            ) : (
              <div className="note info">
                <span className="spinner" />
                <div className="small">
                  {later.some((c) => c.state === "lapsed") ? (
                    <>Period {(later.filter((c) => c.state === "lapsed").at(-1)?.period ?? 2) + 1} wasn&apos;t paid in its grace window, so it was <b>skipped</b>, never charged later. </>
                  ) : null}
                  {nextTry ? <>Period {nextTry.period + 1} opens {nextTry.startsAt > now ? <>in <b className="num">{clock(nextTry.startsAt - now)}</b></> : "now"}. The wallet is still empty, so it will fail too, and the Top up button appears here.</> : <>Waiting for the next attempt…</>}
                </div>
              </div>
            )}
            {err ? <div className="note warn small" role="alert"><div>{err}</div></div> : null}
            <button className="link-btn small" style={{ alignSelf: "flex-start" }} onClick={() => setSkipRecover(true)} disabled={!!busy}>Skip this and go to cancelling</button>
          </div>
        ) : null,
      proof: stepTx("paid_now") ?? (recoveredCell?.paidTx ? { step: "paid_now", txHash: recoveredCell.paidTx, at: 0, ok: true } : undefined),
    },
    {
      title: "Cancel in one tap",
      body: <>One signature, no gas. From this block on, the contract won&apos;t let anyone take money for this subscription.</>,
      action:
        current === 4 ? (
          <button className="btn" onClick={() => act("cancel", "cancel")} disabled={!!busy}>
            {busy === "cancel" ? <><span className="spinner" /> Cancelling…</> : "Cancel the subscription"}
          </button>
        ) : null,
      proof: stepTx("cancelled"),
    },
    {
      title: "Now try to charge it anyway",
      body: <>We send a real <code>charge()</code> transaction for the cancelled subscription. The chain refuses it, and the refusal is itself a public transaction anyone can check.</>,
      action:
        current === 5 ? (
          <button className="btn danger" onClick={() => act("charge-anyway", "attack")} disabled={!!busy}>
            {busy === "attack" ? <><span className="spinner" /> Sending the charge…</> : <><BlockIcon /> Try to charge me now</>}
          </button>
        ) : null,
      proof: stepTx("refused"),
    },
  ];

  return (
    <main className="shell">
      <section className="stack" style={{ maxWidth: 760 }}>
        <span className="eyebrow">Live on QDay Aevum testnet · no wallet needed</span>
        <h1>A whole subscription life, in about four minutes.</h1>
        <p className="lead">
          Subscribe, renew, fail, recover, cancel, then try to cheat. Every step is a real transaction on Aevum that you can open in the explorer. Nothing here is simulated.
        </p>
      </section>

      {err && current !== 3 ? <div className="note bad" role="alert"><div>{err}</div></div> : null}

      <div className="split">
        <div className="tour-steps" aria-live="polite">
          {steps.map((st, i) => {
            const done = i < current;
            const now_ = i === current;
            const refusedStep = i === 5 && refused;
            return (
              <div key={i} className={`tstep${done ? " done" : ""}${now_ ? " now" : ""}${!done && !now_ ? " locked" : ""}${refusedStep ? " refused" : ""}${refusedStep && shake ? " shake" : ""}`}>
                <div className="ico">{refusedStep ? <BlockIcon /> : done ? <CheckIcon /> : i + 1}</div>
                <div className="stack" style={{ gap: 8 }}>
                  <div className="row between">
                    <h3>{st.title}</h3>
                    {now_ && (i === 1 || i === 2) ? <span className="pill accent"><span className="dot live" /> waiting for the chain</span> : null}
                  </div>
                  <p className="small muted">{st.body}</p>
                  {st.action}
                  {refusedStep ? (
                    <div className="note bad">
                      <BlockIcon />
                      <div>
                        <strong>Refused on chain.</strong> The subscription is cancelled, so <code>{stepTx("refused")?.note ?? "ChargeNotPossible"}</code>. No money moved.{" "}
                        <Proof tx={stepTx("refused")?.txHash} label="See the failed transaction" />
                      </div>
                    </div>
                  ) : st.proof && done ? (
                    <Proof tx={st.proof.txHash} />
                  ) : null}
                </div>
              </div>
            );
          })}
          {current === 6 ? (
            <div className="card stack">
              <h2>That&apos;s Renew.</h2>
              <p className="muted">
                What you saw was a gasless subscription, an automatic renewal, a failed charge recorded on chain, a recovery, a one-tap cancel, and a refusal the contract enforced. Now try it with your own wallet, or plug it into your business.
              </p>
              <div className="row">
                <Link className="btn primary" href="/pay/4">Subscribe with my wallet</Link>
                <Link className="btn" href="/merchant">I run a business</Link>
                <button className="btn ghost" onClick={reset}>Run the tour again</button>
              </div>
            </div>
          ) : null}
        </div>

        <aside className="stack" style={{ position: "sticky", top: 80 }}>
          <div className="stage" style={{ position: "static" }}>
            <div className="row between">
              <span className="eyebrow">Your Renew card</span>
              <span className="tiny muted">{s ? "live on Aevum" : "appears when you start"}</span>
            </div>
            {s ? (
              <SubCard sub={s} cells={cells} now={now} stamp={refused ? { text: "Refused", tone: "bad", sub: "ChargeNotPossible" } : undefined} />
            ) : (
              <RenewCard issuer="Renew live tour" title="Tour plan" amount="0.05" every="every 90 seconds · up to 5" footLeft="Not started" footRight="0 of 5 paid" pips={["future", "future", "future", "future", "future"]} />
            )}
            <p className="say">{CARD_SAY[current]}</p>
          </div>
          <div className="card stack">
            <div className="row between">
              <h3>The tour wallet</h3>
              {s ? <LiveStatusPill status={s.status} cells={cells} /> : <span className="pill slate">Not started</span>}
            </div>
            {t ? (
              <>
                <div className="row between">
                  <div className="stack" style={{ gap: 2 }}>
                    <span className="small muted">Balance</span>
                    <Amount value={t.balance} big />
                    <a className="proof mono" href={addrUrl(t.address) ?? "#"} target="_blank" rel="noreferrer">{short(t.address)} <ExternalIcon /></a>
                  </div>
                  {s && s.status !== "Cancelled" ? <Countdown target={nextAt} now={now} total={t.period} label="next charge" /> : null}
                </div>
                <hr className="divider" />
                <div className="stack" style={{ gap: 8 }}>
                  <div className="row between">
                    <span className="small muted">Renewals (tap a cell for its transaction)</span>
                    {s ? <span className="small muted">{usd(t.price)} / 90 s</span> : null}
                  </div>
                  {cells.length ? <Timeline cells={cells} fresh={freshPeriods} /> : <span className="small faint">Subscribing…</span>}
                  <TimelineLegend />
                </div>
                <hr className="divider" />
                <div className="stack" style={{ gap: 6 }}>
                  <span className="small muted">What happened to this wallet&apos;s money</span>
                  <WalletLog steps={t.steps} cells={cells} />
                </div>
              </>
            ) : (
              <p className="small muted">Press start and a fresh testnet wallet appears here. You never need tokens or a wallet of your own.</p>
            )}
          </div>

          <div className="card stack">
            <div className="row" style={{ gap: 8 }}>
              <BellIcon />
              <h3>What the subscriber is told</h3>
            </div>
            {inbox.data?.notifications.length ? (
              <div className="list">
                {inbox.data.notifications.slice(0, 5).map((n) => (
                  <div key={n.id} className="stack" style={{ gap: 2 }}>
                    <div className="row between">
                      <strong className="small">{n.title}</strong>
                      <span className="tiny faint">{when(n.created_at, true)}</span>
                    </div>
                    <span className="small muted">{localTimes(n.body)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="small muted">Notices show up here as they&apos;re sent: subscribed, renewed, low balance, couldn&apos;t renew, recovered, cancelled. In English, Pidgin, Yoruba, Hausa or French.</p>
            )}
          </div>
          {t ? <button className="btn ghost sm" onClick={reset}>Start over with a new wallet</button> : null}
        </aside>
      </div>
    </main>
  );
}
