import { encodeAbiParameters, type Address, type Hex } from "viem";

/**
 * Typed-data builders for Renew, the tUSD8 permit and AgentAccount.
 * Shared by the web app (wallet signatures), the services (verification) and the agent.
 */

export const RENEW_DOMAIN_NAME = "Renew";
export const RENEW_DOMAIN_VERSION = "1";

export function renewDomain(chainId: number, renew: Address) {
  return { name: RENEW_DOMAIN_NAME, version: RENEW_DOMAIN_VERSION, chainId, verifyingContract: renew } as const;
}

export function agentAccountDomain(chainId: number, account: Address) {
  return { name: "AgentAccount", version: "1", chainId, verifyingContract: account } as const;
}

export interface Mandate {
  subscriber: Address;
  planId: bigint;
  price: bigint;
  period: bigint;
  grace: bigint;
  maxPeriods: bigint;
  nonce: bigint;
  deadline: bigint;
}

export const mandateTypes = {
  Subscribe: [
    { name: "subscriber", type: "address" },
    { name: "planId", type: "uint256" },
    { name: "price", type: "uint256" },
    { name: "period", type: "uint256" },
    { name: "grace", type: "uint256" },
    { name: "maxPeriods", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

export const cancelTypes = {
  Cancel: [
    { name: "subId", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

export const permitTypes = {
  Permit: [
    { name: "owner", type: "address" },
    { name: "spender", type: "address" },
    { name: "value", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

export const executeTypes = {
  Execute: [
    { name: "target", type: "address" },
    { name: "value", type: "uint256" },
    { name: "data", type: "bytes" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

/** Typed data for the subscriber's one-time "Subscribe" signature. */
export function mandateTypedData(chainId: number, renew: Address, m: Mandate) {
  return { domain: renewDomain(chainId, renew), types: mandateTypes, primaryType: "Subscribe", message: m } as const;
}

export function cancelTypedData(chainId: number, renew: Address, subId: bigint, deadline: bigint) {
  return {
    domain: renewDomain(chainId, renew),
    types: cancelTypes,
    primaryType: "Cancel",
    message: { subId, deadline },
  } as const;
}

/** tUSD8 (FiatToken v2.2) permit: lets Renew pull up to `value`. */
export function permitTypedData(
  chainId: number,
  token: Address,
  owner: Address,
  spender: Address,
  value: bigint,
  nonce: bigint,
  deadline: bigint,
) {
  return {
    domain: { name: "tUSD8", version: "2", chainId, verifyingContract: token },
    types: permitTypes,
    primaryType: "Permit",
    message: { owner, spender, value, nonce, deadline },
  } as const;
}

export function executeTypedData(
  chainId: number,
  account: Address,
  call: { target: Address; value: bigint; data: Hex; nonce: bigint; deadline: bigint },
) {
  return {
    domain: agentAccountDomain(chainId, account),
    types: executeTypes,
    primaryType: "Execute",
    message: call,
  } as const;
}

/** Random 256-bit nonce for a mandate (Renew uses unordered nonces). */
export function randomNonce(): bigint {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return BigInt("0x" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""));
}

// ---------------------------------------------------------------------------------------------
// AgentAccount structured signatures: abi.encode(kind, payload, ecdsaSig)
// ---------------------------------------------------------------------------------------------

export const AGENT_KIND = { subscribe: 1, permit: 2, cancel: 3 } as const;

const mandateTuple = {
  type: "tuple",
  components: mandateTypes.Subscribe.map((f) => ({ name: f.name, type: f.type })),
} as const;

export function agentSubscribeSig(m: Mandate, ecdsaSig: Hex): Hex {
  const payload = encodeAbiParameters([mandateTuple], [m]);
  return encodeAbiParameters([{ type: "uint8" }, { type: "bytes" }, { type: "bytes" }], [AGENT_KIND.subscribe, payload, ecdsaSig]);
}

export function agentPermitSig(spender: Address, value: bigint, nonce: bigint, deadline: bigint, ecdsaSig: Hex): Hex {
  const payload = encodeAbiParameters(
    [{ type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }],
    [spender, value, nonce, deadline],
  );
  return encodeAbiParameters([{ type: "uint8" }, { type: "bytes" }, { type: "bytes" }], [AGENT_KIND.permit, payload, ecdsaSig]);
}

export function agentCancelSig(subId: bigint, deadline: bigint, ecdsaSig: Hex): Hex {
  const payload = encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [subId, deadline]);
  return encodeAbiParameters([{ type: "uint8" }, { type: "bytes" }, { type: "bytes" }], [AGENT_KIND.cancel, payload, ecdsaSig]);
}

// ---------------------------------------------------------------------------------------------
// Contract enums, mirrored
// ---------------------------------------------------------------------------------------------

export const STATUS = ["None", "Active", "PastDue", "Lapsed", "Cancelled", "Ended"] as const;
export type SubStatus = (typeof STATUS)[number];

export const CHARGE_RESULT = [
  "Charged",
  "NotDue",
  "InsufficientBalance",
  "InsufficientAllowance",
  "TransferFailed",
] as const;
export type ChargeResultName = (typeof CHARGE_RESULT)[number];

/** Plan metadata stored on chain as JSON. */
export interface PlanMetadata {
  name?: string;
  business?: string;
  every?: string;
  description?: string;
  url?: string;
}

export function parsePlanMetadata(raw: string): PlanMetadata {
  try {
    const v = JSON.parse(raw);
    return typeof v === "object" && v ? v : { name: raw };
  } catch {
    return { name: raw };
  }
}

/** 6-decimal token amount to a display string, e.g. 1500000n -> "1.50". */
export function formatUsd8(amount: bigint | string | number, minDecimals = 2): string {
  const a = BigInt(amount);
  const neg = a < 0n;
  const abs = neg ? -a : a;
  const whole = abs / 1_000_000n;
  let frac = (abs % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  if (frac.length < minDecimals) frac = frac.padEnd(minDecimals, "0");
  return `${neg ? "-" : ""}${whole.toLocaleString("en-US")}${frac ? "." + frac : ""}`;
}

/** Human period: 180 -> "3 minutes", 2592000 -> "30 days". */
export function formatPeriod(seconds: number | bigint): string {
  const s = Number(seconds);
  const units: [number, string][] = [
    [86400 * 365, "year"],
    [86400 * 30, "month"],
    [86400 * 7, "week"],
    [86400, "day"],
    [3600, "hour"],
    [60, "minute"],
  ];
  if (s === 86400 * 30) return "month";
  for (const [u, name] of units) {
    if (s % u === 0 && s >= u) {
      const n = s / u;
      return n === 1 ? name : `${n} ${name}s`;
    }
  }
  return `${s} seconds`;
}
