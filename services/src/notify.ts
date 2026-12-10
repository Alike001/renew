import { isLang, writeNotice, type Facts, type Lang, type NoticeKind } from "./wording";
import { lower, now, type Ctx } from "./env";

export async function langOf(ctx: Ctx, address: string): Promise<Lang> {
  const row = await ctx.env.DB.prepare("SELECT lang FROM profiles WHERE address = ?").bind(lower(address)).first<{ lang: string }>();
  return isLang(row?.lang) ? row.lang : "en";
}

/**
 * Store a notice for a subscriber (once per sub/period/kind) and copy it to Telegram if linked.
 * Returns false if this notice was already sent.
 */
export async function notify(
  ctx: Ctx,
  n: { address: string; subId: number; periodIndex: number | null; kind: NoticeKind; facts: Facts; txHash?: string },
): Promise<boolean> {
  const address = lower(n.address);
  const db = ctx.env.DB;
  const exists = await db
    .prepare("SELECT 1 FROM notifications WHERE address = ? AND sub_id = ? AND period_index IS ? AND kind = ?")
    .bind(address, n.subId, n.periodIndex, n.kind)
    .first();
  if (exists) return false;

  const lang = await langOf(ctx, address);
  const text = await writeNotice(n.kind, lang, n.facts, { apiKey: ctx.env.ANTHROPIC_API_KEY, model: ctx.env.CLAUDE_MODEL, ai: ctx.env.AI });
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO notifications
       (address, audience, sub_id, period_index, kind, lang, title, body, facts, written_by, tx_hash, created_at)
       VALUES (?, 'subscriber', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(address, n.subId, n.periodIndex, n.kind, lang, text.title, text.body, JSON.stringify(n.facts), text.writtenBy, n.txHash ?? null, now())
    .run();
  if (!res.meta.changes) return false;

  const receipt = n.periodIndex != null && RECEIPT_KINDS.has(n.kind) && ctx.env.APP_URL ? `${ctx.env.APP_URL}/receipt/${n.subId}/${n.periodIndex + 1}` : undefined;
  await sendTelegram(ctx, address, `*${escapeMd(text.title)}*\n${escapeMd(text.body)}`, n.txHash, n.kind, receipt);
  return true;
}

function escapeMd(s: string) {
  return s.replace(/([_*\[\]()~`>#+\-=|{}.!\\])/g, "\\$1");
}

const RECEIPT_KINDS = new Set<NoticeKind>(["subscribed", "renewed", "recovered"]);

export async function sendTelegram(ctx: Ctx, address: string, markdown: string, txHash?: string, kind?: NoticeKind, receiptUrl?: string) {
  const token = ctx.env.TELEGRAM_BOT_TOKEN;
  if (!token) return;
  const row = await ctx.env.DB.prepare("SELECT telegram_chat_id FROM profiles WHERE address = ?")
    .bind(lower(address))
    .first<{ telegram_chat_id: string | null }>();
  if (!row?.telegram_chat_id) return;
  const explorer = ctx.chain.blockExplorers?.default.url;
  const buttons = [];
  if (receiptUrl) buttons.push({ text: "Receipt", url: receiptUrl });
  if (txHash && explorer) buttons.push({ text: "On-chain proof", url: `${explorer}/tx/${txHash}` });
  const short = kind === "charge_failed" || kind === "reminder_short";
  if (ctx.env.APP_URL) buttons.push({ text: short ? "Top up and pay now" : "My subscriptions", url: `${ctx.env.APP_URL}/me` });
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: row.telegram_chat_id,
        text: markdown,
        parse_mode: "MarkdownV2",
        reply_markup: buttons.length ? { inline_keyboard: buttons.map((b) => [b]) } : undefined,
      }),
    });
    if (!r.ok) console.warn("telegram send failed", r.status, await r.text());
  } catch (e) {
    console.warn("telegram send failed", e);
  }
}
