import { BaseError, UserRejectedRequestError } from "viem";
import { ApiError } from "./api";

/** Turns wallet / API / RPC errors into one sentence a person can act on. */
export function explain(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (!(error instanceof Error)) return "Something went wrong. Try again.";
  const full = fullMessage(error);
  const dup = /same RPC endpoint as existing network for chain \w+ \('([^']*)'\)/.exec(full);
  if (dup) return `Your wallet already has a network ("${dup[1]}") using the same RPC address. Edit or remove it in your wallet, then try again.`;
  if (error instanceof BaseError) {
    if (error.walk((e) => e instanceof UserRejectedRequestError)) return "You cancelled in your wallet. Nothing happened.";
    return error.shortMessage;
  }
  if (/user rejected|denied/i.test(full)) return "You cancelled in your wallet. Nothing happened.";
  return error.message;
}

function fullMessage(error: unknown, depth = 0): string {
  if (!error || typeof error !== "object" || depth > 5) return "";
  const e = error as { message?: unknown; details?: unknown; cause?: unknown; data?: { cause?: unknown; message?: unknown } };
  return [e.message, e.details, e.data?.message, fullMessage(e.cause, depth + 1), fullMessage(e.data?.cause, depth + 1)]
    .filter((m) => typeof m === "string" && m)
    .join(" | ");
}
