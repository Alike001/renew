"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import { agentAccountAbi, agentPermitSig, agentSubscribeSig, mandateTypedData, permitTypedData, randomNonce, type Mandate } from "@aevum-kit/aevum";
import { useEffect, useState } from "react";
import { encodeFunctionData, hashTypedData, isAddress, parseAbi, parseUnits, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { usePublicClient } from "wagmi";
import { api, ApiError, useApi, useConfig, type Plan, type Subscription } from "@/lib/api";
import { useRenew } from "@/lib/actions";
import { chain } from "@/lib/env";
import { explain } from "@/lib/errors";
import { addrUrl, duration, short, txUrl, usd, when } from "@/lib/format";
import { BlockIcon, BotIcon, CheckIcon, ShieldIcon } from "@/components/Icons";
import { ActionButton, Code, Empty, Proof, StatusPill } from "@/components/ui";
import { RenewCard } from "@/components/RenewCard";

interface AgentAccount {
  account: string;
  owner: string;
  agent: string;
  created_at: number;
  tx_hash: string;
  balance: string;
  policy: { agent: string; expiresAt: number; minPeriod: number; maxPeriods: number; maxSubscriptions: number; maxPrice: string; maxAllowance: string; revoked: boolean };
}

const AGENT_KEY = "renew:demo-agent-key";

/** The demo agent's key lives in this browser (testnet only). A real agent keeps its own key, e.g. the Renew MCP server. */
function useDemoAgent(): PrivateKeyAccount | null {
  const [acct, setAcct] = useState<PrivateKeyAccount | null>(null);
  useEffect(() => {
    let k = localStorage.getItem(AGENT_KEY) as Hex | null;
    if (!k) {
      k = generatePrivateKey();
      localStorage.setItem(AGENT_KEY, k);
    }
    setAcct(privateKeyToAccount(k));
  }, []);
  return acct;
}

export default function AgentsPage() {
  const renew = useRenew();
  const agent = useDemoAgent();
  const accounts = useApi<{ accounts: AgentAccount[] }>(renew.address ? `/v1/agents?owner=${renew.address}` : null, { refetchMs: 8000 });
  // Revoked accounts with nothing left in them are folded away, so the page leads with what's in use.
  const all = accounts.data?.accounts ?? [];
  const isPast = (a: AgentAccount) => a.policy.revoked && BigInt(a.balance || "0") === 0n;
  const current = all.filter((a) => !isPast(a));
  const past = all.filter(isPast);
  const [creating, setCreating] = useState(false);
  // The chain catches up within a few seconds of a change: read again a few times so the page follows.
  const refetchBurst = () => {
    accounts.refetch();
    [2500, 6000, 12000].forEach((ms) => setTimeout(() => accounts.refetch(), ms));
  };

  return (
    <main className="shell">
      <section className="stack" style={{ maxWidth: 780 }}>
        <span className="eyebrow">Agent accounts · ERC-1271</span>
        <h1 style={{ fontSize: "clamp(30px,4vw,46px)" }}>Let your AI agent pay for things, inside limits you set.</h1>
        <p className="lead">
          An agent account is a small smart wallet. Your agent can sign up for data feeds and tools with it, but the account itself checks every signature against your policy:
          which businesses, how much per period, how often, how many. Anything outside the policy is refused on chain. You can revoke the agent with one signature.
        </p>
      </section>

      {!renew.isConnected ? (
        <div className="card row between">
          <span className="muted">Connect the wallet that will own the agent account. Creating it and funding it cost no gas.</span>
          <ConnectButton.Custom>{({ openConnectModal }) => <button className="btn primary" onClick={openConnectModal}>Connect wallet</button>}</ConnectButton.Custom>
        </div>
      ) : null}

      {renew.isConnected && accounts.isLoading && !accounts.data ? <Empty>Loading…</Empty> : null}
      {renew.isConnected && current.length ? (
        <section className="stack-lg">
          {current.map((a) => <AccountCard key={a.account} a={a} agent={agent} onChange={refetchBurst} />)}
        </section>
      ) : null}

      <div className="split">
        <div className="stack-lg">
          {renew.isConnected ? (
            current.length && !creating ? (
              <div className="card row between">
                <div className="stack" style={{ gap: 2 }}>
                  <h3>Another agent?</h3>
                  <span className="small muted">Each agent gets its own account, balance and limits.</span>
                </div>
                <button className="btn" onClick={() => setCreating(true)}>New agent account</button>
              </div>
            ) : (
              <CreateAccount agent={agent} onClose={current.length ? () => setCreating(false) : undefined} onCreated={() => { setCreating(false); refetchBurst(); }} />
            )
          ) : null}
        </div>
        <aside className="stack">
          <div className="card stack">
            <div className="row"><BotIcon /><h3>Use it from Claude or any MCP client</h3></div>
            <p className="small muted">The Renew MCP server gives an agent five tools: <code>renew_list_plans</code>, <code>renew_account</code>, <code>renew_subscribe</code>, <code>renew_my_subscriptions</code> and <code>renew_cancel</code>. It signs with the agent key, and the account enforces your policy.</p>
            <Code>{`{
  "mcpServers": {
    "renew": {
      "command": "node",
      "args": ["/path/to/renew/mcp/dist/index.mjs"],
      "env": {
        "RENEW_AGENT_KEY": "0x…agent key…",
        "RENEW_ACCOUNT": "0x…agent account…"
      }
    }
  }
}`}</Code>
          </div>
          <div className="card stack">
            <div className="row"><ShieldIcon /><h3>How the limits are enforced</h3></div>
            <ul className="small muted stack" style={{ margin: 0, paddingLeft: 18, gap: 6 }}>
              <li>Renew asks the account <code>isValidSignature</code> (ERC-1271) for every subscription and permit.</li>
              <li>The account decodes what the agent signed and checks it against the policy: business, price, period, number of periods, total subscriptions, approval size, expiry.</li>
              <li>The owner can always revoke, change limits, cancel or withdraw, by signature with no gas.</li>
            </ul>
          </div>
        </aside>
      </div>
      {renew.isConnected && past.length ? (
        <details className="card past-agents">
          <summary className="row between">
            <strong>Past agent accounts ({past.length})</strong>
            <span className="small muted">revoked, nothing left in them · show</span>
          </summary>
          <div className="stack-lg" style={{ marginTop: 14 }}>
            {past.map((a) => <AccountCard key={a.account} a={a} agent={agent} onChange={refetchBurst} />)}
          </div>
        </details>
      ) : null}
    </main>
  );
}

function PolicyCard({ p, merchants }: { p: AgentAccount["policy"]; merchants?: string[] }) {
  const period = duration(p.minPeriod).replace(/^1 /, "");
  return (
    <div className="card soft stack" style={{ gap: 6 }}>
      <strong className="small">The agent may</strong>
      <ul className="small stack" style={{ margin: 0, paddingLeft: 18, gap: 2 }}>
        <li>subscribe only to {merchants?.length ? merchants.map(short).join(", ") : "the businesses you approved"}</li>
        <li>pay at most <b className="num">{usd(p.maxPrice)} tUSD8</b> per period, renewing no faster than every {period}</li>
        <li>commit to at most <b>{p.maxPeriods}</b> periods, across at most <b>{p.maxSubscriptions}</b> subscriptions</li>
        <li>approve at most <b className="num">{usd(p.maxAllowance)} tUSD8</b> for Renew</li>
        <li>until {when(Number(p.expiresAt))}</li>
      </ul>
    </div>
  );
}

function CreateAccount({ agent, onCreated, onClose }: { agent: PrivateKeyAccount | null; onCreated: () => void; onClose?: () => void }) {
  const renew = useRenew();
  const { data: cfg } = useConfig();
  const [agentAddr, setAgentAddr] = useState("");
  const [maxPrice, setMaxPrice] = useState("0.10");
  const [maxPeriods, setMaxPeriods] = useState(12);
  const [maxSubs, setMaxSubs] = useState(3);
  const [maxAllowance, setMaxAllowance] = useState("2");
  const [days, setDays] = useState(30);
  const [merchants, setMerchants] = useState("");
  useEffect(() => {
    if (agent && !agentAddr) setAgentAddr(agent.address);
  }, [agent, agentAddr]);
  useEffect(() => {
    if (cfg && !merchants) setMerchants(cfg.demo.merchant);
  }, [cfg, merchants]);

  const list = merchants.split(/[\s,]+/).filter((m) => isAddress(m));
  let price = 0n;
  let allowance = 0n;
  try {
    price = parseUnits(maxPrice || "0", 6);
    allowance = parseUnits(maxAllowance || "0", 6);
  } catch {
    /* typing */
  }
  const policy = {
    agent: agentAddr,
    expiresAt: Math.floor(Date.now() / 1000) + days * 86400,
    minPeriod: 60,
    maxPeriods,
    maxSubscriptions: maxSubs,
    maxPrice: price.toString(),
    maxAllowance: allowance.toString(),
    revoked: false,
  };
  return (
    <div className="card stack">
      <div className="row between">
        <h2 style={{ fontSize: 26 }}>New agent account</h2>
        {onClose ? <button className="btn sm ghost" onClick={onClose}>Close</button> : null}
      </div>
      <div className="grid-2" style={{ gap: 12 }}>
        <label className="field">
          <span>Agent key (address)</span>
          <input className="input mono" value={agentAddr} onChange={(e) => setAgentAddr(e.target.value)} />
          <small>{agent && agentAddr === agent.address ? "This browser's demo agent. Paste your MCP agent's address instead to use it from Claude." : "Your agent's signing address."}</small>
        </label>
        <label className="field">
          <span>Approved businesses</span>
          <input className="input mono" value={merchants} onChange={(e) => setMerchants(e.target.value)} />
          <small>Comma-separated addresses. Default: the Renew demo business.</small>
        </label>
        <label className="field"><span>Max price per period (tUSD8)</span><input className="input num" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} /></label>
        <label className="field"><span>Max approval for Renew (tUSD8)</span><input className="input num" value={maxAllowance} onChange={(e) => setMaxAllowance(e.target.value)} /></label>
        <label className="field"><span>Max periods per subscription</span><input className="input num" type="number" min={1} value={maxPeriods} onChange={(e) => setMaxPeriods(Number(e.target.value))} /></label>
        <label className="field"><span>Max subscriptions</span><input className="input num" type="number" min={1} value={maxSubs} onChange={(e) => setMaxSubs(Number(e.target.value))} /></label>
        <label className="field"><span>Permission expires in (days)</span><input className="input num" type="number" min={1} max={365} value={days} onChange={(e) => setDays(Number(e.target.value))} /></label>
      </div>
      <PolicyCard p={policy} merchants={list} />
      <ActionButton
        className="btn primary"
        disabled={!isAddress(agentAddr) || !list.length || !price}
        run={async () => {
          const { me } = await renew.ready();
          return api<{ account: string; txHash: string | null }>("/v1/relay/agent-account", {
            body: { owner: me, policy, merchants: list, salt: Date.now() },
          });
        }}
        onDone={onCreated}
        pendingLabel="Creating on Aevum…"
      >
        Create agent account (no gas)
      </ActionButton>
    </div>
  );
}

interface Override {
  revoked: boolean;
  balance: string;
  agent: string;
}

interface LogLine {
  at: number;
  tone: "good" | "bad" | "info";
  text: string;
  tx?: string;
}

function AccountCard({ a, agent, onChange }: { a: AgentAccount; agent: PrivateKeyAccount | null; onChange: () => void }) {
  const renew = useRenew();
  const { data: cfg } = useConfig();
  const client = usePublicClient({ chainId: chain.id });
  const subs = useApi<{ subscriptions: Subscription[] }>(`/v1/subscriptions?subscriber=${a.account}`, { refetchMs: 8000 });
  const plans = useApi<{ plans: Plan[] }>("/v1/plans");
  const [log, setLog] = useState<LogLine[]>([]);
  const [ov, setOv] = useState<Partial<Override>>({});
  // Drop each shown-early value once the chain reports the same thing.
  useEffect(() => {
    setOv((x) => {
      const y = { ...x };
      if (y.revoked !== undefined && y.revoked === a.policy.revoked) delete y.revoked;
      if (y.balance !== undefined && y.balance === a.balance) delete y.balance;
      if (y.agent !== undefined && y.agent.toLowerCase() === a.policy.agent.toLowerCase()) delete y.agent;
      return Object.keys(y).length === Object.keys(x).length ? x : y;
    });
  }, [a.policy.revoked, a.balance, a.policy.agent]);
  const [busy, setBusy] = useState<number | null>(null);
  const isMine = agent && a.policy.agent.toLowerCase() === agent.address.toLowerCase();
  const push = (l: Omit<LogLine, "at">) => setLog((x) => [{ ...l, at: Date.now() }, ...x].slice(0, 12));

  // The demo plans, plus the cheapest live plans that fit the price limit, so both outcomes can be tried.
  const all = (plans.data?.plans ?? []).filter((p) => p.active);
  const demo = all.filter((p) => cfg && [cfg.demo.agentPlan, cfg.demo.monthlyPlan, cfg.demo.livePlan].includes(p.id));
  const fits = all.filter((p) => !demo.includes(p) && BigInt(p.price) <= BigInt(a.policy.maxPrice)).sort((x, y) => Number(BigInt(x.price) - BigInt(y.price))).slice(0, 2);
  const candidates = [...fits, ...demo].sort((x, y) => Number(BigInt(x.price) - BigInt(y.price)));
  const over = (p: Plan) => BigInt(p.price) > BigInt(a.policy.maxPrice);

  async function agentSubscribe(p: Plan) {
    if (!agent || !cfg || !client) return;
    setBusy(p.id);
    const periods = Math.min(6, a.policy.maxPeriods);
    push({ tone: "info", text: `Agent: "I'd like ${p.metadata.name ?? `plan #${p.id}`}: ${usd(p.price)} tUSD8 every ${p.periodText}, for ${periods} periods."` });
    try {
      const account = a.account as Address;
      const b = await client.getBlock();
      const dl = b.timestamp + 900n;
      const m: Mandate = { subscriber: account, planId: BigInt(p.id), price: BigInt(p.price), period: BigInt(p.period), grace: BigInt(p.grace), maxPeriods: BigInt(periods), nonce: randomNonce(), deadline: dl };
      const mDigest = hashTypedData(mandateTypedData(chain.id, cfg.renew, m));
      // Ask the account first: it explains its decision.
      const mandateSig = agentSubscribeSig(m, await agent.sign({ hash: mDigest }));
      const [ok, reason] = await client.readContract({ address: account, abi: agentAccountAbi, functionName: "checkAgentSignature", args: [mDigest, mandateSig] });
      if (!ok) {
        push({ tone: "bad", text: `Account: refused (${reason}). Nothing was signed on chain, nothing was paid.` });
        return;
      }
      const nonce = await client.readContract({ address: cfg.token, abi: parseAbi(["function nonces(address) view returns (uint256)"]), functionName: "nonces", args: [account] });
      const value = m.price * m.maxPeriods;
      const pDigest = hashTypedData(permitTypedData(chain.id, cfg.token, account, cfg.renew, value, nonce, dl));
      const permitSig = agentPermitSig(cfg.renew, value, nonce, dl, await agent.sign({ hash: pDigest }));
      const r = await api<{ txHash: string; subId: number }>("/v1/relay/subscribe", { body: { mandate: m, mandateSig, permit: { value, deadline: dl, signature: permitSig } } });
      push({ tone: "good", text: `Account: approved. Subscribed (#${r.subId}), first payment taken.`, tx: r.txHash });
      subs.refetch();
      onChange();
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : explain(e);
      push({ tone: "bad", text: msg });
    } finally {
      setBusy(null);
    }
  }

  const revoke = () => renew.ownerExecute(a.account as Address, a.account as Address, encodeFunctionData({ abi: agentAccountAbi, functionName: "revokeAgent" }));
  const [fundAmount, setFundAmount] = useState("1");
  const fundOk = /^\d*(\.\d{0,6})?$/.test(fundAmount) && Number(fundAmount) > 0;
  // Bring a revoked account back: same limits, a fresh 30 days, and this browser's agent key.
  const newKey = async () => {
    if (!agent || !client) throw new Error("Still loading.");
    const b = await client.getBlock();
    const p = a.policy;
    const policy = {
      agent: agent.address,
      expiresAt: Number(b.timestamp) + 30 * 86400,
      minPeriod: p.minPeriod,
      maxPeriods: p.maxPeriods,
      maxSubscriptions: p.maxSubscriptions,
      maxPrice: BigInt(p.maxPrice),
      maxAllowance: BigInt(p.maxAllowance),
    };
    return renew.ownerExecute(a.account as Address, a.account as Address, encodeFunctionData({ abi: agentAccountAbi, functionName: "setPolicy", args: [policy] } as never));
  };
  const cfgToken = cfg?.token as Address | undefined;
  const cfgRenew = cfg?.renew as Address | undefined;
  const isOwner = !!renew.address && renew.address.toLowerCase() === a.owner.toLowerCase();
  const balance = BigInt(a.balance || "0");
  // The owner moves the account's money back to their own wallet, by signature: Renew pays the gas.
  const withdraw = () =>
    renew.ownerExecute(
      a.account as Address,
      cfgToken!,
      encodeFunctionData({ abi: parseAbi(["function transfer(address to, uint256 value) returns (bool)"]), functionName: "transfer", args: [a.owner as Address, balance] }),
    );
  const openSubs = (subs.data?.subscriptions ?? []).filter((s) => s.status !== "Cancelled" && s.status !== "Ended");
  // Cancel through the account itself: Renew lets a subscriber cancel its own subscription.
  const cancelAll = async () => {
    for (const s of openSubs) {
      await renew.ownerExecute(a.account as Address, cfgRenew!, encodeFunctionData({ abi: parseAbi(["function cancel(uint256 subId)"]), functionName: "cancel", args: [BigInt(s.id)] }));
    }
  };

  // The chain answers a few seconds after a change; show the result at once instead of the old state.
  const revoked = ov.revoked ?? a.policy.revoked;
  const shownBalance = ov.balance ?? a.balance;
  const bal = BigInt(shownBalance || "0");
  const after = (o: Partial<Override>) => () => { setOv((x) => ({ ...x, ...o })); onChange(); };

  return (
    <div className="card agent-acct">
      <div className="row between agent-head">
        <div className="stack" style={{ gap: 2, minWidth: 0 }}>
          <div className="row"><BotIcon /><h3>Agent account</h3>{revoked ? <span className="pill bad">Agent revoked</span> : <span className="pill good">Active</span>}</div>
          <a className="proof mono small truncate" href={addrUrl(a.account) ?? "#"} target="_blank" rel="noreferrer">{a.account}</a>
        </div>
        <div className="stack" style={{ gap: 0, textAlign: "right" }}>
          <span className="small muted">Balance</span>
          <span className="amount" style={{ fontSize: 26 }}>{usd(shownBalance)}<span className="unit">tUSD8</span></span>
        </div>
      </div>

      <div className="agent-body">
        <RenewCard
          variant="agent"
          issuer="Agent account"
          number={short(a.account)}
          title={revoked || /^0x0+$/.test(a.policy.agent) ? "No agent key" : `Agent ${short(ov.agent ?? a.policy.agent)}`}
          amount={usd(shownBalance)}
          every={`balance · max ${usd(a.policy.maxPrice)} a period`}
          stamp={revoked ? { text: "Revoked", tone: "bad", sub: "can't sign" } : null}
          closed={revoked}
          footLeft={`${a.policy.maxSubscriptions} subscriptions max · ${a.policy.maxPeriods} periods`}
          footRight={`until ${when(a.policy.expiresAt)}`}
        />
        <PolicyCard p={a.policy} />
        {isOwner ? (
          <div className="agent-manage">
            {!revoked ? (
              <div className="stack" style={{ gap: 6 }}>
                <span className="label">Add money</span>
                <label className="amount-field wide">
                  <input className="input num" inputMode="decimal" value={fundAmount} onChange={(e) => setFundAmount(e.target.value.replace(/[^0-9.]/g, ""))} aria-label="Amount to add, in tUSD8" />
                  <span className="tiny muted">tUSD8</span>
                </label>
                <ActionButton key="fund" className="btn sm primary block" disabled={!fundOk} run={() => renew.fundAgent(a.account as Address, parseUnits(fundAmount, 6))} onDone={after({ balance: (bal + parseUnits(fundAmount || "0", 6)).toString() })} pendingLabel="Sign in your wallet…" doneLabel="Added">Add {fundOk ? fundAmount : ""} tUSD8 (no gas)</ActionButton>
              </div>
            ) : null}
            {bal > 0n && cfgToken ? (
              <ActionButton key="withdraw" className="btn sm block" run={withdraw} onDone={after({ balance: "0" })} pendingLabel="Sign to withdraw…" doneLabel="Sent to your wallet" confirm={{ title: `Withdraw ${usd(shownBalance)} tUSD8?`, body: `It goes back to your wallet ${short(a.owner)}. Subscriptions paid from this account will fail until it's topped up again.`, yes: "Withdraw", tone: "neutral" }}>Withdraw {usd(shownBalance)} to my wallet</ActionButton>
            ) : null}
            {openSubs.length && cfgRenew ? (
              <ActionButton key="cancel" className="btn sm block" run={cancelAll} onDone={() => { subs.refetch(); onChange(); }} pendingLabel="Sign to cancel…" doneLabel="Cancelled" confirm={{ title: `Cancel ${openSubs.length === 1 ? "its subscription" : `its ${openSubs.length} subscriptions`}?`, body: "Nothing more can be charged for them. One signature each, no gas.", yes: "Cancel them" }}>Cancel its subscriptions</ActionButton>
            ) : null}
            {!revoked ? (
              <ActionButton key="revoke" className="btn sm danger block" run={revoke} onDone={after({ revoked: true })} pendingLabel="Sign to revoke…" doneLabel="Agent revoked" confirm={{ title: "Revoke the agent?", body: "Its key stops working at once: it can't start or change anything. Money already in the account stays there until you withdraw it, and subscriptions it started keep renewing until you cancel them.", yes: "Yes, revoke it" }}>Revoke agent</ActionButton>
            ) : agent ? (
              <ActionButton key="newkey" className="btn sm primary block" run={newKey} onDone={after({ revoked: false, agent: agent.address })} pendingLabel="Sign in your wallet…" doneLabel="Agent is back" confirm={{ title: "Give this account a new agent key?", body: "The account comes back with the same limits for another 30 days, signed by this browser's demo agent. Its money and history stay as they are.", yes: "Use a new key", tone: "neutral" }}>Give it a new agent key</ActionButton>
            ) : null}
            <p className="tiny muted" style={{ margin: 0 }}>
              {revoked
                ? bal > 0n
                  ? "The agent can't sign any more. The money is still yours: withdraw it, or give the account a new key."
                  : "The agent can't sign any more. Give it a new key to use it again."
                : "Only you control this money. The agent spends it inside the rules; you can take back what's left any time."}
            </p>
            <Proof tx={a.tx_hash} label="Created on chain" />
          </div>
        ) : (
          <div className="agent-manage"><Proof tx={a.tx_hash} label="Created on chain" /></div>
        )}
      </div>

      {isMine && !revoked ? (
        <div className="agent-console">
          <div className="stack" style={{ gap: 8 }}>
            <div className="row between"><h3>Agent console</h3><span className="tiny muted">the agent signs in this browser</span></div>
            <ul className="try-list">
              {candidates.map((p) => (
                <li key={p.id}>
                  <span className="stack" style={{ gap: 0, minWidth: 0 }}>
                    <span className="small truncate">{p.metadata.name ?? "A plan"}</span>
                    <span className="tiny muted num">{usd(p.price)} / {p.periodText}{over(p) ? " · over the limit" : ""}</span>
                  </span>
                  <button className={`btn sm${over(p) ? "" : " primary"}`} disabled={busy !== null} onClick={() => agentSubscribe(p)}>
                    {busy === p.id ? <span className="spinner" /> : <BotIcon />} Subscribe
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div className="stack" style={{ gap: 8 }}>
            <strong className="small">What the account decided</strong>
            <div className="card soft list agent-log">
              {log.length ? (
                log.map((l) => (
                  <div key={l.at + l.text} className={`row${l.tone === "bad" ? " shake" : ""}`} style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                    <span className={`event-icon ${l.tone === "good" ? "good" : l.tone === "bad" ? "bad" : "accent"}`}>{l.tone === "good" ? <CheckIcon /> : l.tone === "bad" ? <BlockIcon /> : <BotIcon />}</span>
                    <span style={{ flex: 1 }}>{l.text}</span>
                    {l.tx && txUrl(l.tx) ? <a className="proof" href={txUrl(l.tx)!} target="_blank" rel="noreferrer">tx</a> : null}
                  </div>
                ))
              ) : (
                <span className="muted">Try a plan inside the policy, then one that costs more than the limit.</span>
              )}
            </div>
          </div>
        </div>
      ) : !revoked && !isMine ? (
        <p className="small muted">The agent for this account is <span className="mono">{short(a.policy.agent)}</span>. It acts through its own client, such as the Renew MCP server.</p>
      ) : null}

      {subs.data?.subscriptions.length ? (
        <div className="stack agent-subs" style={{ gap: 6 }}>
          <strong className="small">The agent&apos;s subscriptions</strong>
          {subs.data.subscriptions.map((s) => (
            <div key={s.id} className="row between small">
              <span>{s.plan?.name ?? `#${s.planId}`} · <span className="num">{usd(s.price)}</span> every {s.periodText}</span>
              <StatusPill status={s.status} />
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
