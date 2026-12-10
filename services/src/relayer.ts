import { agentAccountAbi, agentAccountFactoryAbi, CHARGE_RESULT, mandateTypedData, permitBytesAbi, renewAbi } from "@aevum-kit/aevum";
import {
  BaseError,
  ContractFunctionRevertedError,
  getAddress,
  hashTypedData,
  isAddress,
  isHex,
  parseEventLogs,
  type Abi,
  type Address,
  type Hash,
  type Hex,
} from "viem";
import { z } from "zod";
import { chainNow, lower, now, walletFor, type Ctx, type Role } from "./env";
import { ingestLogs } from "./indexer";

/**
 * Gasless relayer. Subscribers, owners and agents sign; the relayer pays the gas.
 * It only ever calls Renew, tUSD8.permit (spender = Renew), the factory, or a factory-made
 * AgentAccount, and it simulates every call first so a bad request costs nothing.
 */

const addr = z.string().refine(isAddress, "not an address").transform((a) => getAddress(a));
const hex = z.string().refine((x) => isHex(x), "not hex").transform((x) => x as Hex);
const uint = z.union([z.string(), z.number()]).transform((x, c) => {
  try {
    const v = BigInt(x);
    if (v < 0n) throw new Error();
    return v;
  } catch {
    c.addIssue({ code: "custom", message: "not an unsigned integer" });
    return z.NEVER;
  }
});

export const SubscribeBody = z.object({
  mandate: z.object({
    subscriber: addr,
    planId: uint,
    price: uint,
    period: uint,
    grace: uint,
    maxPeriods: uint,
    nonce: uint,
    deadline: uint,
  }),
  mandateSig: hex,
  permit: z.object({ value: uint, deadline: uint, signature: hex }).nullable().optional(),
});

export const CancelBody = z.object({ subId: uint, deadline: uint, sig: hex });

export const PermitBody = z.object({ owner: addr, value: uint, deadline: uint, signature: hex });

export const CreateAccountBody = z.object({
  owner: addr,
  policy: z.object({
    agent: addr,
    expiresAt: uint,
    minPeriod: uint,
    maxPeriods: uint,
    maxSubscriptions: uint,
    maxPrice: uint,
    maxAllowance: uint,
  }),
  merchants: z.array(addr).max(20),
  salt: uint.default(0n),
});

export const TransferAuthBody = z.object({
  from: addr,
  to: addr,
  value: uint,
  validAfter: uint,
  validBefore: uint,
  nonce: hex,
  signature: hex,
});

export const ExecuteBody = z.object({ account: addr, target: addr, data: hex, deadline: uint, sig: hex });

export class RelayError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const FRIENDLY: Record<string, string> = {
  PlanNotFound: "This plan doesn't exist.",
  PlanInactive: "This plan is paused by the business.",
  TermsMismatch: "The plan's price or period doesn't match what was signed. Reload and sign again.",
  BadMaxPeriods: "The number of periods must be between 1 and 1000.",
  SignatureExpired: "The signature has expired. Please sign again.",
  NonceUsed: "This subscription request was already submitted.",
  InvalidSignature: "The signature doesn't match the account.",
  SubscriptionNotFound: "This subscription doesn't exist.",
  NotSubscriber: "Only the subscriber can cancel.",
  AlreadyClosed: "This subscription is already cancelled or ended.",
  NotOwner: "Only the account owner can do this.",
  CallFailed: "The account's call failed.",
  ZeroAddress: "An address is missing.",
};

const CHARGE_FRIENDLY: Record<string, string> = {
  InsufficientBalance: "The wallet doesn't have enough tUSD8 for the first payment.",
  InsufficientAllowance: "Renew isn't approved to collect the first payment. Sign the approval too.",
  TransferFailed: "The token transfer failed.",
  NotDue: "Nothing is due.",
};

/** Turn a viem revert into a RelayError with a plain-language message. */
export function explainRevert(e: unknown): RelayError {
  if (e instanceof RelayError) return e;
  if (e instanceof BaseError) {
    const rev = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    const name = rev?.data?.errorName;
    if (name === "ChargeNotPossible") {
      const reason = CHARGE_RESULT[Number(rev?.data?.args?.[0])] ?? "Unknown";
      return new RelayError(400, `ChargeNotPossible:${reason}`, CHARGE_FRIENDLY[reason] ?? "The first payment couldn't be collected.");
    }
    if (name) return new RelayError(400, name, FRIENDLY[name] ?? name);
    if (rev?.reason) return new RelayError(400, "Reverted", rev.reason);
    return new RelayError(502, "ChainError", e.shortMessage);
  }
  return new RelayError(500, "Internal", e instanceof Error ? e.message : String(e));
}

export interface Call {
  address: Address;
  abi: Abi;
  functionName: string;
  args: readonly unknown[];
}

export interface SendOptions {
  role?: Role;
  /** Send without simulating, with this gas limit, and accept a revert: used to put a refusal on chain. */
  expectRevertGas?: bigint;
}

/**
 * Hand out the next nonce for a wallet: the larger of what the chain reports and what we last gave out.
 * If we're more than 4 ahead of the chain, or nothing was sent for a minute, a send must have failed
 * and left a gap, so start again from the chain's count.
 */
export async function nextNonce(ctx: Ctx, address: Address): Promise<number> {
  const chain = await ctx.client.getTransactionCount({ address, blockTag: "pending" });
  const at = now();
  const row = await ctx.env.DB.prepare(
    `INSERT INTO nonces (address, next, at) VALUES (?1, ?2 + 1, ?3)
     ON CONFLICT(address) DO UPDATE SET
       next = (CASE WHEN nonces.at < ?3 - 60 OR ?2 > nonces.next OR nonces.next > ?2 + 4 THEN ?2 ELSE nonces.next END) + 1,
       at = ?3
     RETURNING next - 1 AS n`,
  )
    .bind(lower(address), chain, at)
    .first<{ n: number }>();
  return row?.n ?? chain;
}

/** Simulate, send (legacy tx, retry on nonce races), wait, and index the receipt. */
export async function relay(ctx: Ctx, kind: string, call: Call, requester?: string, opts: SendOptions = {}) {
  const wallet = walletFor(ctx, opts.role ?? "relayer");
  let gas: bigint;
  if (opts.expectRevertGas) {
    gas = (opts.expectRevertGas * 10n) / 13n;
  } else {
    // Aevum's RPC is served by several nodes, and one may not have seen a transaction mined a
    // moment ago (a top-up, a starter balance). A refusal is checked once more before it's believed.
    // The gas estimate can land on yet another node, so it is retried together with the check.
    for (let attempt = 0; ; attempt++) {
      try {
        await ctx.client.simulateContract({ ...call, account: wallet.account } as Parameters<typeof ctx.client.simulateContract>[0]);
        gas = await ctx.client.estimateContractGas({ ...call, account: wallet.account } as Parameters<typeof ctx.client.estimateContractGas>[0]);
        break;
      } catch (e) {
        if (attempt >= 2) throw explainRevert(e);
        await new Promise((res) => setTimeout(res, 2500));
      }
    }
  }
  let hash: Hash | undefined;
  let lastErr: unknown;
  for (let i = 0; i < 3 && !hash; i++) {
    try {
      hash = await wallet.writeContract({
        ...call,
        type: "legacy",
        gas: (gas * 13n) / 10n,
        nonce: await nextNonce(ctx, wallet.account.address),
      } as never);
    } catch (e) {
      lastErr = e;
      const msg = e instanceof Error ? e.message.toLowerCase() : "";
      if (!msg.includes("nonce") && !msg.includes("replacement") && !msg.includes("already known")) break;
    }
  }
  if (!hash) throw explainRevert(lastErr);
  await ctx.env.DB.prepare("INSERT OR IGNORE INTO relays (tx_hash, kind, requester, status, created_at) VALUES (?, ?, ?, 'sent', ?)")
    .bind(hash, kind, requester ? lower(requester) : null, now())
    .run();
  const receipt = await waitReceipt(ctx, hash);
  await ctx.env.DB.prepare("UPDATE relays SET status = ? WHERE tx_hash = ?").bind(receipt.status, hash).run();
  if (receipt.status !== "success") {
    if (opts.expectRevertGas) return receipt;
    throw new RelayError(502, "Reverted", "The transaction reverted on chain.");
  }
  // The cron indexer catches anything missed here, so a slow notice never fails a payment that went through.
  await ingestLogs(ctx, receipt.logs).catch((e) => console.error("[relay] ingest", hash, e));
  return receipt;
}

/**
 * Poll for the receipt ourselves. Aevum makes a block every few seconds, but its RPC sometimes drops a
 * request; viem's watcher gives up on the first such error and the person saw "Something went wrong"
 * for a transaction that had gone through. Here a dropped poll is just retried.
 */
export async function waitReceipt(ctx: Ctx, hash: Hash) {
  const end = Date.now() + 120_000;
  while (Date.now() < end) {
    try {
      const r = await ctx.client.getTransactionReceipt({ hash });
      if (r) return r;
    } catch {
      // not mined yet, or the RPC dropped this poll
    }
    await new Promise((res) => setTimeout(res, 1500));
  }
  throw new RelayError(504, "Pending", "Sent to Aevum, but it's taking longer than usual to confirm. Refresh in a minute: it will show up once it does.");
}

export async function relaySubscribe(ctx: Ctx, body: z.infer<typeof SubscribeBody>) {
  const m = body.mandate;
  if (m.deadline < BigInt(await chainNow(ctx))) throw new RelayError(400, "SignatureExpired", FRIENDLY.SignatureExpired);
  const permit = body.permit ?? { value: 0n, deadline: 0n, signature: "0x" as Hex };
  let receipt;
  try {
    receipt = await relay(
      ctx,
      "subscribe",
      {
        address: ctx.dep.renew,
        abi: renewAbi,
        functionName: "subscribe",
        args: [m, body.mandateSig, permit],
      },
      m.subscriber,
    );
  } catch (e) {
    throw await agentReason(ctx, m, body.mandateSig, e);
  }
  const ev = parseEventLogs({ abi: renewAbi, logs: receipt.logs, eventName: "Subscribed" })[0];
  return { txHash: receipt.transactionHash, subId: ev ? Number(ev.args.subId) : null };
}

/**
 * If the subscriber is an agent account and the signature was refused, ask the account why
 * (its policy explains itself on chain): "price above limit", "business not approved", …
 */
async function agentReason(ctx: Ctx, m: z.infer<typeof SubscribeBody>["mandate"], sig: Hex, e: unknown): Promise<unknown> {
  if (!(e instanceof RelayError) || e.code !== "InvalidSignature") return e;
  const known = await ctx.env.DB.prepare("SELECT 1 FROM agent_accounts WHERE account = ?").bind(lower(m.subscriber)).first();
  if (!known) return e;
  try {
    const digest = hashTypedData(mandateTypedData(ctx.chain.id, ctx.dep.renew, m));
    const [ok, reason] = await ctx.client.readContract({ address: m.subscriber, abi: agentAccountAbi, functionName: "checkAgentSignature", args: [digest, sig] });
    if (!ok) return new RelayError(403, "AgentRefused", `The agent account refused: ${reason}.`);
  } catch {
    // fall through to the generic error
  }
  return e;
}

export async function relayCancel(ctx: Ctx, body: z.infer<typeof CancelBody>) {
  const receipt = await relay(ctx, "cancel", {
    address: ctx.dep.renew,
    abi: renewAbi,
    functionName: "cancelBySig",
    args: [body.subId, body.deadline, body.sig],
  });
  return { txHash: receipt.transactionHash };
}

/**
 * "Pay now": anyone may trigger the charge of a due period (the contract is permissionless).
 * Used after a top-up so a past-due subscription recovers right away instead of at the next retry.
 */
export async function relayCharge(ctx: Ctx, subId: bigint) {
  const receipt = await relay(ctx, "charge", { address: ctx.dep.renew, abi: renewAbi, functionName: "charge", args: [subId] });
  return { txHash: receipt.transactionHash };
}

/** Set Renew's allowance by permit: top up for upcoming renewals, or 0 to revoke everything. */
export async function relayPermit(ctx: Ctx, body: z.infer<typeof PermitBody>) {
  const receipt = await relay(
    ctx,
    body.value === 0n ? "revoke" : "permit",
    {
      address: ctx.dep.token,
      abi: permitBytesAbi,
      functionName: "permit",
      args: [body.owner, ctx.dep.renew, body.value, body.deadline, body.signature],
    },
    body.owner,
  );
  return { txHash: receipt.transactionHash };
}

export async function relayCreateAccount(ctx: Ctx, body: z.infer<typeof CreateAccountBody>) {
  const p = body.policy;
  const t = await chainNow(ctx);
  if (p.expiresAt <= BigInt(t)) throw new RelayError(400, "BadPolicy", "The agent's permission must expire in the future.");
  if (p.expiresAt > BigInt(t + 366 * 86400)) throw new RelayError(400, "BadPolicy", "Pick an expiry within a year.");
  const policy = {
    agent: p.agent,
    expiresAt: Number(p.expiresAt),
    minPeriod: Number(p.minPeriod),
    maxPeriods: Number(p.maxPeriods),
    maxSubscriptions: Number(p.maxSubscriptions),
    maxPrice: p.maxPrice,
    maxAllowance: p.maxAllowance,
  };
  const args = [body.owner, policy, body.merchants, body.salt] as const;
  const account = await ctx.client.readContract({
    address: ctx.dep.agentAccountFactory,
    abi: agentAccountFactoryAbi,
    functionName: "accountAddress",
    args,
  });
  const code = await ctx.client.getCode({ address: account });
  if (code && code !== "0x") return { account, txHash: null, existed: true };
  const receipt = await relay(
    ctx,
    "create-account",
    { address: ctx.dep.agentAccountFactory, abi: agentAccountFactoryAbi, functionName: "create", args },
    body.owner,
  );
  return { account, txHash: receipt.transactionHash, existed: false };
}

/** Owner actions on an AgentAccount (revoke agent, change policy, withdraw, cancel) by signature. */
export async function relayExecute(ctx: Ctx, body: z.infer<typeof ExecuteBody>) {
  const known = await ctx.env.DB.prepare("SELECT 1 FROM agent_accounts WHERE account = ?").bind(lower(body.account)).first();
  if (!known) throw new RelayError(400, "UnknownAccount", "Only accounts made by the Renew factory can be relayed.");
  const owner = await ctx.client.readContract({ address: body.account, abi: agentAccountAbi, functionName: "owner" });
  const receipt = await relay(
    ctx,
    "execute",
    {
      address: body.account,
      abi: agentAccountAbi,
      functionName: "executeBySig",
      args: [body.target, 0n, body.data, body.deadline, body.sig],
    },
    owner,
  );
  return { txHash: receipt.transactionHash };
}

const transferAuthAbi = [
  {
    type: "function",
    name: "transferWithAuthorization",
    stateMutability: "nonpayable",
    inputs: [
      { name: "from", type: "address" },
      { name: "to", type: "address" },
      { name: "value", type: "uint256" },
      { name: "validAfter", type: "uint256" },
      { name: "validBefore", type: "uint256" },
      { name: "nonce", type: "bytes32" },
      { name: "signature", type: "bytes" },
    ],
    outputs: [],
  },
] as const;

/** Fund an agent account without gas: the owner signs an EIP-3009 authorization, the relayer submits it. */
export async function relayFundAgent(ctx: Ctx, body: z.infer<typeof TransferAuthBody>) {
  const known = await ctx.env.DB.prepare("SELECT owner FROM agent_accounts WHERE account = ?").bind(lower(body.to)).first<{ owner: string }>();
  if (!known) throw new RelayError(400, "UnknownAccount", "Gasless funding only goes to agent accounts made by Renew.");
  const receipt = await relay(
    ctx,
    "fund-agent",
    {
      address: ctx.dep.token,
      abi: transferAuthAbi,
      functionName: "transferWithAuthorization",
      args: [body.from, body.to, body.value, body.validAfter, body.validBefore, body.nonce, body.signature],
    },
    body.from,
  );
  return { txHash: receipt.transactionHash };
}

/** Simple fixed-window rate limit in D1 (per key, per minute). */
export async function rateLimit(ctx: Ctx, key: string, perMinute: number) {
  const window = Math.floor(now() / 60);
  const row = await ctx.env.DB.prepare(
    `INSERT INTO rate_limits (key, window, count) VALUES (?, ?, 1)
     ON CONFLICT(key, window) DO UPDATE SET count = count + 1 RETURNING count`,
  )
    .bind(key, window)
    .first<{ count: number }>();
  if ((row?.count ?? 0) > perMinute) throw new RelayError(429, "RateLimited", "Too many requests. Try again in a minute.");
}
