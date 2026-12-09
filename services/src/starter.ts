import { getAddress, isAddress, parseAbi, type Address } from "viem";
import { lower, now, walletFor, type Ctx } from "./env";
import { relay, RelayError } from "./relayer";

/**
 * Starter balance. The QDay web faucet only pays wallets that hold funds on Ethereum mainnet, so a
 * fresh wallet can't get tUSD8 to try a checkout. Renew's tour bank sends such a wallet enough for a
 * first payment and one renewal, once. Limits: once per address, 2 per IP a day, 25 a day in all,
 * and the bank always keeps enough for the live tour.
 */
export const STARTER_AMOUNT = 200_000n; // 0.20 tUSD8: Quill Pro's first period and one renewal
const PER_IP_PER_DAY = 2;
const PER_DAY = 25;
const BANK_RESERVE = 300_000n; // three tours

const tokenAbi = parseAbi(["function balanceOf(address) view returns (uint256)", "function transfer(address to, uint256 value) returns (bool)"]);

type Verdict = { eligible: true; amount: string } | { eligible: false; amount: string; reason: string; message: string };

async function balance(ctx: Ctx, who: Address) {
  return ctx.client.readContract({ address: ctx.dep.token, abi: tokenAbi, functionName: "balanceOf", args: [who] });
}

export async function starterCheck(ctx: Ctx, address: string, ip?: string): Promise<Verdict> {
  const amount = STARTER_AMOUNT.toString();
  if (!ctx.env.TOUR_BANK_PRIVATE_KEY) return { eligible: false, amount, reason: "Off", message: "Starter balances are off on this server." };
  if (!isAddress(address)) return { eligible: false, amount, reason: "BadAddress", message: "That isn't a wallet address." };
  const who = getAddress(address);
  const db = ctx.env.DB;
  const had = await db.prepare("SELECT tx_hash FROM starters WHERE address = ?").bind(lower(who)).first();
  if (had) return { eligible: false, amount, reason: "AlreadyGiven", message: "This wallet already got its starter balance." };
  if ((await balance(ctx, who)) >= STARTER_AMOUNT) return { eligible: false, amount, reason: "HasFunds", message: "This wallet already has enough tUSD8 to subscribe." };
  const day = now() - 86_400;
  if (ip) {
    const r = await db.prepare("SELECT COUNT(*) AS n FROM starters WHERE ip = ? AND at > ?").bind(ip, day).first<{ n: number }>();
    if ((r?.n ?? 0) >= PER_IP_PER_DAY) return { eligible: false, amount, reason: "IpLimit", message: "Two starter balances a day per connection. Try the live tour, or the QDay faucet." };
  }
  const all = await db.prepare("SELECT COUNT(*) AS n FROM starters WHERE at > ?").bind(day).first<{ n: number }>();
  if ((all?.n ?? 0) >= PER_DAY) return { eligible: false, amount, reason: "DailyLimit", message: "Today's starter balances are all given out. Try the live tour, or the QDay faucet." };
  const bank = walletFor(ctx, "bank").account.address;
  if ((await balance(ctx, bank)) < STARTER_AMOUNT + BANK_RESERVE) return { eligible: false, amount, reason: "Empty", message: "The starter fund is empty right now. Try the live tour, or the QDay faucet." };
  return { eligible: true, amount };
}

export async function giveStarter(ctx: Ctx, address: string, ip: string) {
  const v = await starterCheck(ctx, address, ip);
  if (!v.eligible) throw new RelayError(v.reason === "BadAddress" ? 400 : 409, v.reason, v.message);
  const who = getAddress(address);
  // Claim first, so two requests can't both pass the check.
  const claimed = await ctx.env.DB.prepare("INSERT OR IGNORE INTO starters (address, ip, amount, at) VALUES (?, ?, ?, ?)").bind(lower(who), ip, v.amount, now()).run();
  if (!claimed.meta.changes) throw new RelayError(409, "AlreadyGiven", "This wallet already got its starter balance.");
  try {
    const r = await relay(ctx, "starter", { address: ctx.dep.token, abi: tokenAbi, functionName: "transfer", args: [who, STARTER_AMOUNT] }, undefined, { role: "bank" });
    await ctx.env.DB.prepare("UPDATE starters SET tx_hash = ? WHERE address = ?").bind(r.transactionHash, lower(who)).run();
    return { txHash: r.transactionHash, amount: v.amount };
  } catch (e) {
    await ctx.env.DB.prepare("DELETE FROM starters WHERE address = ?").bind(lower(who)).run();
    throw e;
  }
}
