import { runBilling } from "./billing";
import { ctxOf, type Env } from "./env";
import { syncChain } from "./indexer";
import { react } from "./reactions";
import { deliverDue } from "./webhooks";

/**
 * One tick of the backend: index new chain events, run the billing assistant, turn events into
 * notices and webhooks, and deliver due webhooks. Each step is isolated so one failure doesn't
 * stop the others; everything is idempotent, so the next tick picks up where this one stopped.
 */
export async function tick(env: Env) {
  const ctx = ctxOf(env);
  const out: Record<string, unknown> = {};
  const step = async (name: string, fn: () => Promise<unknown>) => {
    try {
      out[name] = await fn();
    } catch (e) {
      console.error(`${name} failed`, e);
      out[name] = { error: e instanceof Error ? e.message : String(e) };
    }
  };
  await step("index", () => syncChain(ctx));
  await step("billing", () => runBilling(ctx));
  await step("react", () => react(ctx));
  await step("webhooks", () => deliverDue(ctx));
  return out;
}
