"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useApi, useConfig, type ActivityEvent, type SubDetail } from "@/lib/api";
import { relative, short, txUrl, usd } from "@/lib/format";
import { ArrowIcon } from "@/components/Icons";
import { TX } from "./data";

interface Stats {
  subscriptions: number;
  renewals: number;
  failedAttempts: number;
  recovered: number;
  volume: string;
}

export function useNow() {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function useLastRenewal() {
  const activity = useApi<{ events: ActivityEvent[] }>("/v1/activity?limit=60", { refetchMs: 8000 });
  const last = activity.data?.events.find((e) => e.name === "Charged" && (e.period_index ?? 0) > 0);
  const detail = useApi<SubDetail>(last?.sub_id != null ? `/v1/subscriptions/${last.sub_id}` : null, { refetchMs: 15000 });
  return { last, detail: detail.data };
}

export function Hero() {
  const { data: cfg } = useConfig();
  const live = cfg?.demo.livePlan ?? 4;
  const stats = useApi<Stats>("/v1/stats", { refetchMs: 15000 });
  const { last, detail } = useLastRenewal();
  const now = useNow();

  return (
    <section className="hero3">
      <div className="shell hero3-grid">
        <div className="hero3-copy">
          <p className="hero3-kicker">Recurring billing in stablecoins · live on QDay Aevum</p>
          <h1>
            Subscriptions that don&apos;t need a card.
          </h1>
          <p className="lead">
            Renew is not a card. It lets a business bill its customers every month in dollar stablecoins. The customer signs one capped approval from their own wallet,
            and the contract charges each period, warns them before they run short, retries, and stops the moment they cancel. No card number, no card partner, no
            FX limit to hit.
          </p>
          <div className="row">
            <Link className="btn primary lg" href="/try">Try it as a customer, no wallet <ArrowIcon /></Link>
            <Link className="btn lg" href="/merchant">Bill my customers</Link>
          </div>
          <p className="hero3-meta">
            {last ? (
              <>
                Live on QDay Aevum: {detail?.subscription.plan?.name ?? "a subscription"} renewed {relative(last.ts, now)}, nobody clicked.{" "}
                <a href={txUrl(last.tx_hash) ?? "#"} target="_blank" rel="noreferrer">See it on chain ↗</a>
              </>
            ) : (
              "Live on QDay Aevum testnet. Test tokens only."
            )}
          </p>
        </div>
        <Phone lastTx={last?.tx_hash ?? TX.renew} plan={detail?.subscription.plan?.name ?? "Quill Lite"} price={detail ? usd(detail.subscription.price) : "0.01"} />
      </div>
      <div className="shell">
        <dl className="ruled-stats" aria-label="Counted from the contract's events">
          <div><dt>Subscriptions on Aevum</dt><dd>{stats.data?.subscriptions ?? "–"}</dd></div>
          <div><dt>Renewals nobody clicked</dt><dd>{stats.data?.renewals ?? "–"}</dd></div>
          <div><dt>Recovered after a short balance</dt><dd>{stats.data?.recovered ?? "–"}</dd></div>
          <div><dt>tUSD8 paid through Renew</dt><dd>{stats.data ? usd(stats.data.volume) : "–"}</dd></div>
        </dl>
      </div>
    </section>
  );
}

interface Msg {
  from: string;
  at: string;
  tone: "bad" | "good" | "warn";
  body: React.ReactNode;
}

/** The phone in every Nigerian's pocket: two bank declines, then Renew. Messages arrive one by one, then loop. */
function Phone({ lastTx, plan, price }: { lastTx: string; plan: string; price: string }) {
  const msgs: Msg[] = [
    {
      from: "Bank alert",
      at: "09:02",
      tone: "bad",
      body: <>Debit <b>DECLINED</b>: USD 20.00 at <code>AI WRITER*SUBSCR</code>. Reason: international limit exceeded. Avail bal: NGN 84,210.55</>,
    },
    {
      from: "Bank alert",
      at: "09:04",
      tone: "bad",
      body: <>Card ****6623 <b>DECLINED</b>: transaction not permitted to cardholder. Avail bal: NGN 31,900.00</>,
    },
    {
      from: "Renew",
      at: "09:06",
      tone: "good",
      body: (
        <>
          {plan} renewed: {price} tUSD8 paid from your wallet. Nothing else can be taken.{" "}
          <a href={txUrl(lastTx) ?? "#"} target="_blank" rel="noreferrer"><code>tx {short(lastTx)} ↗</code></a>
        </>
      ),
    },
    {
      from: "Renew · Pidgin",
      at: "21:40",
      tone: "warn",
      body: <>{plan} go renew tomorrow ({price} tUSD8). Money for your wallet no reach, top up small make e no stop.</>,
    },
  ];
  const [n, setN] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setN((v) => (v >= msgs.length + 2 ? 0 : v + 1)), n === 0 ? 500 : n > msgs.length ? 2600 : 1500);
    return () => clearTimeout(t);
  }, [n, msgs.length]);
  return (
    <div className="phone" aria-label="Messages on renewal day: two naira cards declined, then Renew renewed from a stablecoin wallet">
      <div className="phone-notch" aria-hidden="true" />
      <div className="phone-day">Tuesday, renewal day</div>
      <div className="phone-msgs">
        {msgs.map((m, i) => (
          <div key={i} className={`sms ${m.tone}${i < n ? " in" : ""}`} aria-hidden={i >= n}>
            <div className="sms-head"><span>{m.from}</span><span>{m.at}</span></div>
            <p>{m.body}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
