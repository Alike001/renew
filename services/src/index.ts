import { app } from "./api";
import { type Env } from "./env";
import { tick } from "./tick";

export default {
  fetch: app.fetch,
  // Cron fires every minute; a second pass 30 s later keeps 3-minute demo plans snappy.
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      (async () => {
        console.log(JSON.stringify(await tick(env), (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
        await new Promise((r) => setTimeout(r, 30_000));
        console.log(JSON.stringify(await tick(env), (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
      })(),
    );
  },
} satisfies ExportedHandler<Env>;
