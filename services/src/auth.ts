import { getAddress, isAddress, type Address, type Hex } from "viem";
import { lower, now, type Ctx } from "./env";
import { hmacHex } from "./webhooks";

/**
 * Wallet sign-in without a password: the app asks the wallet to sign a short, readable message.
 * Works for normal wallets and for smart accounts (ERC-1271) through viem's verifyMessage.
 */

export const SIGN_IN_TTL = 10 * 60;

export function signInMessage(purpose: string, address: string, chainId: number, issued: number, extra: Record<string, string> = {}) {
  const lines = [
    "Renew wants you to sign in.",
    "",
    `Purpose: ${purpose}`,
    `Address: ${getAddress(address)}`,
    ...Object.entries(extra).map(([k, v]) => `${k}: ${v}`),
    `Chain: ${chainId}`,
    `Issued: ${issued}`,
  ];
  return lines.join("\n");
}

export function parseSignIn(message: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of message.split("\n")) {
    const i = line.indexOf(": ");
    if (i > 0) out[line.slice(0, i)] = line.slice(i + 2);
  }
  return out;
}

/** Verify a signed sign-in message for `purpose`. Returns the address and any extra fields. */
export async function verifySignIn(ctx: Ctx, purpose: string, address: string, message: string, signature: string) {
  if (!isAddress(address)) throw new AuthError("not an address");
  const f = parseSignIn(message);
  if (!message.startsWith("Renew wants you to sign in.")) throw new AuthError("unexpected message");
  if (f.Purpose !== purpose) throw new AuthError("wrong purpose");
  if (!f.Address || lower(f.Address) !== lower(address)) throw new AuthError("address mismatch");
  if (Number(f.Chain) !== ctx.dep.chainId) throw new AuthError("wrong chain");
  const issued = Number(f.Issued);
  if (!issued || Math.abs(now() - issued) > SIGN_IN_TTL) throw new AuthError("sign-in expired, sign again");
  const ok = await ctx.client.verifyMessage({ address: address as Address, message, signature: signature as Hex });
  if (!ok) throw new AuthError("signature does not match");
  return { address: lower(address), fields: f };
}

export class AuthError extends Error {}

function sessionSecret(ctx: Ctx) {
  return ctx.env.SESSION_SECRET ?? `renew-session:${ctx.env.RELAYER_PRIVATE_KEY}`;
}

const b64url = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = (s: string) => atob(s.replace(/-/g, "+").replace(/_/g, "/"));

/** Merchant dashboard session token: "<payload>.<hmac>", valid for 12 hours. */
export async function issueSession(ctx: Ctx, address: string) {
  const payload = b64url(JSON.stringify({ a: lower(address), exp: now() + 12 * 3600 }));
  return `rs_${payload}.${await hmacHex(sessionSecret(ctx), payload)}`;
}

export async function readSession(ctx: Ctx, token: string): Promise<string | null> {
  if (!token.startsWith("rs_")) return null;
  const [payload, sig] = token.slice(3).split(".");
  if (!payload || !sig || (await hmacHex(sessionSecret(ctx), payload)) !== sig) return null;
  try {
    const { a, exp } = JSON.parse(unb64url(payload));
    return exp > now() ? a : null;
  } catch {
    return null;
  }
}

export async function sha256Hex(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Resolve "Authorization: Bearer <session or API key>" to a merchant address. */
export async function merchantFromAuth(ctx: Ctx, header: string | undefined): Promise<string | null> {
  const token = header?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!token) return null;
  if (token.startsWith("rs_")) return readSession(ctx, token);
  if (token.startsWith("rk_")) {
    const row = await ctx.env.DB.prepare("SELECT address FROM merchants WHERE api_key_hash = ?")
      .bind(await sha256Hex(token))
      .first<{ address: string }>();
    return row?.address ?? null;
  }
  return null;
}
