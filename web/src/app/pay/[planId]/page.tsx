"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import { erc20Abi } from "@aevum-kit/aevum";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useReadContract } from "wagmi";
import { api, useApi, useConfig, type Plan, type SubDetail } from "@/lib/api";
import { useRenew } from "@/lib/actions";
import { chain, FAUCET_URL } from "@/lib/env";
import { explain } from "@/lib/errors";
import { duration, planName, short, usd, when } from "@/lib/format";
import { ArrowIcon, CheckIcon, ShieldIcon } from "@/components/Icons";
import { Amount, ConsentCard, Proof, useChainClock } from "@/components/ui";
import { RenewCard } from "@/components/RenewCard";
import { SubCard } from "@/components/SubCard";

const CHOICES = [3, 6, 12];

export default function PayPage() {
  const { planId } = useParams<{ planId: string }>();
  const plan = useApi<{ plan: Plan }>(`/v1/plans/${planId}`);
  const { data: cfg } = useConfig();
  const renew = useRenew();
  const [periods, setPeriods] = useState(12);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ txHash: string; subId?: number | null } | null>(null);
  const [returnTo, setReturnTo] = useState<string | null>(null);

  useEffect(() => {
    const r = new URLSearchParams(window.location.search).get("return");
    // A path on this site, or a business's own https page (the button's data-return).
    if (r && (/^\/(?!\/)/.test(r) || /^https:\/\//.test(r))) setReturnTo(r);
  }, []);

  const balance = useReadContract({
    address: cfg?.token,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: renew.address ? [renew.address] : undefined,
    chainId: chain.id,
    query: { enabled: !!cfg && !!renew.address, refetchInterval: 6000 },
  });
  const sub = useApi<SubDetail>(done?.subId ? `/v1/subscriptions/${done.subId}` : null, { refetchMs: 4000 });
  const now = useChainClock(sub.data?.serverTime);
  const starter = useApi<{ eligible: boolean; amount: string; message?: string }>(renew.address ? `/v1/starter/${renew.address}` : null);
  const [gift, setGift] = useState<{ txHash: string } | null>(null);
  async function claimStarter() {
    setErr(null);
    setBusy("Sending your starter balance…");
    try {
      const r = await api<{ txHash: string }>("/v1/starter", { method: "POST", body: { address: renew.address } });
      setGift(r);
      await Promise.all([balance.refetch(), starter.refetch()]);
      setTimeout(() => setGift(null), 6000);
    } catch (e) {
      setErr(explain(e));
    } finally {
      setBusy(null);
    }
  }

  if (plan.error) {
    return (
      <main className="shell narrow">
        <div className="note bad"><div>{plan.error.message}</div></div>
        <Link href="/">Back to Renew</Link>
      </main>
    );
  }
  const p = plan.data?.plan;
  const business = p?.metadata.business ?? (p ? short(p.merchant) : "");
  const price = p ? BigInt(p.price) : 0n;
  const bal = balance.data;
  const short_ = bal !== undefined && bal < price;
  // The free starter balance only helps if it covers the first payment.
  const starterHelps = !!starter.data?.eligible && !gift && (bal ?? 0n) + BigInt(starter.data.amount) >= price;

  async function subscribe() {
    if (!p) return;
    setErr(null);
    setBusy("Sign twice in your wallet: once to subscribe, once to approve. No gas.");
    try {
      const r = await renew.subscribe(p, periods);
      setDone(r);
    } catch (e) {
      setErr(explain(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="shell">
      <div className="split">
        <section className="stack-lg">
          <div className="stack">
            <span className="eyebrow">{business}</span>
            <h1 style={{ fontSize: "clamp(30px,4vw,44px)" }}>{p ? planName(p) : "Loading plan…"}</h1>
            {p ? (
              <div className="row" style={{ gap: 14 }}>
                <Amount value={p.price} big />
                <span className="muted">every {p.periodText}</span>
                {p.period < 3600 ? <span className="pill slate">Sped up for the demo: real plans renew monthly</span> : null}
                {!p.active ? <span className="pill warn">Paused by the business</span> : null}
              </div>
            ) : null}
            {p?.metadata.description ? <p className="muted">{p.metadata.description}</p> : null}
          </div>

          {p ? (
            <>
              <div className="stack" style={{ gap: 8 }}>
                <span className="small muted">How many periods do you agree to? You can cancel before then.</span>
                <div className="seg" role="group" aria-label="Commitment">
                  {CHOICES.map((n) => (
                    <button key={n} aria-pressed={periods === n} onClick={() => setPeriods(n)}>
                      {n} × {p.periodText}
                    </button>
                  ))}
                </div>
              </div>
              <div className="stage" style={{ position: "static" }}>
                <div className="row between">
                  <span className="eyebrow">{done ? "Your new subscription" : "What you're agreeing to"}</span>
                  <span className="tiny muted">{done ? "live on Aevum" : "locked to " + business}</span>
                </div>
                {done && sub.data ? (
                  <SubCard sub={sub.data.subscription} cells={sub.data.timeline} now={now} />
                ) : (
                  <RenewCard
                    issuer={business}
                    title={planName(p)}
                    amount={usd(p.price)}
                    every={`every ${p.periodText} · up to ${periods}`}
                    pips={Array.from({ length: periods }, () => "future" as const)}
                    footLeft={`At most ${usd(price * BigInt(periods))} tUSD8 in total`}
                    footRight="Close it any time"
                  />
                )}
              </div>
              <ConsentCard business={business} plan={planName(p)} price={p.price} periodText={p.periodText} graceText={duration(p.grace)} periods={periods} signed={!!done} />
            </>
          ) : null}
        </section>

        <aside className="card stack-lg" style={{ position: "sticky", top: 80 }}>
          {done ? (
            <div className="stack">
              <div className="row"><span className="event-icon good"><CheckIcon /></span><h2>You&apos;re subscribed.</h2></div>
              <p className="muted">The first payment is done. Renew collects the next one by itself, on time, and tells you before it does.</p>
              {sub.data ? <span className="small muted">Next renewal {when(sub.data.subscription.nextChargeAt)}</span> : null}
              <Proof tx={done.txHash} label="See the subscription on chain" />
              {done.subId ? <Link className="btn" href={`/receipt/${done.subId}/1`}>View your receipt</Link> : null}
              <div className="row">
                {returnTo ? <a className="btn primary" href={returnTo}>Continue to {business} <ArrowIcon /></a> : null}
                <Link className={`btn${returnTo ? "" : " primary"}`} href="/me">See it in My subscriptions</Link>
              </div>
            </div>
          ) : (
            <>
              <div className="stack" style={{ gap: 6 }}>
                <h3>Pay with tUSD8 on QDay Aevum</h3>
                <p className="small muted">No card, no bank, no gas. Two signatures and you&apos;re done.</p>
              </div>
              <dl className="kv">
                <dt>Today</dt>
                <dd className="num">{p ? usd(p.price) : "—"} tUSD8</dd>
                <dt>Then</dt>
                <dd className="num">{p ? `${usd(p.price)} every ${p.periodText}` : "—"}</dd>
                <dt>At most, in total</dt>
                <dd className="num">{p ? usd(price * BigInt(periods)) : "—"} tUSD8</dd>
                <dt>Gas</dt>
                <dd className="num">0 (paid by Renew)</dd>
              </dl>
              {!renew.isConnected ? (
                <div className="stack">
                  <ConnectButton.Custom>
                    {({ openConnectModal }) => (
                      <button className="btn primary lg block" onClick={openConnectModal}>Connect wallet to subscribe</button>
                    )}
                  </ConnectButton.Custom>
                  <Link className="small center" href="/try">No wallet? Watch the live tour instead</Link>
                </div>
              ) : (
                <div className="stack">
                  {bal !== undefined ? (
                    <div className="row between small"><span className="muted">Your balance</span><span className="num">{usd(bal)} tUSD8</span></div>
                  ) : null}
                  {short_ && starterHelps && starter.data ? (
                    <div className="note info">
                      <div className="stack" style={{ gap: 8 }}>
                        <span>You need <b>{usd(price)} tUSD8</b> for the first payment. Your first one is on us: Renew sends this wallet <b>{usd(starter.data.amount)} tUSD8</b>, once, so you can try it now.</span>
                        <button className="btn primary sm" onClick={claimStarter} disabled={!!busy} style={{ alignSelf: "flex-start" }}>Send me {usd(starter.data.amount)} tUSD8</button>
                      </div>
                    </div>
                  ) : short_ ? (
                    <div className="note warn">
                      <div>
                        You need <b>{usd(price)} tUSD8</b> for the first payment and have <b>{usd(bal ?? 0n)}</b>.{" "}
                        {starter.data?.eligible && !starterHelps ? `This plan costs more than Renew's free starter balance (${usd(starter.data.amount)} tUSD8), so it can't cover it. ` : starter.data?.message ? `${starter.data.message} ` : ""}
                        Get test tUSD8 from the <a href={FAUCET_URL} target="_blank" rel="noreferrer">QDay faucet</a>, or try the <Link href="/pay/4">0.10 demo plan</Link>.
                      </div>
                    </div>
                  ) : null}
                  {gift ? <div className="note good fade-msg" style={{ display: "flex" }}><div>Starter balance sent. Now press Subscribe. <Proof tx={gift.txHash} label="See it on chain" /></div></div> : null}
                  {p && !p.active ? (
                    <div className="note warn"><div><b>{p.metadata.business ?? "The business"} has paused this plan</b>, so it isn&apos;t taking new subscribers right now. People already subscribed keep renewing as normal.</div></div>
                  ) : null}
                  <button className="btn primary lg block" onClick={subscribe} disabled={!!busy || !p || !p.active || short_}>
                    {busy ? <><span className="spinner" /> Waiting for your wallet…</> : renew.onChain ? "Subscribe" : "Switch to Aevum and subscribe"}
                  </button>
                  {busy ? <p className="small muted center">{busy}</p> : null}
                  {err ? <div className="note bad" role="alert"><div>{err}</div></div> : null}
                </div>
              )}
              <div className="row small muted" style={{ gap: 8 }}>
                <ShieldIcon /> The limits above are checked by the Renew contract on every charge, not by a server.
              </div>
            </>
          )}
        </aside>
      </div>
    </main>
  );
}
