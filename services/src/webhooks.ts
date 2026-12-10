import { lower, now, type Ctx } from "./env";

/**
 * Merchant webhooks, signed like Stripe's:
 *   Renew-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>
 * Retried with backoff until delivered or out of tries. Each chain event is delivered once per merchant.
 */

export const WEBHOOK_TYPES = [
  "subscription.created",
  "charge.succeeded",
  "charge.recovered",
  "charge.failed",
  "subscription.past_due",
  "subscription.lapsed",
  "subscription.cancelled",
  "subscription.ended",
  "plan.created",
  "plan.updated",
] as const;
export type WebhookType = (typeof WEBHOOK_TYPES)[number];

/** Seconds to wait after the n-th failed try (n = 1..). */
export const BACKOFF = [30, 120, 600, 3600, 6 * 3600, 24 * 3600];
export const MAX_TRIES = BACKOFF.length + 1;

const enc = new TextEncoder();

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function signatureHeader(secret: string, body: string, t = now()): Promise<string> {
  return `t=${t},v1=${await hmacHex(secret, `${t}.${body}`)}`;
}

/** For merchants (and our demo business): verify a delivery. Rejects stale timestamps (replay). */
export async function verifySignature(secret: string, body: string, header: string, toleranceSec = 300, at = now()) {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=", 2) as [string, string]));
  const t = Number(parts.t);
  if (!t || !parts.v1 || Math.abs(at - t) > toleranceSec) return false;
  const expected = await hmacHex(secret, `${t}.${body}`);
  return timingSafeEqual(expected, parts.v1);
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export function randomSecret(prefix: string): string {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return prefix + [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export async function enqueueWebhook(ctx: Ctx, merchant: string, eventKey: string, type: WebhookType, data: unknown) {
  const m = await ctx.env.DB.prepare("SELECT webhook_url FROM merchants WHERE address = ?")
    .bind(lower(merchant))
    .first<{ webhook_url: string | null }>();
  if (!m?.webhook_url) return;
  const id = `evt_${eventKey.replace(/[^a-z0-9]/gi, "_")}`;
  const payload = JSON.stringify({ id, type, created: now(), chainId: ctx.dep.chainId, data });
  await ctx.env.DB.prepare(
    `INSERT OR IGNORE INTO deliveries (merchant, event_key, type, payload, status, tries, next_at, created_at)
     VALUES (?, ?, ?, ?, 'pending', 0, ?, ?)`,
  )
    .bind(lower(merchant), eventKey, type, payload, now(), now())
    .run();
}

interface DeliveryRow {
  id: number;
  merchant: string;
  payload: string;
  tries: number;
}

/** `${APP_URL}/api/v1/hook-inbox/<key>`: Renew's own test inbox, stored straight away instead of fetched. */
export function inboxKey(ctx: Ctx, url: string): string | null {
  try {
    const u = new URL(url);
    const app = ctx.env.APP_URL ? new URL(ctx.env.APP_URL).host : null;
    const m = u.pathname.match(/^\/(?:api\/)?v1\/hook-inbox\/([a-z0-9]{16,40})$/);
    return m && (u.host === app || u.host.endsWith(".workers.dev")) ? m[1] : null;
  } catch {
    return null;
  }
}

export async function storeInInbox(ctx: Ctx, inbox: string, signature: string, body: string) {
  let type: string | null = null;
  try {
    type = (JSON.parse(body) as { type?: string }).type ?? null;
  } catch {
    // not JSON: kept as it came
  }
  const db = ctx.env.DB;
  await db.prepare("INSERT INTO hook_inbox (inbox, at, type, signature, body) VALUES (?, ?, ?, ?, ?)").bind(inbox, now(), type, signature, body.slice(0, 16000)).run();
  await db.prepare("DELETE FROM hook_inbox WHERE inbox = ? AND id NOT IN (SELECT id FROM hook_inbox WHERE inbox = ? ORDER BY id DESC LIMIT 30)").bind(inbox, inbox).run();
}

/** Send due deliveries. Called from the cron tick; also from the dashboard's "retry now". */
export async function deliverDue(ctx: Ctx, limit = 25, onlyId?: number): Promise<number> {
  const db = ctx.env.DB;
  const rows = onlyId
    ? await db.prepare("SELECT id, merchant, payload, tries FROM deliveries WHERE id = ?").bind(onlyId).all<DeliveryRow>()
    : await db
        .prepare("SELECT id, merchant, payload, tries FROM deliveries WHERE status = 'pending' AND next_at <= ? ORDER BY next_at LIMIT ?")
        .bind(now(), limit)
        .all<DeliveryRow>();
  let sent = 0;
  for (const d of rows.results) {
    const m = await db.prepare("SELECT webhook_url, webhook_secret FROM merchants WHERE address = ?")
      .bind(d.merchant)
      .first<{ webhook_url: string | null; webhook_secret: string | null }>();
    if (!m?.webhook_url || !m.webhook_secret) {
      await db.prepare("UPDATE deliveries SET status = 'failed', last_error = 'no webhook configured' WHERE id = ?").bind(d.id).run();
      continue;
    }
    const tries = d.tries + 1;
    let code: number | null = null;
    let error: string | null = null;
    const own = inboxKey(ctx, m.webhook_url);
    try {
      if (own) {
        await storeInInbox(ctx, own, await signatureHeader(m.webhook_secret, d.payload), d.payload);
        code = 200;
      } else {
      const r = await fetch(m.webhook_url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": "Renew-Webhooks/1",
          "renew-signature": await signatureHeader(m.webhook_secret, d.payload),
        },
        body: d.payload,
        signal: AbortSignal.timeout(10_000),
      });
      code = r.status;
      if (!r.ok) error = `HTTP ${r.status}`;
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    if (!error) {
      await db
        .prepare("UPDATE deliveries SET status = 'delivered', tries = ?, last_code = ?, last_error = NULL, delivered_at = ? WHERE id = ?")
        .bind(tries, code, now(), d.id)
        .run();
      sent++;
    } else {
      const done = tries >= MAX_TRIES;
      await db
        .prepare("UPDATE deliveries SET status = ?, tries = ?, last_code = ?, last_error = ?, next_at = ? WHERE id = ?")
        .bind(done ? "failed" : "pending", tries, code, error.slice(0, 300), now() + (BACKOFF[tries - 1] ?? 86400), d.id)
        .run();
    }
  }
  return sent;
}
