"use client";

import Link from "next/link";
import { useState } from "react";
import { addrUrl, short, txUrl } from "@/lib/format";
import { repoUrl } from "@/lib/env";
import { ArrowIcon, CheckIcon } from "@/components/Icons";
import { RenewCard } from "@/components/RenewCard";
import { ADDR, TX } from "./data";

const Tick = () => <CheckIcon />;

type Door = "you" | "business" | "agents";

export function Doors() {
  const [door, setDoor] = useState<Door>("you");
  return (
    <section className="band" id="who">
      <div className="shell">
        <div className="section-head">
          <div className="stack">
            <h2>One mandate. Three people who need it.</h2>
          </div>
          <p>Subscribers get limits they control. Businesses get revenue that renews and recovers. AI agents get a budget they can&apos;t break.</p>
        </div>
        <div className="tabs" role="tablist" aria-label="Who it's for">
          <button role="tab" aria-selected={door === "you"} onClick={() => setDoor("you")}>I pay for subscriptions</button>
          <button role="tab" aria-selected={door === "business"} onClick={() => setDoor("business")}>I run a business</button>
          <button role="tab" aria-selected={door === "agents"} onClick={() => setDoor("agents")}>I build AI agents</button>
        </div>
        {door === "you" ? <YouDoor /> : door === "business" ? <BusinessDoor /> : <AgentDoor />}
      </div>
    </section>
  );
}

function YouDoor() {
  return (
    <div className="door-grid fade-up">
      <div className="stack-lg">
        <h3 style={{ fontSize: 26 }}>Every subscription has limits you set and can read.</h3>
        <ul className="ticks">
          <li><Tick /><span>See the price, how often, and how many times it can renew, in one view.</span></li>
          <li><Tick /><span>A money calendar shows what renews when, and warns you if your balance won&apos;t cover it.</span></li>
          <li><Tick /><span>Notices before and after every renewal, in the language you pick: English, Pidgin, Yoruba, Hausa or French.</span></li>
          <li><Tick /><span>Close one subscription, or revoke every approval at once. One signature, no gas.</span></li>
        </ul>
        <div className="row">
          <Link className="btn primary" href="/me">Open my subscriptions <ArrowIcon /></Link>
          <Link className="btn" href="/demo/writer">Try Quill, a demo app</Link>
        </div>
      </div>
      <div className="mock">
        <div className="mock-bar"><i /><i /><i /><span className="url">renew.iamalikex.tech/me</span></div>
        <div className="mock-body">
          <div className="cards-row">
            <RenewCard issuer="Quill" number="Sub #7" title="Quill Pro" amount="0.10" every="every 3 min" pips={["paid", "paid", "recovered", "paid", "due", "future", "future", "future"]} stamp={null} footLeft="Next in 1:42" footRight="4 of 8 paid" />
            <RenewCard issuer="Demo data API" number="Sub #3" title="Market data feed" amount="0.05" every="every 5 min" pips={["paid", "skipped", "skipped", "skipped"]} stamp={{ text: "Closed", tone: "slate" }} closed footLeft="Cancelled by you" footRight="0 owed" />
          </div>
          <div className="stack" style={{ gap: 8 }}>
            <div className="row between"><b style={{ fontFamily: "var(--font-display)" }}>This week</b><span className="pill warn">0.06 tUSD8 short on Fri</span></div>
            <div className="cal">
              {[["Mon", "", ""], ["Tue", "0.10", "chg"], ["Wed", "", ""], ["Thu", "0.10", "chg"], ["Fri", "0.30", "short"], ["Sat", "", ""], ["Sun", "0.10", "chg"]].map(([d, a, c]) => (
                <div key={d} className={c}><b>{d}</b>{a ? `${a} tUSD8` : ""}</div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function BusinessDoor() {
  const bars = [3, 5, 4, 6, 8, 7, 9, 11, 10, 12, 14, 13, 15, 17];
  return (
    <div className="door-grid fade-up">
      <div className="stack-lg">
        <h3 style={{ fontSize: 26 }}>Revenue that renews, and comes back when it fails.</h3>
        <ul className="ticks">
          <li><Tick /><span>Create a plan in one transaction. Share a pay link, or paste a two-line button on your site.</span></li>
          <li><Tick /><span>MRR, subscribers by status, and the revenue that retries recovered.</span></li>
          <li><Tick /><span>Signed webhooks with retries, an access check API, and an API key. Or skip the backend.</span></li>
          <li><Tick /><span>A 0.5% fee taken on chain and shown on every charge. Capped at 5% by the contract.</span></li>
        </ul>
        <div className="row">
          <Link className="btn primary" href="/merchant">Open the business dashboard <ArrowIcon /></Link>
          <Link className="btn" href={`/merchant?address=${ADDR.liveBusiness}`}>See a live business dashboard</Link>
        </div>
      </div>
      <div className="mock">
        <div className="mock-bar"><i /><i /><i /><span className="url">renew.iamalikex.tech/merchant</span></div>
        <div className="mock-body">
          <div className="grid-3" style={{ gap: 12 }}>
            <div className="kpi"><span className="label">MRR</span><span className="value">1.20</span><span className="hint">tUSD8 a month</span></div>
            <div className="kpi"><span className="label">Active</span><span className="value">12</span><span className="hint">2 in grace</span></div>
            <div className="kpi"><span className="label">Recovered</span><span className="value" style={{ color: "var(--good)" }}>+0.30</span><span className="hint">retries, not refunds</span></div>
          </div>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 90 }} aria-hidden="true">
            {bars.map((b, i) => <span key={i} style={{ flex: 1, height: `${b * 5}px`, borderRadius: 6, background: i === bars.length - 1 ? "var(--accent)" : "var(--accent-soft)" }} />)}
          </div>
          <pre className="code">{`<script src="https://renew.iamalikex.tech/button.js"
        data-plan="4" async></script>`}</pre>
        </div>
      </div>
    </div>
  );
}

function AgentDoor() {
  return (
    <div className="door-grid fade-up">
      <div className="stack-lg">
        <h3 style={{ fontSize: 26 }}>A prepaid budget for your AI, with rules it can&apos;t break.</h3>
        <ul className="ticks">
          <li><Tick /><span>Give an agent its own account: a balance, a top price, how many periods, how many subscriptions, an expiry.</span></li>
          <li><Tick /><span>The account checks its rules itself (ERC-1271) on every signature. A prompt injection can&apos;t talk it past them.</span></li>
          <li><Tick /><span>You revoke the agent instantly. Your own wallet is never exposed.</span></li>
          <li><Tick /><span>Works in Claude and any MCP app: list plans, subscribe, cancel.</span></li>
        </ul>
        <div className="row">
          <Link className="btn primary" href="/agents">Give an agent a budget <ArrowIcon /></Link>
          <a className="btn" href={addrUrl(ADDR.agent) ?? "#"} target="_blank" rel="noreferrer">See the live agent account</a>
        </div>
      </div>
      <div className="mock">
        <div className="mock-bar"><i /><i /><i /><span className="url">Claude · Renew MCP server</span></div>
        <div className="mock-body" style={{ gridTemplateColumns: "minmax(0,1fr)" }}>
          <div className="chat">
            <div className="me">Subscribe me to the market data feed and to Writer Pro.</div>
            <a className="tool ok" href={txUrl(TX.agentSub) ?? "#"} target="_blank" rel="noreferrer">renew_subscribe(plan 3) ✓ subscribed · tx {short(TX.agentSub)}</a>
            <div className="tool no">renew_subscribe(plan 2) ✕ The agent account refused: price above limit.</div>
            <div className="ai">Done: Market data feed, 0.05 tUSD8 every 5 minutes. I didn&apos;t subscribe to Writer Pro: it costs 20 tUSD8, and your rules allow at most 0.10 a period.</div>
          </div>
          <RenewCard variant="agent" issuer="Agent account" number={short(ADDR.agent)} title="Research agent" amount="0.45" every="balance · max 0.10 a period" footLeft="3 subscriptions max · 12 periods" footRight="expires in 30 days" />
        </div>
      </div>
    </div>
  );
}

const PROMISES = [
  { t: "Never more than you signed", p: "The price is in your signature. A charge moves exactly that, nothing else.", tests: "testFuzz_neverOvercharges" },
  { t: "Never twice in a period", p: "Each period can be paid once. Calling charge() again early is refused.", tests: "test_charge_notBeforeNextPeriod" },
  { t: "Never after you cancel", p: "From the cancel block on, every charge reverts. The business can't override it.", tests: "test_cancel_stopsChargesImmediately" },
  { t: "Never past what you agreed", p: "You pick how many periods. After the last one, the subscription ends.", tests: "test_charge_stopsAfterMaxPeriods" },
  { t: "No back-charging", p: "A period not paid within its grace window is skipped for good. No debt piles up.", tests: "test_charge_lapsedPeriodIsNeverBackCharged" },
  { t: "Agents stay inside their rules", p: "An agent's signature only counts if the account's own policy allows it.", tests: "AgentAccount.t.sol" },
];

export function Promises() {
  return (
    <section className="band alt" id="promises">
      <div className="shell">
        <div className="section-head">
          <div className="stack">
            <h2>Six rules the chain enforces. Each one has a test that tries to break it.</h2>
          </div>
          <p>Renew can&apos;t break these, a business can&apos;t, and neither can our own servers.</p>
        </div>
        <div className="promises">
          {PROMISES.map((x, n) => (
            <div key={x.t}>
              <span className="big-n">0{n + 1}</span>
              <h3>{x.t}</h3>
              <p>{x.p}</p>
              <div className="refs">
                <a href={`${repoUrl}/blob/main/docs/SECURITY.md`} target="_blank" rel="noreferrer">{x.tests}</a>
              </div>
            </div>
          ))}
        </div>
        <div className="row" style={{ marginTop: 24 }}>
          <a className="btn" href={addrUrl(ADDR.renew) ?? "#"} target="_blank" rel="noreferrer">Read the verified contract</a>
          <Link className="btn" href="/proof">See every transaction</Link>
        </div>
      </div>
    </section>
  );
}

const AEVUM = [
  { k: "tUSD8 · EIP-2612", b: "A permit, not a blank cheque", s: "One signature approves exactly your commitment: price × periods.", href: addrUrl(ADDR.token) },
  { k: "EIP-712", b: "Mandates you can read", s: "Plan, price, period, how many times, deadline. What you sign is what's enforced.", href: `${repoUrl}/blob/main/contracts/src/Renew.sol` },
  { k: "ERC-1271", b: "Smart accounts sign too", s: "tUSD8's permit(bytes) and Renew both accept contract signatures.", href: `${repoUrl}/blob/main/contracts/src/AgentAccount.sol` },
  { k: "EIP-3009", b: "Fund an agent by signature", s: "transferWithAuthorization moves tUSD8 to an agent account with no gas.", href: txUrl(TX.agentFund) },
  { k: "CREATE2", b: "Agent accounts on demand", s: "The factory makes a policy-bound account, and its address is known first.", href: addrUrl(ADDR.factory) },
  { k: "Aevum explorer", b: "Refusals you can read", s: "A refused charge decodes as ChargeNotPossible(reason) on the explorer.", href: txUrl(TX.refused) },
  { k: "Gasless relayer", b: "No tQDAY needed", s: "Subscribe, cancel, revoke and pay now are signatures. Renew pays the gas.", href: "/docs" },
  { k: "MCP", b: "Claude can subscribe", s: "renew_subscribe, renew_cancel and three more tools, inside the account's rules.", href: `${repoUrl}/tree/main/mcp` },
];

export function BuiltOn() {
  return (
    <section className="band" id="aevum">
      <div className="shell">
        <div className="section-head">
          <div className="stack">
            <h2>Every piece does a real job.</h2>
          </div>
          <p>Renew uses what tUSD8 and Aevum already offer, so the only new trust is a small contract you can read.</p>
        </div>
        <div className="tiles">
          {AEVUM.map((t) => (
            <a className="tile" key={t.k} href={t.href ?? "#"} target={t.href?.startsWith("/") ? undefined : "_blank"} rel="noreferrer">
              <span className="k">{t.k}</span>
              <b>{t.b}</b>
              <span>{t.s}</span>
            </a>
          ))}
        </div>
        <div className="fit">
          <div className="fit-head">
            <h3>Built ahead of QDay&apos;s own payment plan.</h3>
            <p>
              QDay&apos;s <a href={ROADMAP} target="_blank" rel="noreferrer">payment roadmap</a> lists the pieces of its Phase 1.5 network, due on mainnet in Q1 2027. Renew
              already runs three of them on Aevum, ready to move onto the official SDK, paymaster and session keys as they ship.
            </p>
          </div>
          <table className="fit-table">
            <thead><tr><th>QDay plans</th><th>Renew runs today</th></tr></thead>
            <tbody>
              {FIT.map(([a, q, r]) => (
                <tr key={a}><td><b>{a}</b><span>{q}</span></td><td>{r}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

const ROADMAP = "https://github.com/qday-io/qday-wiki/blob/main/guide/handbook/roadmap/payment-roadmap/index.md";
const FIT: [string, string, string][] = [
  ["Subscription", "Recurring pay with limits per period", "Signed mandates with price, period and a period limit, enforced by the contract, with failure records, grace and recovery"],
  ["Webhooks", "Signed notifications when a payment lands", "HMAC-signed charge and subscription events, retried with backoff, with a delivery log"],
  ["Agent payment", "Max per payment, allowlisted payees, expiry", "Agent accounts that check top price, periods, subscription count and expiry on every signature"],
  ["Native PQC accounts", "Same payment APIs on quantum-safe accounts", "Mandates are verified through ERC-1271, so a post-quantum account works with Renew unchanged"],
];

const FAQ = [
  ["Is Renew a card?", "No. Renew issues no card numbers and needs none. It is recurring billing a business adds, like a payment link: the customer signs one capped approval from their own stablecoin wallet, and the contract charges each period. Nothing sits in between that a card partner could switch off."],
  ["Where do I get stablecoins?", "In Nigeria, people buy USDT or USDC with naira by bank transfer on a local exchange (two, Quidax and Busha, hold provisional SEC licences), then send them to their own wallet. To try Renew you need none of that: it runs on Aevum testnet, and a new wallet gets 0.20 tUSD8 free to start."],
  ["Can I pay ChatGPT or Netflix with Renew today?", "Not today. Renew is billing a business adds, like a payment link, so the business chooses to take it. That is on purpose: a card bolted on from the outside depends on a card partner who can switch it off, as five Nigerian card apps learned in July 2022. Renew starts with the businesses that already lose customers on renewal day, such as African SaaS, creators, schools and agencies, and gives them a pay link, a two-line button, webhooks and a dashboard."],
  ["Is this real money?", "Not yet. Renew runs on QDay Aevum testnet with tUSD8 test tokens, so you can try everything for free. Mainnet follows when Aevum launches it."],
  ["Can a business take more than I agreed?", "No. The price, the period and the number of periods are in your signature, and the contract checks every charge against them. A business can pause a plan or end your subscription, never raise the price."],
  ["What happens if my balance is short?", "You get a warning before the renewal. If it still fails, the failure is recorded on chain, your access stays on through a grace window, and Renew retries. Top up and it's paid. If the window passes, that period is skipped, never charged later."],
  ["How do I cancel?", "Tap Cancel and sign. Renew relays it for free. From that block on, the contract refuses every charge. You can also revoke every approval at once."],
  ["What language are notices in?", "English by default. Each subscriber can pick Nigerian Pidgin, Yoruba, Hausa or French in My subscriptions with one signature, no gas, and every notice after that, in the app and on Telegram, uses it. Amounts, dates and links are checked against the English facts before a translation is sent."],
  ["Do I need a wallet or gas?", "To try it, no: the live tour makes a throwaway wallet for you. To subscribe, any EVM wallet with tUSD8. You never need tQDAY for gas: Renew's relayer pays it."],
  ["What does it cost?", "Nothing for subscribers. Businesses pay a 0.5% fee on each charge on testnet, taken on chain and shown on every charge. The contract caps the fee at 5%."],
  ["Can an AI agent spend my money?", "Only from its own account, only inside the rules you set: top price, number of periods, number of subscriptions, approved businesses, expiry. The account enforces them, and you can revoke the agent instantly."],
];

export function Faq() {
  return (
    <section className="band" id="faq">
      <div className="shell" style={{ maxWidth: 860 }}>
        <div className="stack" style={{ marginBottom: 24 }}>
          <h2>What people ask first.</h2>
        </div>
        <div className="faq">
          {FAQ.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function FinalCta({ live }: { live: number }) {
  return (
    <section className="band cta-final">
      <div className="shell stack-lg" style={{ alignItems: "center" }}>
        <h2 style={{ maxWidth: 820 }}>Sign once. Renew does the rest, and stops the moment you say so.</h2>
        <div className="row" style={{ justifyContent: "center" }}>
          <Link className="btn primary lg" href="/try">Try it free, no wallet <ArrowIcon /></Link>
          <Link className="btn lg" href={`/pay/${live}`}>Subscribe to Quill Pro</Link>
        </div>
      </div>
    </section>
  );
}
