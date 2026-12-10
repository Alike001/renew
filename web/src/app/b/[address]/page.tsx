"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { isAddress } from "viem";
import { useApi, type Plan } from "@/lib/api";
import { addrUrl, duration, short, usd } from "@/lib/format";
import { ArrowIcon, ShieldIcon } from "@/components/Icons";
import { Empty } from "@/components/ui";
import { RenewCard } from "@/components/RenewCard";

/**
 * A business's public plans page: one link a business can put in its bio, site or chat, where a
 * customer picks a plan and goes to its checkout. The other ways in are a plan's checkout link, the
 * two-line website button, and the API.
 */
export default function BusinessPage() {
  const { address } = useParams<{ address: string }>();
  const ok = isAddress(address);
  const plans = useApi<{ plans: Plan[] }>(ok ? `/v1/plans?merchant=${address}` : null);
  // The live tour's plans are Renew's own test plans: customers never choose them here.
  const shown = (plans.data?.plans ?? []).filter((p) => p.metadata.business !== "Renew live tour");
  const live = shown.filter((p) => p.active);
  const business = shown.find((p) => p.metadata.business)?.metadata.business ?? (ok ? short(address) : "");

  if (!ok) return <main className="shell narrow"><Empty>That isn&apos;t a wallet address.</Empty></main>;
  return (
    <main className="shell">
      <section className="stack" style={{ maxWidth: 720 }}>
        <Link className="eyebrow" href="/explore">← All businesses on Renew</Link>
        <h1 style={{ fontSize: "clamp(32px,4.5vw,52px)", minHeight: "1.1em" }}>{plans.isLoading ? "\u00a0" : business}</h1>
        <p className="lead">Pick a plan and pay from your own stablecoin wallet. No card, no gas. You can see every renewal and cancel any time with one signature.</p>
        <a className="proof mono small" href={addrUrl(address) ?? "#"} target="_blank" rel="noreferrer">Payouts go to {short(address)}</a>
      </section>

      {plans.isLoading ? <Empty>Loading plans…</Empty> : !live.length ? <Empty>This business has no open plans right now.</Empty> : (
        <section className="grid-3">
          {live.map((p) => (
            <div key={p.id} className="card stack">
              <RenewCard
                issuer={business}
                title={p.metadata.name ?? "Plan"}
                amount={usd(p.price)}
                every={`every ${p.periodText}${p.period < 3600 ? " (demo)" : ""}`}
                pips={Array.from({ length: 6 }, () => "future" as const)}
                footLeft={`Retried for ${duration(p.grace)} if a payment fails`}
                footRight=""
              />
              {p.metadata.description ? <p className="small muted">{p.metadata.description}</p> : null}
              <Link className="btn primary block" href={`/pay/${p.id}?return=/b/${address}`}>Choose this plan <ArrowIcon /></Link>
            </div>
          ))}
        </section>
      )}

      <div className="row small muted" style={{ gap: 8 }}>
        <ShieldIcon /> Each plan&apos;s price, how often and how many times are fixed by the Renew contract on QDay Aevum. Nobody can take more.
      </div>
    </main>
  );
}
