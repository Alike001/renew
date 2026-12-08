"use client";

import Link from "next/link";
import { useConfig } from "@/lib/api";
import { addrUrl, short } from "@/lib/format";
import { repoUrl } from "@/lib/env";
import { Code } from "@/components/ui";

const toc = [
  ["quickstart", "Quickstart"],
  ["how", "How it works"],
  ["integrate", "Take payments"],
  ["webhooks", "Webhooks"],
  ["api", "REST API"],
  ["agents", "Agents and MCP"],
  ["security", "Security model"],
  ["addresses", "Addresses"],
  ["faq", "FAQ"],
];

export default function Docs() {
  const { data: cfg } = useConfig();
  const plan = cfg?.demo.livePlan ?? 1;
  return (
    <main className="shell">
      <section className="stack" style={{ maxWidth: 760 }}>
        <span className="eyebrow">Docs</span>
        <h1 style={{ fontSize: "clamp(30px,4vw,44px)" }}>Recurring payments in tUSD8, in an afternoon.</h1>
        <p className="lead">Renew is a contract, a relayer and a billing assistant on QDay Aevum. You create a plan, send people to a checkout link, and get told when money arrives.</p>
        <nav className="row small">{toc.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}</nav>
      </section>

      <Doc id="quickstart" title="Quickstart (5 minutes)">
        <ol className="stack" style={{ paddingLeft: 18, margin: 0 }}>
          <li>Get test tokens: <a href="https://faucet.qday.info" target="_blank" rel="noreferrer">faucet.qday.info</a> gives tQDAY and tUSD8 on Aevum testnet (chain 44005).</li>
          <li>Open <Link href="/merchant">For business</Link>, connect, and create a plan (price, how often, business name). That&apos;s one transaction.</li>
          <li>Share its checkout link <code>/pay/&lt;planId&gt;</code>, or paste the button on your site.</li>
          <li>Sign in on the dashboard, set a webhook URL, and unlock your product on <code>charge.succeeded</code>.</li>
        </ol>
        <Code>{`<script src="https://renew.iamalikex.tech/button.js" data-plan="${plan}" async></script>`}</Code>
      </Doc>

      <Doc id="how" title="How it works">
        <div className="grid-2">
          <div className="stack small">
            <p><b>Mandate.</b> The subscriber signs an EIP-712 <code>Subscribe</code> message: plan, price, period, grace, number of periods, nonce, deadline. Renew checks it matches the plan exactly.</p>
            <p><b>Permit.</b> A tUSD8 <code>permit</code> lets Renew collect up to <em>price × periods</em>. tUSD8 is FiatToken v2.2, so this also works for smart accounts (ERC-1271).</p>
            <p><b>Gasless.</b> Both are signatures. Renew&apos;s relayer submits <code>subscribe()</code> and pays the gas; the first period is charged in the same transaction.</p>
          </div>
          <div className="stack small">
            <p><b>Periods come from the clock.</b> Period <i>k</i> runs from <code>start + k·period</code>. It can be charged only inside its grace window and only once. A period missed past its window is gone for good: <b>no back-charging</b>.</p>
            <p><b>Billing assistant.</b> A worker runs every 30 seconds. It reminds subscribers before renewals (and warns if the balance is short), charges what&apos;s due with <code>chargeMany</code>, retries failures with backoff, and sends webhooks. Anyone can call <code>charge()</code>; the assistant is a convenience, not a trust assumption.</p>
            <p><b>Failures are on chain.</b> A due period that can&apos;t be paid emits <code>ChargeFailed(reason)</code> instead of reverting the batch.</p>
          </div>
        </div>
      </Doc>

      <Doc id="integrate" title="Take payments">
        <p className="small muted">Three ways in, from simplest:</p>
        <div className="grid-3">
          <div className="card soft stack small"><b>Checkout link</b><code>/pay/{plan}?return=/thanks</code><span className="muted">Hosted page with the consent card, balance checks, wallet connect, and a receipt.</span></div>
          <div className="card soft stack small"><b>Button</b><code>button.js</code><span className="muted">One script tag. Opens the checkout for your plan.</span></div>
          <div className="card soft stack small"><b>Access check</b><code>GET /v1/access</code><span className="muted">Ask whether a wallet is paid up. Gate features with one line.</span></div>
        </div>
        <Code>{`const r = await fetch("https://renew.iamalikex.tech/api/v1/access?plan=${plan}&subscriber=" + wallet)
  .then((r) => r.json());
// { access: true, status: "Active", subscriptionId: 7, paidUntil: 1765300000 }`}</Code>
        <p className="small muted"><code>access</code> stays true while a renewal is being retried inside its grace window (status <code>PastDue</code>): people aren&apos;t cut off for a late top-up.</p>
      </Doc>

      <Doc id="webhooks" title="Webhooks">
        <p className="small">Events: <code>subscription.created</code>, <code>charge.succeeded</code>, <code>charge.failed</code>, <code>charge.recovered</code>, <code>subscription.lapsed</code>, <code>subscription.cancelled</code>, <code>subscription.ended</code>. Each POST carries <code>Renew-Signature: t=&lt;unix&gt;,v1=&lt;hex&gt;</code>, an HMAC-SHA256 of <code>t + &quot;.&quot; + body</code> with your secret. Failed deliveries retry after 30 s, 2 min, 10 min, 1 h, 6 h and 24 h, and you can retry any delivery from the dashboard.</p>
        <Code>{`{
  "id": "evt_charged_…", "type": "charge.succeeded", "created": 1765300000, "chainId": 44005,
  "data": {
    "subscription": { "subscriptionId": 7, "planId": ${plan}, "subscriber": "0x…", "price": "100000",
                      "period": 180, "grace": 120, "maxPeriods": 12, "startAt": 1765290000 },
    "periodIndex": 3, "amount": "100000", "fee": "500",
    "chain": { "txHash": "0x…", "block": 5229183, "timestamp": 1765300000 }
  }
}`}</Code>
      </Doc>

      <Doc id="api" title="REST API">
        <div className="table-wrap card flat" style={{ padding: 6 }}>
          <table className="table small">
            <tbody>
              {[
                ["GET", "/v1/plans?merchant=", "Plans, newest first"],
                ["GET", "/v1/plans/:id", "One plan"],
                ["GET", "/v1/subscriptions?subscriber=|merchant=|plan=", "Subscriptions with live status"],
                ["GET", "/v1/subscriptions/:id", "One subscription, its renewal timeline and every on-chain event"],
                ["GET", "/v1/access?subscriber=&plan=", "Is this wallet paid up?"],
                ["GET", "/v1/merchants/:address/stats", "MRR, subscribers, collected, recovered, 14-day series"],
                ["GET", "/v1/activity?merchant=|subscriber=", "Event feed"],
                ["POST", "/v1/relay/subscribe | cancel | permit | charge", "Gasless actions (signatures in, transaction hash out)"],
                ["POST", "/v1/relay/agent-account | fund-agent | execute", "Agent accounts, gasless"],
                ["GET/PUT", "/v1/merchant/webhook, /api-key, /deliveries", "Bearer session or rk_live_ API key"],
              ].map(([m, p, d]) => (
                <tr key={p}><td className="mono">{m}</td><td className="mono">{p}</td><td className="muted">{d}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small muted">Base URL: <code>https://renew.iamalikex.tech/api</code>. Everything here is also readable straight from the chain; the API indexes it.</p>
      </Doc>

      <Doc id="agents" title="Agents and MCP">
        <p className="small">An <b>AgentAccount</b> is an ERC-1271 wallet made by the Renew factory. Its owner sets a policy: approved businesses, max price per period, shortest period, max periods, max subscriptions, max approval, and expiry. The agent signs subscriptions and permits with its own key, wrapped as <code>abi.encode(kind, payload, signature)</code>. The account decodes the payload and checks it against the policy before saying yes, so a compromised or confused agent can&apos;t overspend. <code>checkAgentSignature</code> returns the reason for any refusal.</p>
        <p className="small">The <b>Renew MCP server</b> (<code>mcp/</code> in the repo) exposes <code>renew_list_plans</code>, <code>renew_subscribe</code>, <code>renew_my_subscriptions</code> and <code>renew_cancel</code> to Claude or any MCP client. <Link href="/agents">Create an agent account →</Link></p>
      </Doc>

      <Doc id="security" title="Security model">
        <ul className="stack small" style={{ paddingLeft: 18, margin: 0 }}>
          <li><b>The contract is the only thing you trust with money.</b> It enforces price, period, number of periods, one charge per period, the grace window, and cancellation. The relayer and billing assistant can only submit what users signed; if they go offline, anyone can call <code>charge()</code> and <code>cancel()</code>.</li>
          <li><b>Bounded approval.</b> The permit is for price × periods (added to any existing approval). Revoke everything at any time with a zero permit, gasless.</li>
          <li><b>Replay protection.</b> EIP-712 domain bound to chain and contract; unordered mandate nonces; deadlines on every signature.</li>
          <li><b>Checks-effects-interactions</b> and a reentrancy guard on charging; a failed transfer rolls the period back and is recorded as <code>ChargeFailed</code>.</li>
          <li><b>Fee</b> is capped at 5% in the contract; it&apos;s 0.5% on testnet.</li>
          <li><b>Webhooks</b> are HMAC-signed with a timestamp (300 s tolerance). Merchant sessions come from a signed message (ERC-1271 aware); API keys are stored hashed.</li>
          <li><b>Testnet only.</b> The relayer, billing and tour wallets are hot wallets holding test tokens.</li>
        </ul>
        <p className="small"><a href={`${repoUrl}`} target="_blank" rel="noreferrer">Source, tests and SECURITY.md on GitHub →</a></p>
      </Doc>

      <Doc id="addresses" title="Addresses (QDay Aevum testnet, chain 44005)">
        {cfg ? (
          <dl className="kv" style={{ maxWidth: 640 }}>
            {[
              ["Renew", cfg.renew],
              ["AgentAccountFactory", cfg.agentAccountFactory],
              ["tUSD8", cfg.token],
              ["Demo business", cfg.demo.merchant],
            ].map(([k, v]) => (
              <div key={k} style={{ display: "contents" }}>
                <dt>{k}</dt>
                <dd><a className="mono" href={addrUrl(v) ?? "#"} target="_blank" rel="noreferrer">{short(v)}</a></dd>
              </div>
            ))}
          </dl>
        ) : null}
        <p className="small muted">Both contracts are verified on the Aevum explorer. RPC: <code>https://rpc-test.qday.info</code>.</p>
      </Doc>

      <Doc id="faq" title="FAQ">
        <div className="stack small">
          <p><b>Can a business change the price on me?</b> No. The price is in your signed mandate. A new price means a new plan and a new signature from you.</p>
          <p><b>What if I&apos;m short when it renews?</b> You get a warning before. If the charge fails, it&apos;s retried during the grace window and your access stays on. After that the period is skipped and never charged later.</p>
          <p><b>Do I need tQDAY for gas?</b> No. Subscribing, cancelling, revoking, funding an agent and paying now are all signatures; Renew pays the gas.</p>
          <p><b>Why Aevum?</b> It has tUSD8, a native dollar stablecoin with permit and ERC-1271 support, fast blocks, and a post-quantum roadmap. That makes signature-based subscriptions practical.</p>
          <p><b>What about bridging or on-ramps?</b> On the roadmap: top up the wallet behind your subscriptions from another chain or a local on-ramp, and the money calendar tells you when.</p>
        </div>
      </Doc>
    </main>
  );
}

function Doc({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="stack" style={{ scrollMarginTop: 80 }}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}
