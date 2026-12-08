import type { Address, Hex } from "viem";
import { tusd8Domain } from "./contracts";

/** EIP-3009 transferWithAuthorization: a gasless token transfer the sender signs and anyone submits. */
export const transferWithAuthorizationTypes = {
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export interface TransferAuthorization {
  from: Address;
  to: Address;
  value: bigint;
  validAfter: bigint;
  validBefore: bigint;
  /** Any unused random 32 bytes. */
  nonce: Hex;
}

export function transferAuthorizationTypedData(chainId: number, token: Address, message: TransferAuthorization) {
  return {
    domain: tusd8Domain(chainId, token),
    types: transferWithAuthorizationTypes,
    primaryType: "TransferWithAuthorization" as const,
    message,
  };
}

/** A signature window that is valid at once (validAfter = 0, so clock drift can't reject it) and lasts `seconds`. */
export function authorizationWindow(seconds = 600, nowMs = Date.now()) {
  const now = BigInt(Math.floor(nowMs / 1000));
  return { validAfter: 0n, validBefore: now + BigInt(seconds) };
}
