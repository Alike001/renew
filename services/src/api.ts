import { agentAccountAbi, erc20Abi, formatPeriod, parsePlanMetadata } from "@aevum-kit/aevum";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { formatEther, isAddress, type Address } from "viem";
import { z } from "zod";
import { AuthError, issueSession, merchantFromAuth, sha256Hex, signInMessage, verifySignIn } from "./auth";
import { chainNow, ctxOf, lower, now, walletFor, type Ctx, type Env } from "./env";
import { ingestLogs, lastIndexedBlock } from "./indexer";
import {
  monthlyEquivalent,
  nextChargeAt,
  remainingCommitment,
  statusOf,
  timeline,
  type ChargeEv,
  type SubRow,
} from "./logic";
import {
  CancelBody,
  CreateAccountBody,
  ExecuteBody,
  PermitBody,
  rateLimit,
  relayCharge,
  relayFundAgent,
  TransferAuthBody,
  relayCancel,
  relayCreateAccount,
  relayExecute,
  relayPermit,
  relaySubscribe,
  RelayError,
  SubscribeBody,
  waitReceipt,
} from "./relayer";
import { tick } from "./tick";
import { startTour, tourAttack, tourCancel, tourState, tourTopUp, tourWork } from "./tour";
import { giveStarter, starterCheck } from "./starter";
import { deliverDue, enqueueWebhook, randomSecret, storeInInbox } from "./webhooks";
import { isLang, LANG_NAMES, LANGS } from "./wording";

type App = { Bindings: Env; Variables: { ctx: Ctx; merchant: string } };

export const app = new Hono<App>();

app.use("*", async (c, next) => {
  c.set("ctx", ctxOf(c.env));
  await next();
});

app.use(
  "*",
  cors({
    origin: (origin, c) => {
      const allowed = (c.env.ALLOWED_ORIGINS ?? "*").split(",").map((s: string) => s.trim());
      return allowed.includes("*") || allowed.includes(origin) ? origin : null;
    },
    allowHeaders: ["content-type", "authorization"],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    maxAge: 86400,
  }),
);

app.onError((err, c) => {
  if (err instanceof RelayError) return c.json({ error: err.code, message: err.message }, err.status as 400);
  if (err instanceof AuthError) return c.json({ error: "Unauthorized", message: err.message }, 401);
  if (err instanceof z.ZodError) return c.json({ error: "BadRequest", message: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") }, 400);
  console.error(err);
  return c.json({ error: "Internal", message: "Something went wrong." }, 500);
});

/** The visitor's IP. Requests arrive through the web app's /api rewrite, so the first X-Forwarded-For hop is the visitor. */
const ip = (c: Context<App>) =>
  c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || c.req.header("x-real-ip") || c.req.header("cf-connecting-ip") || "local";
const addrParam = (v: string | undefined) => (v && isAddress(v) ? lower(v) : null);

// ------------------------------------------------------------------------------------------------
// Health and config
// ------------------------------------------------------------------------------------------------

app.get("/health", async (c) => {
  const ctx = c.get("ctx");
  const [head, cursor] = await Promise.all([ctx.client.getBlockNumber(), lastIndexedBlock(ctx)]);
  const relayer = walletFor(ctx, "relayer").account.address;
  const billing = walletFor(ctx, "billing").account.address;
  const [rb, bb] = await Promise.all([ctx.client.getBalance({ address: relayer }), ctx.client.getBalance({ address: billing })]);
  return c.json({
    ok: true,
    chainId: ctx.dep.chainId,
    head: Number(head),
    indexedTo: cursor,
    lagBlocks: Number(head) - cursor,
    relayer: { address: relayer, gas: formatEther(rb) },
    billing: { address: billing, gas: formatEther(bb) },
    tour: !!ctx.env.TOUR_BANK_PRIVATE_KEY,
    claude: !!ctx.env.ANTHROPIC_API_KEY,
    ai: ctx.env.ANTHROPIC_API_KEY ? "claude" : ctx.env.AI ? "workers-ai" : "templates",
    telegram: !!ctx.env.TELEGRAM_BOT_TOKEN && !!ctx.env.TELEGRAM_WEBHOOK_SECRET,
  });
});

/** Local testing only: run one backend tick now instead of waiting for the cron. */
app.post("/dev/tick", async (c) => {
  if (c.env.ENABLE_DEV_TICK !== "1" || c.get("ctx").dep.chainId === 44005) return c.json({ error: "NotFound" }, 404);
  return c.json(JSON.parse(JSON.stringify(await tick(c.env), (_k, v) => (typeof v === "bigint" ? v.toString() : v))));
});

app.get("/v1/config", (c) => {
  const ctx = c.get("ctx");
  return c.json({
    chainId: ctx.dep.chainId,
    renew: ctx.dep.renew,
    token: ctx.dep.token,
    agentAccountFactory: ctx.dep.agentAccountFactory,
    startBlock: ctx.dep.startBlock,
    demo: { merchant: ctx.dep.merchant, livePlan: ctx.dep.livePlan, monthlyPlan: ctx.dep.monthlyPlan, agentPlan: ctx.dep.agentPlan },
    explorer: ctx.chain.blockExplorers?.default.url ?? null,
    languages: LANGS.map((l) => ({ code: l, name: LANG_NAMES[l] })),
    telegramBot: ctx.env.TELEGRAM_BOT_NAME ?? null,
  });
});

// ------------------------------------------------------------------------------------------------
// Plans and subscriptions (public: everything here is public on chain anyway)
// ------------------------------------------------------------------------------------------------

interface PlanRow {
  id: number;
  merchant: string;
  payout: string;
  price: string;
  period: number;
  grace: number;
  metadata: string;
  active: number;
  created_at: number;
  tx_hash: string;
}

function planView(p: PlanRow, extra: Record<string, unknown> = {}) {
  return {
    id: p.id,
    merchant: p.merchant,
    payout: p.payout,
    price: p.price,
    period: p.period,
    periodText: formatPeriod(p.period),
    grace: p.grace,
    graceText: formatPeriod(p.grace),
    active: !!p.active,
    metadata: parsePlanMetadata(p.metadata),
    createdAt: p.created_at,
    txHash: p.tx_hash,
    ...extra,
  };
}

function subView(s: SubRow, plan: PlanRow | null | undefined, t: number) {
  const status = statusOf(s, t);
  return {
    id: s.id,
    planId: s.plan_id,
    plan: plan ? { name: parsePlanMetadata(plan.metadata).name ?? `Plan #${plan.id}`, business: parsePlanMetadata(plan.metadata).business ?? null } : null,
    merchant: s.merchant,
    subscriber: s.subscriber,
    price: s.price,
    period: s.period,
    periodText: formatPeriod(s.period),
    grace: s.grace,
    maxPeriods: s.max_periods,
    startAt: s.start_at,
    paidThrough: s.paid_through,
    /** Periods actually paid (a skipped period moves paidThrough on but isn't a payment). */
    paidCount: (s as SubRow & { paid_count?: number }).paid_count ?? null,
    status,
    endedByMerchant: !!s.ended_by_merchant,
    cancelledAt: s.cancelled_at ?? null,
    nextChargeAt: nextChargeAt(s, t) || null,
    remainingCommitment: remainingCommitment(s, t).toString(),
    txHash: s.tx_hash,
  };
}

app.get("/v1/plans", async (c) => {
  const db = c.env.DB;
  const merchant = addrParam(c.req.query("merchant"));
  const q = merchant
    ? db.prepare("SELECT * FROM plans WHERE merchant = ? ORDER BY id DESC").bind(merchant)
    : db.prepare("SELECT * FROM plans ORDER BY id DESC LIMIT 200");
  const { results } = await q.all<PlanRow>();
  const counts = await db
    .prepare("SELECT plan_id, COUNT(*) AS n FROM subscriptions WHERE cancelled = 0 GROUP BY plan_id")
    .all<{ plan_id: number; n: number }>();
  const byPlan = new Map(counts.results.map((r) => [r.plan_id, r.n]));
  return c.json({ plans: results.map((p) => planView(p, { openSubscriptions: byPlan.get(p.id) ?? 0 })) });
});

app.get("/v1/plans/:id", async (c) => {
  const p = await c.env.DB.prepare("SELECT * FROM plans WHERE id = ?").bind(Number(c.req.param("id"))).first<PlanRow>();
  if (!p) return c.json({ error: "NotFound", message: "No such plan (yet)." }, 404);
  return c.json({ plan: planView(p) });
});

async function plansById(c: Context<App>, ids: number[]) {
  if (!ids.length) return new Map<number, PlanRow>();
  const uniq = [...new Set(ids)];
  const { results } = await c.env.DB.prepare(`SELECT * FROM plans WHERE id IN (${uniq.map(() => "?").join(",")})`)
    .bind(...uniq)
    .all<PlanRow>();
  return new Map(results.map((p) => [p.id, p]));
}

app.get("/v1/subscriptions", async (c) => {
  const subscriber = addrParam(c.req.query("subscriber"));
  const merchant = addrParam(c.req.query("merchant"));
  const plan = c.req.query("plan");
  const where: string[] = [];
  const args: unknown[] = [];
  if (subscriber) where.push("subscriber = ?"), args.push(subscriber);
  if (merchant) where.push("merchant = ?"), args.push(merchant);
  if (plan) where.push("plan_id = ?"), args.push(Number(plan));
  if (!where.length) return c.json({ error: "BadRequest", message: "Pass subscriber, merchant or plan." }, 400);
  const { results } = await c.env.DB.prepare(`SELECT *, (SELECT COUNT(*) FROM events e WHERE e.sub_id = subscriptions.id AND e.name = 'Charged') AS paid_count FROM subscriptions WHERE ${where.join(" AND ")} ORDER BY id DESC LIMIT 500`)
    .bind(...args)
    .all<SubRow>();
  const plans = await plansById(c, results.map((s) => s.plan_id));
  const t = await chainNow(c.get("ctx"));
  return c.json({ subscriptions: results.map((s) => subView(s, plans.get(s.plan_id), t)) });
});

app.get("/v1/subscriptions/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const s = await c.env.DB.prepare("SELECT *, (SELECT COUNT(*) FROM events e WHERE e.sub_id = subscriptions.id AND e.name = 'Charged') AS paid_count FROM subscriptions WHERE id = ?").bind(id).first<SubRow>();
  if (!s) return c.json({ error: "NotFound", message: "No such subscription (yet)." }, 404);
  const plan = await c.env.DB.prepare("SELECT * FROM plans WHERE id = ?").bind(s.plan_id).first<PlanRow>();
  const { results: events } = await c.env.DB.prepare(
    "SELECT name, period_index, tx_hash, ts, amount, fee, reason, block FROM events WHERE sub_id = ? ORDER BY block, log_index",
  )
    .bind(id)
    .all<ChargeEv & { block: number; fee: string | null }>();
  const t = await chainNow(c.get("ctx"));
  const charges = events.filter((e) => e.name === "Charged" || e.name === "ChargeFailed");
  return c.json({
    subscription: subView(s, plan, t),
    timeline: timeline(s, charges, t, 3),
    events,
    serverTime: t,
  });
});

/** For merchants' apps: is this wallet's subscription to this plan paid for right now? */
app.get("/v1/access", async (c) => {
  const subscriber = addrParam(c.req.query("subscriber"));
  const plan = Number(c.req.query("plan"));
  if (!subscriber || !plan) return c.json({ error: "BadRequest", message: "Pass subscriber and plan." }, 400);
  const { results } = await c.env.DB.prepare("SELECT * FROM subscriptions WHERE subscriber = ? AND plan_id = ? ORDER BY id DESC")
    .bind(subscriber, plan)
    .all<SubRow>();
  const t = await chainNow(c.get("ctx"));
  // PastDue keeps access during the grace window: the subscriber is being retried, not cut off.
  const live = results.find((s) => ["Active", "PastDue"].includes(statusOf(s, t)));
  const s = live ?? results[0];
  return c.json({
    access: !!live,
    status: s ? statusOf(s, t) : "None",
    subscriptionId: s?.id ?? null,
    paidUntil: live ? live.start_at + live.paid_through * live.period : null,
  });
});

app.get("/v1/activity", async (c) => {
  const merchant = addrParam(c.req.query("merchant"));
  const subscriber = addrParam(c.req.query("subscriber"));
  const limit = Math.min(200, Number(c.req.query("limit") ?? 50));
  const where = merchant ? "WHERE merchant = ?" : subscriber ? "WHERE subscriber = ?" : "";
  const stmt = c.env.DB.prepare(
    `SELECT block, log_index, tx_hash, ts, name, sub_id, plan_id, period_index, subscriber, merchant, amount, fee, reason
     FROM events ${where} ORDER BY block DESC, log_index DESC LIMIT ?`,
  );
  const { results } = await (where ? stmt.bind(merchant ?? subscriber, limit) : stmt.bind(limit)).all<Record<string, unknown>>();
  return c.json({ events: results });
});

/** Live strip on the landing page. */
app.get("/v1/stats", async (c) => {
  const db = c.env.DB;
  const [subs, renewals, failed, recovered, volume] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS n FROM subscriptions").first<{ n: number }>(),
    db.prepare("SELECT COUNT(*) AS n FROM events WHERE name = 'Charged' AND period_index > 0").first<{ n: number }>(),
    db.prepare("SELECT COUNT(*) AS n FROM events WHERE name = 'ChargeFailed'").first<{ n: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM events c WHERE c.name = 'Charged' AND EXISTS
         (SELECT 1 FROM events f WHERE f.name = 'ChargeFailed' AND f.sub_id = c.sub_id AND f.period_index = c.period_index)`,
      )
      .first<{ n: number }>(),
    db.prepare("SELECT amount FROM events WHERE name = 'Charged'").all<{ amount: string }>(),
  ]);
  return c.json({
    subscriptions: subs?.n ?? 0,
    renewals: renewals?.n ?? 0,
    failedAttempts: failed?.n ?? 0,
    recovered: recovered?.n ?? 0,
    volume: volume.results.reduce((a, r) => a + BigInt(r.amount), 0n).toString(),
  });
});

app.get("/v1/merchants/:address/stats", async (c) => {
  const merchant = addrParam(c.req.param("address"));
  if (!merchant) return c.json({ error: "BadRequest", message: "Not an address." }, 400);
  const db = c.env.DB;
  const t = await chainNow(c.get("ctx"));
  const { results: subs } = await db.prepare("SELECT * FROM subscriptions WHERE merchant = ?").bind(merchant).all<SubRow>();
  const { results: charged } = await db
    .prepare("SELECT sub_id, period_index, amount, fee, ts FROM events WHERE merchant = ? AND name = 'Charged'")
    .bind(merchant)
    .all<{ sub_id: number; period_index: number; amount: string; fee: string; ts: number }>();
  const { results: fails } = await db
    .prepare("SELECT DISTINCT sub_id, period_index FROM events WHERE merchant = ? AND name = 'ChargeFailed'")
    .bind(merchant)
    .all<{ sub_id: number; period_index: number }>();
  const failedSet = new Set(fails.map((f) => `${f.sub_id}:${f.period_index}`));

  let mrr = 0n;
  const counts = { Active: 0, PastDue: 0, Lapsed: 0, Cancelled: 0, Ended: 0 };
  for (const s of subs) {
    const st = statusOf(s, t);
    counts[st]++;
    if (st === "Active" || st === "PastDue") mrr += monthlyEquivalent(BigInt(s.price), s.period);
  }
  let collected = 0n;
  let fees = 0n;
  let recovered = 0n;
  let recoveredCount = 0;
  const days = new Map<string, bigint>();
  for (const e of charged) {
    const net = BigInt(e.amount) - BigInt(e.fee);
    collected += net;
    fees += BigInt(e.fee);
    if (failedSet.has(`${e.sub_id}:${e.period_index}`)) {
      recovered += BigInt(e.amount);
      recoveredCount++;
    }
    const day = new Date(e.ts * 1000).toISOString().slice(0, 10);
    days.set(day, (days.get(day) ?? 0n) + net);
  }
  const series: { day: string; collected: string }[] = [];
  for (let i = 13; i >= 0; i--) {
    const day = new Date((t - i * 86400) * 1000).toISOString().slice(0, 10);
    series.push({ day, collected: (days.get(day) ?? 0n).toString() });
  }
  return c.json({
    merchant,
    monthlyRecurringRevenue: mrr.toString(),
    subscribers: counts,
    open: counts.Active + counts.PastDue,
    payments: charged.length,
    renewals: charged.filter((e) => e.period_index > 0).length,
    collected: collected.toString(),
    fees: fees.toString(),
    recovered: recovered.toString(),
    recoveredCount,
    series,
  });
});

// ------------------------------------------------------------------------------------------------
// Subscriber inbox, language, Telegram
// ------------------------------------------------------------------------------------------------

app.get("/v1/inbox/:address", async (c) => {
  const a = addrParam(c.req.param("address"));
  if (!a) return c.json({ error: "BadRequest", message: "Not an address." }, 400);
  const { results } = await c.env.DB.prepare(
    `SELECT id, sub_id, period_index, kind, lang, title, body, written_by, tx_hash, created_at, read_at
     FROM notifications WHERE address = ? ORDER BY created_at DESC, id DESC LIMIT 100`,
  )
    .bind(a)
    .all();
  const profile = await c.env.DB.prepare("SELECT lang, telegram_chat_id FROM profiles WHERE address = ?")
    .bind(a)
    .first<{ lang: string; telegram_chat_id: string | null }>();
  return c.json({
    notifications: results,
    unread: results.filter((n) => !n.read_at).length,
    profile: { lang: profile?.lang ?? "en", telegramLinked: !!profile?.telegram_chat_id },
  });
});

app.post("/v1/inbox/:address/read", async (c) => {
  const a = addrParam(c.req.param("address"));
  if (!a) return c.json({ error: "BadRequest", message: "Not an address." }, 400);
  await c.env.DB.prepare("UPDATE notifications SET read_at = ? WHERE address = ? AND read_at IS NULL").bind(now(), a).run();
  return c.json({ ok: true });
});

/** The message the app asks the wallet to sign, so clients don't have to rebuild it. */
app.get("/v1/sign-in-message", (c) => {
  const ctx = c.get("ctx");
  const purpose = c.req.query("purpose") ?? "";
  const address = c.req.query("address") ?? "";
  if (!["merchant", "settings", "telegram"].includes(purpose) || !isAddress(address)) {
    return c.json({ error: "BadRequest", message: "purpose must be merchant|settings|telegram, and address valid" }, 400);
  }
  const extra: Record<string, string> = {};
  const lang = c.req.query("lang");
  if (purpose === "settings" && lang) extra.Language = lang;
  return c.json({ message: signInMessage(purpose, address, ctx.dep.chainId, now(), extra) });
});

const SignedBody = z.object({ address: z.string(), message: z.string().max(2000), signature: z.string() });

app.put("/v1/profile", async (c) => {
  const ctx = c.get("ctx");
  const body = SignedBody.parse(await c.req.json());
  const { address, fields } = await verifySignIn(ctx, "settings", body.address, body.message, body.signature);
  if (!isLang(fields.Language)) return c.json({ error: "BadRequest", message: `Language must be one of ${LANGS.join(", ")}` }, 400);
  await c.env.DB.prepare("INSERT INTO profiles (address, lang) VALUES (?, ?) ON CONFLICT(address) DO UPDATE SET lang = excluded.lang")
    .bind(address, fields.Language)
    .run();
  return c.json({ ok: true, lang: fields.Language });
});

app.post("/v1/telegram/link", async (c) => {
  const ctx = c.get("ctx");
  if (!ctx.env.TELEGRAM_BOT_TOKEN || !ctx.env.TELEGRAM_BOT_NAME) return c.json({ error: "Unavailable", message: "Telegram isn't set up on this server." }, 503);
  const body = SignedBody.parse(await c.req.json());
  const { address } = await verifySignIn(ctx, "telegram", body.address, body.message, body.signature);
  const code = randomSecret("").slice(0, 16);
  await c.env.DB.prepare(
    `INSERT INTO profiles (address, link_code, link_code_expires) VALUES (?, ?, ?)
     ON CONFLICT(address) DO UPDATE SET link_code = excluded.link_code, link_code_expires = excluded.link_code_expires`,
  )
    .bind(address, code, now() + 15 * 60)
    .run();
  return c.json({ url: `https://t.me/${ctx.env.TELEGRAM_BOT_NAME}?start=${code}` });
});

/**
 * One-time bot setup, run by the operator: registers this Worker as the bot's webhook and sets its
 * command menu. The bot token never leaves the Worker; the caller proves itself with the webhook secret.
 */
app.post("/telegram/setup", async (c) => {
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: secret } = c.env;
  if (!token || !secret || c.req.header("x-renew-setup") !== secret) return c.json({ ok: false }, 401);
  const call = async (method: string, body: unknown) =>
    (await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).then((r) => r.json())) as { ok: boolean; description?: string };
  const url = `${new URL(c.req.url).origin}/telegram/webhook`;
  const hook = await call("setWebhook", { url, secret_token: secret, allowed_updates: ["message"], drop_pending_updates: true });
  const cmds = await call("setMyCommands", {
    commands: [
      { command: "subs", description: "My subscriptions and when they renew" },
      { command: "help", description: "What this bot does" },
    ],
  });
  await call("setMyDescription", {
    description:
      "Renew reminders: before a subscription renews, if your wallet is short, when a payment goes through, and when one is cancelled. Every message links its on-chain proof.",
  });
  const me = await call("getMe", {});
  return c.json({ ok: hook.ok && cmds.ok, webhook: hook, commands: cmds.ok, bot: me });
});

/** Telegram bot webhook: links a chat to a wallet ("/start <code>") and answers /subs (or /cards) and /help. */
app.post("/telegram/webhook", async (c) => {
  const ctx = c.get("ctx");
  if (!ctx.env.TELEGRAM_WEBHOOK_SECRET || c.req.header("x-telegram-bot-api-secret-token") !== ctx.env.TELEGRAM_WEBHOOK_SECRET) {
    return c.json({ ok: false }, 401);
  }
  const update = (await c.req.json()) as { message?: { chat?: { id: number }; text?: string } };
  const chatId = update.message?.chat?.id;
  const text = (update.message?.text ?? "").trim();
  const app_ = ctx.env.APP_URL ?? "";
  const reply = async (t: string, buttons?: { text: string; url: string }[]) =>
    fetch(`https://api.telegram.org/bot${ctx.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: t,
        disable_web_page_preview: true,
        reply_markup: buttons?.length ? { inline_keyboard: buttons.map((b) => [b]) } : undefined,
      }),
    });
  if (!chatId) return c.json({ ok: true });

  const linked = await c.env.DB.prepare("SELECT address FROM profiles WHERE telegram_chat_id = ?")
    .bind(String(chatId))
    .first<{ address: string }>();
  const code = text.match(/^\/start\s+([a-f0-9]{16})$/)?.[1];

  if (code) {
    const row = await c.env.DB.prepare("SELECT address FROM profiles WHERE link_code = ? AND link_code_expires > ?")
      .bind(code, now())
      .first<{ address: string }>();
    if (!row) {
      await reply("That link has expired. Open Renew → My subscriptions → Get reminders on Telegram for a new one.", app_ ? [{ text: "Open My subscriptions", url: `${app_}/me` }] : []);
      return c.json({ ok: true });
    }
    // One chat follows one wallet: linking here unlinks any other wallet that used this chat.
    await c.env.DB.prepare("UPDATE profiles SET telegram_chat_id = NULL WHERE telegram_chat_id = ?").bind(String(chatId)).run();
    await c.env.DB.prepare("UPDATE profiles SET telegram_chat_id = ?, link_code = NULL WHERE address = ?").bind(String(chatId), row.address).run();
    await reply(
      `Linked to wallet ${row.address.slice(0, 6)}…${row.address.slice(-4)}.\n\nYou'll hear from me before a renewal, if your wallet is short, when a payment goes through, and when something is cancelled. Send /subs any time.`,
    );
    return c.json({ ok: true });
  }

  if (/^\/(subs|cards)\b/.test(text)) {
    if (!linked) {
      await reply("This chat isn't linked to a wallet yet. Open Renew → My subscriptions → Get reminders on Telegram.", app_ ? [{ text: "Open My subscriptions", url: `${app_}/me` }] : []);
      return c.json({ ok: true });
    }
    const { results } = await c.env.DB.prepare(
      `SELECT s.id, s.price, s.period, s.max_periods, s.start_at, s.paid_through, s.cancelled, p.metadata
       FROM subscriptions s LEFT JOIN plans p ON p.id = s.plan_id
       WHERE s.subscriber = ? ORDER BY s.cancelled ASC, s.id DESC LIMIT 8`,
    )
      .bind(lower(linked.address))
      .all<{ id: number; price: string; period: number; max_periods: number; start_at: number; paid_through: number; cancelled: number; metadata: string | null }>();
    if (!results.length) {
      await reply("No subscriptions on this wallet yet.", app_ ? [{ text: "Try Renew", url: `${app_}/try` }] : []);
      return c.json({ ok: true });
    }
    const t = await chainNow(ctx);
    const lines = results.map((s) => {
      const name = parsePlanMetadata(s.metadata ?? "").name ?? `Plan`;
      const price = (Number(s.price) / 1e6).toFixed(2);
      const every = formatPeriod(s.period);
      let state: string;
      if (s.cancelled) state = "closed";
      else if (s.paid_through >= s.max_periods) state = "done";
      else {
        const due = s.start_at + s.paid_through * s.period;
        const mins = Math.max(0, Math.round((due - Number(t)) / 60));
        state = due <= Number(t) ? "due now" : mins < 120 ? `next in ${mins} min` : `next in ${Math.round(mins / 60)} h`;
      }
      return `#${s.id} ${name}: ${price} tUSD8 every ${every}, ${s.paid_through}/${s.max_periods} paid, ${state}`;
    });
    await reply(`Your subscriptions\n\n${lines.join("\n")}`, app_ ? [{ text: "Manage in Renew", url: `${app_}/me` }] : []);
    return c.json({ ok: true });
  }

  await reply(
    linked
      ? `This chat follows wallet ${linked.address.slice(0, 6)}…${linked.address.slice(-4)}.\n\n/subs — your subscriptions and when they renew\n\nI message you before a renewal, if your wallet is short, when a payment goes through, and when something is cancelled.`
      : "Hi, I'm the Renew bot. I remind you before a stablecoin subscription renews and tell you if your wallet is short, so nothing gets cut off by surprise.\n\nTo link this chat: open Renew → My subscriptions → Get reminders on Telegram.",
    app_ ? [{ text: linked ? "Open My subscriptions" : "Open Renew", url: `${app_}/me` }] : [],
  );
  return c.json({ ok: true });
});

// ------------------------------------------------------------------------------------------------
// Agent accounts
// ------------------------------------------------------------------------------------------------

app.get("/v1/agents", async (c) => {
  const ctx = c.get("ctx");
  const owner = addrParam(c.req.query("owner"));
  const account = addrParam(c.req.query("account"));
  if (!owner && !account) return c.json({ error: "BadRequest", message: "Pass owner or account." }, 400);
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM agent_accounts WHERE ${owner ? "owner" : "account"} = ? ORDER BY created_at DESC`,
  )
    .bind(owner ?? account)
    .all<{ account: string; owner: string; agent: string; created_at: number; tx_hash: string }>();
  const out = [];
  for (const r of results.slice(0, 20)) {
    const a = r.account as Address;
    const [policy, balance] = await Promise.all([
      ctx.client.readContract({ address: a, abi: agentAccountAbi, functionName: "policy" }),
      ctx.client.readContract({ address: ctx.dep.token, abi: erc20Abi, functionName: "balanceOf", args: [a] }),
    ]);
    const [agent, expiresAt, minPeriod, maxPeriods, maxSubscriptions, maxPrice, maxAllowance] = policy;
    out.push({
      ...r,
      balance: balance.toString(),
      policy: {
        agent: lower(agent),
        expiresAt,
        minPeriod,
        maxPeriods,
        maxSubscriptions,
        maxPrice: maxPrice.toString(),
        maxAllowance: maxAllowance.toString(),
        revoked: agent === "0x0000000000000000000000000000000000000000",
      },
    });
  }
  return c.json({ accounts: out });
});

// ------------------------------------------------------------------------------------------------
// Merchant: sign in, API keys, webhooks
// ------------------------------------------------------------------------------------------------

app.post("/v1/merchant/session", async (c) => {
  const ctx = c.get("ctx");
  const body = SignedBody.parse(await c.req.json());
  const { address } = await verifySignIn(ctx, "merchant", body.address, body.message, body.signature);
  await c.env.DB.prepare("INSERT OR IGNORE INTO merchants (address, created_at) VALUES (?, ?)").bind(address, now()).run();
  return c.json({ token: await issueSession(ctx, address), address });
});

const merchant = new Hono<App>();
merchant.use("*", async (c, next) => {
  const m = await merchantFromAuth(c.get("ctx"), c.req.header("authorization"));
  if (!m) return c.json({ error: "Unauthorized", message: "Sign in as the business, or pass an API key." }, 401);
  c.set("merchant", m);
  await next();
});

merchant.get("/me", async (c) => {
  const row = await c.env.DB.prepare("SELECT address, api_key_hint, webhook_url, created_at FROM merchants WHERE address = ?")
    .bind(c.get("merchant"))
    .first();
  return c.json({ merchant: row ?? { address: c.get("merchant") } });
});

merchant.post("/api-key", async (c) => {
  const key = randomSecret("rk_live_");
  await c.env.DB.prepare(
    `INSERT INTO merchants (address, api_key_hash, api_key_hint, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(address) DO UPDATE SET api_key_hash = excluded.api_key_hash, api_key_hint = excluded.api_key_hint`,
  )
    .bind(c.get("merchant"), await sha256Hex(key), `${key.slice(0, 12)}…${key.slice(-4)}`, now())
    .run();
  return c.json({ apiKey: key, note: "Shown once. Any older key stops working now." });
});

merchant.put("/webhook", async (c) => {
  const ctx = c.get("ctx");
  const { url } = z.object({ url: z.string().url().max(500) }).parse(await c.req.json());
  const u = new URL(url);
  const devChain = ctx.dep.chainId !== 44005;
  if (u.protocol !== "https:" && !(devChain && u.protocol === "http:")) {
    return c.json({ error: "BadRequest", message: "Webhook URL must use https." }, 400);
  }
  const existing = await c.env.DB.prepare("SELECT webhook_secret FROM merchants WHERE address = ?")
    .bind(c.get("merchant"))
    .first<{ webhook_secret: string | null }>();
  const rotate = c.req.query("rotate") === "1" || !existing?.webhook_secret;
  const secret = rotate ? randomSecret("whsec_") : existing!.webhook_secret!;
  await c.env.DB.prepare(
    `INSERT INTO merchants (address, webhook_url, webhook_secret, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(address) DO UPDATE SET webhook_url = excluded.webhook_url, webhook_secret = excluded.webhook_secret`,
  )
    .bind(c.get("merchant"), url, secret, now())
    .run();
  return c.json({ url, secret: rotate ? secret : undefined, note: rotate ? "Save this secret to verify signatures. Shown once." : "URL updated; secret unchanged." });
});

merchant.delete("/webhook", async (c) => {
  await c.env.DB.prepare("UPDATE merchants SET webhook_url = NULL WHERE address = ?").bind(c.get("merchant")).run();
  return c.json({ ok: true });
});

merchant.post("/webhook/test", async (c) => {
  const ctx = c.get("ctx");
  const key = `test:${now()}:${Math.floor(Math.random() * 1e6)}`;
  await enqueueWebhook(ctx, c.get("merchant"), key, "charge.succeeded", { test: true, message: "This is a test delivery from Renew." });
  const row = await c.env.DB.prepare("SELECT id FROM deliveries WHERE merchant = ? AND event_key = ?")
    .bind(c.get("merchant"), key)
    .first<{ id: number }>();
  if (!row) return c.json({ error: "BadRequest", message: "Set a webhook URL first." }, 400);
  await deliverDue(ctx, 1, row.id);
  const d = await c.env.DB.prepare("SELECT id, status, last_code, last_error FROM deliveries WHERE id = ?").bind(row.id).first();
  return c.json({ delivery: d });
});

merchant.get("/deliveries", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT id, type, status, tries, next_at, last_code, last_error, created_at, delivered_at, payload
     FROM deliveries WHERE merchant = ? ORDER BY id DESC LIMIT 100`,
  )
    .bind(c.get("merchant"))
    .all();
  return c.json({ deliveries: results });
});

merchant.post("/deliveries/:id/retry", async (c) => {
  const id = Number(c.req.param("id"));
  const row = await c.env.DB.prepare("SELECT id FROM deliveries WHERE id = ? AND merchant = ?").bind(id, c.get("merchant")).first();
  if (!row) return c.json({ error: "NotFound", message: "No such delivery." }, 404);
  await c.env.DB.prepare("UPDATE deliveries SET status = 'pending', next_at = ? WHERE id = ?").bind(now(), id).run();
  await deliverDue(c.get("ctx"), 1, id);
  return c.json({ delivery: await c.env.DB.prepare("SELECT id, status, tries, last_code, last_error FROM deliveries WHERE id = ?").bind(id).first() });
});

app.route("/v1/merchant", merchant);

// ------------------------------------------------------------------------------------------------
// Gasless relay
// ------------------------------------------------------------------------------------------------

// ---------- webhook test inbox ----------
// Anyone can read an inbox if they know its key (a random 24-character name made in the dashboard).
// Deliveries from Renew are stored directly; outside senders may post too, for trying a webhook by hand.
app.post("/v1/hook-inbox/:key", async (c) => {
  const key = c.req.param("key");
  if (!/^[a-z0-9]{16,40}$/.test(key)) return c.json({ error: "BadRequest", message: "Bad inbox name." }, 400);
  const ctx = ctxOf(c.env);
  await rateLimit(ctx, `inbox:${ip(c)}`, 30);
  const body = await c.req.text();
  await storeInInbox(ctx, key, c.req.header("renew-signature") ?? "", body);
  return c.json({ ok: true });
});
app.get("/v1/hook-inbox/:key", async (c) => {
  const key = c.req.param("key");
  if (!/^[a-z0-9]{16,40}$/.test(key)) return c.json({ error: "BadRequest", message: "Bad inbox name." }, 400);
  const { results } = await c.env.DB.prepare("SELECT id, at, type, signature, body FROM hook_inbox WHERE inbox = ? ORDER BY id DESC LIMIT 30")
    .bind(key)
    .all<{ id: number; at: number; type: string | null; signature: string; body: string }>();
  return c.json({ items: results });
});

// ---------- wallet-free tour (/try) ----------
app.post("/v1/tour", async (c) => {
  const ctx = ctxOf(c.env);
  await rateLimit(ctx, `tour:${ip(c)}`, 3);
  const t = await startTour(ctx, ip(c));
  c.executionCtx.waitUntil(tourWork(ctx, t.id));
  return c.json(t);
});
app.get("/v1/tour/:id", async (c) => {
  const ctx = ctxOf(c.env);
  const id = c.req.param("id");
  c.executionCtx.waitUntil(tourWork(ctx, id));
  return c.json(await tourState(ctx, id));
});
app.post("/v1/tour/:id/top-up", async (c) => c.json(await tourTopUp(ctxOf(c.env), c.req.param("id"))));
app.post("/v1/tour/:id/cancel", async (c) => c.json(await tourCancel(ctxOf(c.env), c.req.param("id"))));
app.post("/v1/tour/:id/charge-anyway", async (c) => c.json(await tourAttack(ctxOf(c.env), c.req.param("id"))));

// ---------- starter balance: a first payment for a wallet with no tUSD8 ----------
app.get("/v1/starter/:address", async (c) => c.json(await starterCheck(ctxOf(c.env), c.req.param("address"), ip(c))));
app.post("/v1/starter", async (c) => {
  const ctx = ctxOf(c.env);
  await rateLimit(ctx, `starter:${ip(c)}`, 3);
  const body = await c.req.json<{ address: string }>();
  return c.json(await giveStarter(ctx, body.address, ip(c)));
});

/**
 * A business sends some transactions from its own wallet (create, pause or resume a plan, end a
 * subscription). The page calls this once it's mined so the dashboard shows it straight away,
 * instead of after the next indexer pass. Only Renew's own events in that receipt are read.
 */
app.post("/v1/index-tx", async (c) => {
  const ctx = c.get("ctx");
  await rateLimit(ctx, `index:${ip(c)}`, 30);
  const { txHash } = z.object({ txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/) }).parse(await c.req.json());
  const receipt = await waitReceipt(ctx, txHash as `0x${string}`);
  const n = await ingestLogs(ctx, receipt.logs);
  return c.json({ ok: true, status: receipt.status, events: n });
});

app.post("/v1/relay/charge", async (c) => {
  const ctx = ctxOf(c.env);
  await rateLimit(ctx, `relay:${ip(c)}`, 10);
  const body = await c.req.json<{ subId: string | number }>();
  return c.json(await relayCharge(ctx, BigInt(body.subId)));
});

app.post("/v1/relay/subscribe", async (c) => {
  const ctx = c.get("ctx");
  await rateLimit(ctx, `relay:${ip(c)}`, 20);
  return c.json(await relaySubscribe(ctx, SubscribeBody.parse(await c.req.json())));
});

app.post("/v1/relay/cancel", async (c) => {
  const ctx = c.get("ctx");
  await rateLimit(ctx, `relay:${ip(c)}`, 20);
  return c.json(await relayCancel(ctx, CancelBody.parse(await c.req.json())));
});

app.post("/v1/relay/permit", async (c) => {
  const ctx = c.get("ctx");
  await rateLimit(ctx, `relay:${ip(c)}`, 20);
  return c.json(await relayPermit(ctx, PermitBody.parse(await c.req.json())));
});

app.post("/v1/relay/agent-account", async (c) => {
  const ctx = c.get("ctx");
  await rateLimit(ctx, `relay:${ip(c)}`, 5);
  return c.json(await relayCreateAccount(ctx, CreateAccountBody.parse(await c.req.json())));
});

app.post("/v1/relay/fund-agent", async (c) => {
  const ctx = c.get("ctx");
  await rateLimit(ctx, `relay:${ip(c)}`, 10);
  return c.json(await relayFundAgent(ctx, TransferAuthBody.parse(await c.req.json())));
});

app.post("/v1/relay/execute", async (c) => {
  const ctx = c.get("ctx");
  await rateLimit(ctx, `relay:${ip(c)}`, 20);
  return c.json(await relayExecute(ctx, ExecuteBody.parse(await c.req.json())));
});
