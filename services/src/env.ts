import {
  aevumFork,
  aevumTestnet,
  deployments,
  localAnvil,
  type RenewDeployment,
} from "@aevum-kit/aevum";
import {
  createPublicClient,
  createWalletClient,
  getAddress,
  http,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

export interface Env {
  DB: D1Database;
  /** 44005 (Aevum testnet) or 440050 (`make fork`). */
  CHAIN_ID: string;
  RPC_URL?: string;
  /** Overrides for local runs (the fork's addresses are not in the shared package). */
  RENEW_ADDRESS?: string;
  FACTORY_ADDRESS?: string;
  TOKEN_ADDRESS?: string;
  START_BLOCK?: string;
  /** Funds the wallet-free tour on /try (testnet only). Also the merchant of the tour plan. */
  TOUR_BANK_PRIVATE_KEY?: string;
  /** The tour's 1-minute plan, created by the bank. */
  TOUR_PLAN_ID?: string;
  /** Hot wallets (testnet only). Relayer pays gas for gasless actions; billing runs charges. */
  RELAYER_PRIVATE_KEY: string;
  BILLING_PRIVATE_KEY: string;
  /** Signs merchant dashboard sessions. */
  SESSION_SECRET?: string;
  /** Workers AI binding (free tier): rewrites notice wording in other languages. */
  AI?: Ai;
  /** Optional: Claude writes notice wording instead (never amounts or timing). */
  ANTHROPIC_API_KEY?: string;
  CLAUDE_MODEL?: string;
  /** Optional: Telegram reminders. */
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_BOT_NAME?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  /** Public web app URL, used in notice links. */
  APP_URL?: string;
  /** "1" enables POST /dev/tick (local testing only; never set in production). */
  ENABLE_DEV_TICK?: string;
  /** Comma-separated origins allowed by CORS ("*" for any). */
  ALLOWED_ORIGINS?: string;
}

export interface Ctx {
  env: Env;
  chain: Chain;
  dep: RenewDeployment;
  client: PublicClient;
}

const contexts = new WeakMap<Env, Ctx>();

export function chainFor(chainId: number, rpcUrl?: string): Chain {
  const base = chainId === 44005 ? aevumTestnet : chainId === 440050 ? aevumFork : chainId === 31337 ? localAnvil : null;
  if (!base) throw new Error(`unsupported CHAIN_ID ${chainId}`);
  return rpcUrl ? { ...base, rpcUrls: { default: { http: [rpcUrl] } } } : base;
}

export function deploymentFor(env: Env): RenewDeployment {
  const chainId = Number(env.CHAIN_ID);
  const known = deployments[chainId];
  const pick = (v: string | undefined, d: string | undefined, name: string): Address => {
    const a = v ?? d;
    if (!a) throw new Error(`${name} missing for chain ${chainId}`);
    return getAddress(a);
  };
  return {
    chainId,
    startBlock: Number(env.START_BLOCK ?? known?.startBlock ?? 0),
    token: pick(env.TOKEN_ADDRESS, known?.token, "TOKEN_ADDRESS"),
    renew: pick(env.RENEW_ADDRESS, known?.renew, "RENEW_ADDRESS"),
    agentAccountFactory: pick(env.FACTORY_ADDRESS, known?.agentAccountFactory, "FACTORY_ADDRESS"),
    merchant: known?.merchant ?? ("0x0000000000000000000000000000000000000000" as Address),
    livePlan: known?.livePlan ?? 1,
    monthlyPlan: known?.monthlyPlan ?? 2,
    agentPlan: known?.agentPlan ?? 3,
  };
}

export function ctxOf(env: Env): Ctx {
  let c = contexts.get(env);
  if (!c) {
    const chain = chainFor(Number(env.CHAIN_ID), env.RPC_URL);
    const client = createPublicClient({ chain, transport: http(undefined, { retryCount: 3, timeout: 20_000 }) });
    c = { env, chain, dep: deploymentFor(env), client: client as PublicClient };
    contexts.set(env, c);
  }
  return c;
}

export type Role = "relayer" | "billing" | "bank";

export function walletFor(ctx: Ctx, which: Role) {
  const pk = (which === "relayer" ? ctx.env.RELAYER_PRIVATE_KEY : which === "billing" ? ctx.env.BILLING_PRIVATE_KEY : ctx.env.TOUR_BANK_PRIVATE_KEY) as Hex;
  if (!pk) throw new Error(`${which} key not configured`);
  const account = privateKeyToAccount(pk.startsWith("0x") ? pk : (`0x${pk}` as Hex));
  return createWalletClient({ account, chain: ctx.chain, transport: http(undefined, { retryCount: 2, timeout: 30_000 }) });
}

export const now = () => Math.floor(Date.now() / 1000);

const chainClock = new WeakMap<Ctx, { at: number; ts: number }>();

/**
 * The chain's clock (latest block timestamp), cached for 3 s. Billing decisions use this, not the
 * server clock, so they always agree with what the contract will see (and a local fork can time-travel).
 */
export async function chainNow(ctx: Ctx): Promise<number> {
  const c = chainClock.get(ctx);
  const wall = Date.now();
  if (c && wall - c.at < 3000) return c.ts + Math.floor((wall - c.at) / 1000);
  try {
    const b = await ctx.client.getBlock({ blockTag: "latest" });
    const ts = Number(b.timestamp);
    chainClock.set(ctx, { at: wall, ts });
    return ts;
  } catch {
    return now();
  }
}
export const lower = (a: string) => a.toLowerCase();
