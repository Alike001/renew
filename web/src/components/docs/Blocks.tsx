"use client";

import type { ReactNode } from "react";
import { useConfig } from "@/lib/api";
import { addrUrl } from "@/lib/format";
import { Code } from "@/components/ui";

export function Callout({ tone = "info", title, children }: { tone?: "info" | "good" | "warn"; title?: string; children: ReactNode }) {
  return (
    <div className={`callout ${tone}`}>
      {title ? <b>{title}</b> : null}
      <div>{children}</div>
    </div>
  );
}

export function Steps({ children }: { children: ReactNode }) {
  return <div className="doc-steps">{children}</div>;
}

/** The button snippet, filled in with the live demo plan. */
export function LivePlanSnippet() {
  const { data: cfg } = useConfig();
  const plan = cfg?.demo.livePlan ?? 4;
  return <Code>{`<script src="https://renew.iamalikex.tech/button.js" data-plan="${plan}" async></script>`}</Code>;
}

/** Contract addresses, read from the running API so they never drift from the deployment. */
export function Addresses() {
  const { data: cfg } = useConfig();
  if (!cfg) return <p className="muted">Loading addresses…</p>;
  const rows: [string, string, string][] = [
    ["Renew", cfg.renew, "Plans, subscriptions, charges"],
    ["AgentAccountFactory", cfg.agentAccountFactory, "Makes policy-bound agent accounts"],
    ["tUSD8", cfg.token, "The stablecoin (FiatToken v2.2, 6 decimals)"],
    ["Demo business", cfg.demo.merchant, "Owns the Quill plans"],
  ];
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>Contract</th><th>Address</th><th>What it is</th></tr></thead>
        <tbody>
          {rows.map(([k, v, d]) => (
            <tr key={k}>
              <td><b>{k}</b></td>
              <td><a className="mono" href={addrUrl(v) ?? "#"} target="_blank" rel="noreferrer">{v}</a></td>
              <td className="muted">{d}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
