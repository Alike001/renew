import { BaseError, UserRejectedRequestError } from "viem";
import { ApiError } from "./api";

/** Turns wallet / API / RPC errors into one sentence a person can act on. */
export function explain(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (!(error instanceof Error)) return "Something went wrong. Try again.";
  const full = fullMessage(error);
  const dup = /same RPC endpoint as existing network for chain \w+ \('([^']*)'\)/.exec(full);
  if (dup) return `Your wallet already has a network ("${dup[1]}") using the same RPC address. Edit or remove it in your wallet, then try again.`;
  if (error instanceof BaseError && error.walk((e) => e instanceof UserRejectedRequestError)) return "You cancelled in your wallet. Nothing happened.";
  if (/user rejected|denied/i.test(full)) return "You cancelled in your wallet. Nothing happened.";
  if (/already pending|request of type .* already/i.test(full)) return "Your wallet already has a request waiting. Open it, finish or cancel that one, then try again.";
  if (/took too long|timed? ?out|failed to fetch|network ?error|load failed/i.test(full)) {
    return "Your connection is slow, so Aevum didn't answer in time. Wait a few seconds: if the page hasn't changed, try again.";
  }
  const msg = error instanceof BaseError ? error.shortMessage : error.message;
  // Wallets sometimes fail with no reason at all ("Error", "Internal JSON-RPC error"): say what to do.
  if (!msg || /^(error|unknown error|internal json-rpc error\.?|an internal error was received\.?)$/i.test(msg.trim())) {
    return "Your wallet didn't finish the request. Close its window, open it again, and retry. Nothing was signed.";
  }
  return msg;
}

function fullMessage(error: unknown, depth = 0): string {
  if (!error || typeof error !== "object" || depth > 5) return "";
  const e = error as { message?: unknown; details?: unknown; cause?: unknown; data?: { cause?: unknown; message?: unknown } };
  return [e.message, e.details, e.data?.message, fullMessage(e.cause, depth + 1), fullMessage(e.data?.cause, depth + 1)]
    .filter((m) => typeof m === "string" && m)
    .join(" | ");
}
