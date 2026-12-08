/**
 * Renew MCP server. Gives an AI agent five tools to pay for subscriptions in tUSD8 on QDay Aevum,
 * through its AgentAccount. The agent's key signs; the account checks every signature against the
 * owner's policy (approved businesses, max price, max periods, …) and Renew's relayer pays the gas.
 *
 * Env:
 *   RENEW_AGENT_KEY  the agent's private key (testnet). Its address must be the account's policy agent.
 *   RENEW_ACCOUNT    the AgentAccount address (create one at https://renew.iamalikex.tech/agents).
 *   RENEW_API        default https://renew.iamalikex.tech/api
 *   RENEW_RPC        default https://rpc-test.qday.info
 */
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import {
  agentAccountAbi,
  agentCancelSig,
  agentPermitSig,
  agentSubscribeSig,
  cancelTypedData,
  erc20Abi,
  formatUsd8,
  mandateTypedData,
  permitTypedData,
  randomNonce,
  type Mandate,
} from "@aevum-kit/aevum";
import { createPublicClient, getAddress, hashTypedData, http, isAddress, parseAbi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import * as z from "zod/v4";

const API = (process.env.RENEW_API ?? "https://renew.iamalikex.tech/api").replace(/\/+$/, "");
const RPC = process.env.RENEW_RPC ?? "https://rpc-test.qday.info";
const key = process.env.RENEW_AGENT_KEY as Hex | undefined;
const accountEnv = process.env.RENEW_ACCOUNT;

const agent = key ? privateKeyToAccount((key.startsWith("0x") ? key : `0x${key}`) as Hex) : null;
const account = accountEnv && isAddress(accountEnv) ? getAddress(accountEnv) : null;
const client = createPublicClient({ transport: http(RPC) });

interface Config {
  chainId: number;
  renew: Address;
  token: Address;
}
interface Plan {
  id: number;
  merchant: string;
  price: string;
  period: number;
  periodText: string;
  grace: number;
  graceText: string;
  active: boolean;
  metadata: { name?: string; business?: string };
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v)),
  });
  const data = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok) throw new Error(data.message ?? `Renew API error ${res.status}`);
  return data;
}

let cfg: Config | null = null;
const config = async () => (cfg ??= await api<Config>("/v1/config"));

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const fail = (t: string) => ({ content: [{ type: "text" as const, text: t }], isError: true });

function needAccount() {
  if (!agent || !account) {
    return fail("Renew isn't set up for this agent. Set RENEW_AGENT_KEY and RENEW_ACCOUNT (create an agent account at https://renew.iamalikex.tech/agents).");
  }
  return null;
}

const planLine = (p: Plan) =>
  `#${p.id} ${p.metadata.name ?? "Plan"}${p.metadata.business ? ` by ${p.metadata.business}` : ""}: ${formatUsd8(BigInt(p.price))} tUSD8 every ${p.periodText}` +
  `${p.active ? "" : " (paused)"} [business ${p.merchant}]`;

const server = new McpServer({ name: "renew", version: "0.1.0" });

server.registerTool(
  "renew_list_plans",
  {
    description: "List subscription plans on Renew (QDay Aevum testnet): id, name, business, price in tUSD8 and how often it renews.",
    inputSchema: z.object({ business: z.string().optional().describe("Only plans from this business address") }),
  },
  async ({ business }) => {
    const q = business && isAddress(business) ? `?merchant=${business}` : "";
    const { plans } = await api<{ plans: Plan[] }>(`/v1/plans${q}`);
    return text(plans.length ? plans.map(planLine).join("\n") : "No plans found.");
  },
);

server.registerTool(
  "renew_account",
  {
    description: "Show this agent's Renew account: balance and the spending policy its owner set (max price, approved businesses, limits, expiry).",
    inputSchema: z.object({}),
  },
  async () => {
    const missing = needAccount();
    if (missing) return missing;
    const c = await config();
    const [policy, balance] = await Promise.all([
      client.readContract({ address: account!, abi: agentAccountAbi, functionName: "policy" }),
      client.readContract({ address: c.token, abi: erc20Abi, functionName: "balanceOf", args: [account!] }),
    ]);
    const [a, expiresAt, minPeriod, maxPeriods, maxSubscriptions, maxPrice, maxAllowance] = policy;
    const revoked = /^0x0+$/.test(a);
    return text(
      [
        `Account ${account} · balance ${formatUsd8(balance)} tUSD8`,
        revoked ? "The owner has REVOKED this agent. It can't subscribe to anything." : `Agent ${a} may:`,
        `- pay at most ${formatUsd8(maxPrice)} tUSD8 per period, renewing no faster than every ${minPeriod} s`,
        `- commit to at most ${maxPeriods} periods per subscription, ${maxSubscriptions} subscriptions in total`,
        `- approve at most ${formatUsd8(maxAllowance)} tUSD8 for Renew`,
        `- until ${new Date(Number(expiresAt) * 1000).toISOString()}`,
        "- only with businesses the owner approved",
      ].join("\n"),
    );
  },
);

server.registerTool(
  "renew_subscribe",
  {
    description:
      "Subscribe this agent's account to a Renew plan. Pays the first period now; later periods renew automatically. " +
      "The account refuses anything outside the owner's policy and says why. Costs no gas.",
    inputSchema: z.object({
      planId: z.number().int().positive().describe("Plan id from renew_list_plans"),
      periods: z.number().int().min(1).max(1000).default(6).describe("How many periods to commit to (can cancel earlier)"),
    }),
  },
  async ({ planId, periods }) => {
    const missing = needAccount();
    if (missing) return missing;
    const c = await config();
    const { plan: p } = await api<{ plan: Plan }>(`/v1/plans/${planId}`);
    const block = await client.getBlock();
    const deadline = block.timestamp + 900n;
    const m: Mandate = {
      subscriber: account!,
      planId: BigInt(p.id),
      price: BigInt(p.price),
      period: BigInt(p.period),
      grace: BigInt(p.grace),
      maxPeriods: BigInt(periods),
      nonce: randomNonce(),
      deadline,
    };
    const mDigest = hashTypedData(mandateTypedData(c.chainId, c.renew, m));
    const mandateSig = agentSubscribeSig(m, await agent!.sign({ hash: mDigest }));
    const [ok, reason] = await client.readContract({ address: account!, abi: agentAccountAbi, functionName: "checkAgentSignature", args: [mDigest, mandateSig] });
    if (!ok) return fail(`Refused by the account's policy: ${reason}. Nothing was paid. (${planLine(p)})`);

    const nonce = await client.readContract({ address: c.token, abi: parseAbi(["function nonces(address) view returns (uint256)"]), functionName: "nonces", args: [account!] });
    const value = m.price * m.maxPeriods;
    const pDigest = hashTypedData(permitTypedData(c.chainId, c.token, account!, c.renew, value, nonce, deadline));
    const permitSig = agentPermitSig(c.renew, value, nonce, deadline, await agent!.sign({ hash: pDigest }));
    const [pOk, pReason] = await client.readContract({ address: account!, abi: agentAccountAbi, functionName: "checkAgentSignature", args: [pDigest, permitSig] });
    if (!pOk) return fail(`Refused by the account's policy: ${pReason}. Try fewer periods. Nothing was paid.`);

    try {
      const r = await api<{ txHash: string; subId: number }>("/v1/relay/subscribe", { mandate: m, mandateSig, permit: { value, deadline, signature: permitSig } });
      return text(
        `Subscribed to ${planLine(p)} as subscription #${r.subId}. Paid ${formatUsd8(m.price)} tUSD8 now; commits to at most ${periods} periods ` +
          `(${formatUsd8(value)} tUSD8). Transaction: https://explorer-test.qday.info/tx/${r.txHash}`,
      );
    } catch (e) {
      return fail(`Couldn't subscribe: ${e instanceof Error ? e.message : String(e)}`);
    }
  },
);

server.registerTool(
  "renew_my_subscriptions",
  {
    description: "List this agent account's subscriptions: status, price, next renewal and how much is still committed.",
    inputSchema: z.object({}),
  },
  async () => {
    const missing = needAccount();
    if (missing) return missing;
    const { subscriptions } = await api<{
      subscriptions: { id: number; plan: { name: string } | null; planId: number; status: string; price: string; periodText: string; nextChargeAt: number | null; remainingCommitment: string }[];
    }>(`/v1/subscriptions?subscriber=${account}`);
    if (!subscriptions.length) return text("No subscriptions yet.");
    return text(
      subscriptions
        .map(
          (s) =>
            `#${s.id} ${s.plan?.name ?? `plan ${s.planId}`}: ${s.status}, ${formatUsd8(BigInt(s.price))} tUSD8 every ${s.periodText}` +
            (s.nextChargeAt ? `, next ${new Date(s.nextChargeAt * 1000).toISOString()}` : "") +
            `, up to ${formatUsd8(BigInt(s.remainingCommitment))} tUSD8 still committed`,
        )
        .join("\n"),
    );
  },
);

server.registerTool(
  "renew_cancel",
  {
    description: "Cancel one of this agent's subscriptions. Nothing more can be charged for it after this. Costs no gas.",
    inputSchema: z.object({ subscriptionId: z.number().int().positive() }),
  },
  async ({ subscriptionId }) => {
    const missing = needAccount();
    if (missing) return missing;
    const c = await config();
    const block = await client.getBlock();
    const deadline = block.timestamp + 900n;
    const digest = hashTypedData(cancelTypedData(c.chainId, c.renew, BigInt(subscriptionId), deadline));
    const sig = agentCancelSig(BigInt(subscriptionId), deadline, await agent!.sign({ hash: digest }));
    try {
      const r = await api<{ txHash: string }>("/v1/relay/cancel", { subId: subscriptionId, deadline, sig });
      return text(`Cancelled subscription #${subscriptionId}. Transaction: https://explorer-test.qday.info/tx/${r.txHash}`);
    } catch (e) {
      return fail(`Couldn't cancel: ${e instanceof Error ? e.message : String(e)}`);
    }
  },
);

await server.connect(new StdioServerTransport());
