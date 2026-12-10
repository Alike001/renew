"use client";

import Link from "next/link";
import { use } from "react";
import { useApi, type SubDetail } from "@/lib/api";
import { addrUrl, short, txUrl, usd, when } from "@/lib/format";
import { CopyButton, Empty } from "@/components/ui";

/**
 * A receipt for one paid period, built from the contract events Renew indexes: who paid whom, how much,
 * the fee, and the transaction that moved it. Anyone with the link can check it against the explorer.
 */
export default function ReceiptPage({ params }: { params: Promise<{ subId: string; period: string }> }) {
  const { subId, period } = use(params);
  const idx = Number(period) - 1;
  const d = useApi<SubDetail>(`/v1/subscriptions/${subId}`);
  const s = d.data?.subscription;
  const paid = d.data?.events.find((e) => e.name === "Charged" && e.period_index === idx);
  const failed = d.data?.events.some((e) => e.name === "ChargeFailed" && e.period_index === idx);
  const amount = paid?.amount ? BigInt(paid.amount) : 0n;
  const fee = paid?.fee ? BigInt(paid.fee) : 0n;
  const business = s?.plan?.business ?? "Business";

  if (d.isLoading || (!d.data && !d.error)) return <main className="shell narrow"><Empty>Reading the chain…</Empty></main>;
  if (!d.data && d.error) {
    return (
      <main className="shell narrow">
        <h1 style={{ fontSize: 36 }}>Couldn&apos;t load this receipt.</h1>
        <p className="lead">Renew&apos;s server didn&apos;t answer. The payment itself is safe on chain.</p>
        <button className="btn" onClick={() => d.refetch()}>Try again</button>
      </main>
    );
  }
  if (!s || !paid) {
    return (
      <main className="shell narrow">
        <h1 style={{ fontSize: 36 }}>No payment for this period yet.</h1>
        <p className="lead">Subscription #{subId}, period {period} hasn&apos;t been paid on chain. A receipt appears here the moment it is.</p>
        <Link className="btn" href={`/me${s ? `?address=${s.subscriber}` : ""}`}>Back to subscriptions</Link>
      </main>
    );
  }
  const url = typeof window === "undefined" ? "" : window.location.href;
  const next = d.data?.timeline.find((c) => c.period === idx + 1);

  return (
    <main className="shell receipt-page">
      <div className="receipt receipt-doc" role="document" aria-label={`Receipt for ${s.plan?.name ?? "subscription"}, period ${period}`}>
        <div className="rc-h">Receipt</div>
        <div className="rc-s">Renew · QDay Aevum testnet · tUSD8</div>
        <div className="rd-big">
          <small>{failed ? "Paid after a retry" : idx === 0 ? "First payment" : "Renewed automatically"}</small>
          <b>{usd(amount)} <span>tUSD8</span></b>
          <small>{when(paid.ts, true)}</small>
        </div>
        <hr />
        <div className="rc-l"><span>Business</span><span>{business}</span></div>
        <div className="rc-l"><span>Plan</span><span>{s.plan?.name ?? `Plan #${s.planId}`}</span></div>
        <div className="rc-l"><span>Period</span><span>{period} of {s.maxPeriods}</span></div>
        <div className="rc-l"><span>Every</span><span>{s.periodText}</span></div>
        <hr />
        <a className="rc-l" href={addrUrl(s.subscriber) ?? "#"} target="_blank" rel="noreferrer"><span>Paid by</span><span>{short(s.subscriber)} ↗</span></a>
        <a className="rc-l" href={addrUrl(s.merchant) ?? "#"} target="_blank" rel="noreferrer"><span>Paid to</span><span>{short(s.merchant)} ↗</span></a>
        <div className="rc-l"><span>Amount</span><span>{usd(amount)}</span></div>
        <div className="rc-l"><span>Renew fee</span><span>{usd(fee)}</span></div>
        <div className="rc-l"><span>Business received</span><span>{usd(amount - fee)}</span></div>
        <hr />
        <a className="rc-l" href={txUrl(paid.tx_hash) ?? "#"} target="_blank" rel="noreferrer"><span>Transaction</span><span>{short(paid.tx_hash)} ↗</span></a>
        <div className="rc-l"><span>Block</span><span>{paid.block}</span></div>
        <div className="rc-l"><span>Subscription</span><span>#{s.id}</span></div>
        {next && s.status !== "Cancelled" && s.status !== "Ended" ? <div className="rc-l"><span>Following period</span><span>{when(next.startsAt)}</span></div> : null}
        <span className="ink-stamp good">{failed ? "Recovered" : "Paid"}<small>verified on chain</small></span>
      </div>
      <div className="receipt-actions">
        <p className="small muted">Every line comes from the Renew contractRead from the chain, not from our database. Anyone with this link can check every line on the explorer.apos;s events on Aevum. Anyone with this link can check it on the explorer.</p>
        <div className="row">
          <button className="btn" onClick={() => window.print()}>Print or save as PDF</button>
          <CopyButton text={url} label="Copy receipt link" />
          <Link className="btn ghost" href={`/me?address=${s.subscriber}`}>All subscriptions</Link>
        </div>
      </div>
    </main>
  );
}
