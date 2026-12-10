"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useApi, type Plan } from "@/lib/api";
import { short, usd } from "@/lib/format";
import { ArrowIcon, ShieldIcon } from "@/components/Icons";
import { Empty } from "@/components/ui";

interface Business {
  merchant: string;
  name: string;
  plans: Plan[];
  subscribers: number;
}

/**
 * Every business on Renew with a plan open right now. A customer can find a business here without
 * being sent a link; each one leads to that business's plans page, then to checkout.
 */
export default function ExplorePage() {
  const plans = useApi<{ plans: Plan[] }>("/v1/plans");
  const [q, setQ] = useState("");

  const businesses = useMemo(() => {
    const by = new Map<string, Business>();
    for (const p of plans.data?.plans ?? []) {
      // The live tour's plan belongs to Renew's own demo wallet, not a business.
      if (!p.active || p.metadata.business === "Renew live tour") continue;
      const b = by.get(p.merchant) ?? { merchant: p.merchant, name: "", plans: [], subscribers: 0 };
      b.plans.push(p);
      b.subscribers += p.openSubscriptions ?? 0;
      if (!b.name && p.metadata.business) b.name = p.metadata.business;
      by.set(p.merchant, b);
    }
    const list = [...by.values()].map((b) => ({ ...b, name: b.name || short(b.merchant), plans: b.plans.sort((x, y) => Number(BigInt(x.price) - BigInt(y.price))) }));
    list.sort((x, y) => y.subscribers - x.subscribers || y.plans.length - x.plans.length);
    const needle = q.trim().toLowerCase();
    return needle
      ? list.filter((b) => b.name.toLowerCase().includes(needle) || b.merchant.includes(needle) || b.plans.some((p) => (p.metadata.name ?? "").toLowerCase().includes(needle)))
      : list;
  }, [plans.data, q]);

  return (
    <main className="shell">
      <section className="stack" style={{ maxWidth: 760 }}>
        <span className="eyebrow">Explore</span>
        <h1 style={{ fontSize: "clamp(32px,4.5vw,52px)" }}>Businesses that take Renew.</h1>
        <p className="lead">
          Every business here bills in dollar stablecoins, straight from your wallet. Pick one, choose a plan, and sign twice. No card, no gas, and you can cancel any time.
        </p>
        <input className="input" placeholder="Search a business or a plan" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 420 }} aria-label="Search businesses" />
      </section>

      {plans.isLoading && !plans.data ? (
        <Empty>Loading businesses…</Empty>
      ) : !businesses.length ? (
        <Empty>{q ? "No business matches that." : "No business has an open plan right now."}</Empty>
      ) : (
        <section className="grid-3">
          {businesses.map((b) => (
            <div key={b.merchant} className="card stack biz-card">
              <div className="stack" style={{ gap: 2 }}>
                <h3>{b.name}</h3>
                <span className="tiny faint mono">{short(b.merchant)} · {b.subscribers} subscribed now</span>
              </div>
              <ul className="biz-plans">
                {b.plans.slice(0, 4).map((p) => (
                  <li key={p.id} className="row between small">
                    <span>{p.metadata.name ?? "Plan"}</span>
                    <span className="num">{usd(p.price)} <span className="muted">/ {p.periodText}</span></span>
                  </li>
                ))}
                {b.plans.length > 4 ? <li className="tiny muted">and {b.plans.length - 4} more</li> : null}
              </ul>
              <Link className="btn primary block" href={`/b/${b.merchant}`}>See plans <ArrowIcon /></Link>
            </div>
          ))}
        </section>
      )}

      <div className="row small muted" style={{ gap: 8 }}>
        <ShieldIcon /> Run a business? <Link href="/merchant">Create a plan</Link> and it shows up here as soon as it&apos;s live.
      </div>
    </main>
  );
}
