import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

/**
 * Notice wording. The billing assistant decides WHAT happened and WHEN (from chain data);
 * this module only decides HOW to say it. Claude may rewrite a notice for tone and language,
 * but every protected fact (amounts, plan name, dates) must survive verbatim, or the template wins.
 */

export const LANGS = ["en", "pcm", "yo", "ha", "fr"] as const;
export type Lang = (typeof LANGS)[number];
export const LANG_NAMES: Record<Lang, string> = {
  en: "English",
  pcm: "Nigerian Pidgin",
  yo: "Yoruba",
  ha: "Hausa",
  fr: "French",
};

export type NoticeKind =
  | "subscribed"
  | "renewed"
  | "charge_failed"
  | "recovered"
  | "reminder_short"
  | "lapsed"
  | "cancelled"
  | "ended";

export interface Facts {
  plan: string;
  business: string;
  /** e.g. "0.10 tUSD8" */
  amount: string;
  /** e.g. "0.04 tUSD8" (reminders and failures) */
  shortBy?: string;
  /** e.g. "8 Dec, 14:03 UTC" */
  when?: string;
  /** relative, e.g. "in 2 minutes" */
  whenRelative?: string;
  /** end of the grace window, e.g. "8 Dec, 14:05 UTC" */
  graceEnds?: string;
  /** e.g. "balance too low" / "approval too low" */
  reason?: string;
  /** next renewal, e.g. "8 Dec, 14:06 UTC" */
  next?: string;
}

type T = (f: Facts) => { title: string; body: string };

const reasonText: Record<Lang, (r?: string) => string> = {
  en: (r) => (r === "InsufficientAllowance" ? "your approval for Renew is used up" : "your balance is too low"),
  pcm: (r) => (r === "InsufficientAllowance" ? "the approval wey you give Renew don finish" : "money for your wallet no reach"),
  yo: (r) => (r === "InsufficientAllowance" ? "àṣẹ tí o fún Renew ti tán" : "owó inú àpò rẹ kò tó"),
  ha: (r) => (r === "InsufficientAllowance" ? "izinin da ka ba Renew ya ƙare" : "kuɗin da ke walat ɗinka bai isa ba"),
  fr: (r) => (r === "InsufficientAllowance" ? "votre autorisation pour Renew est épuisée" : "votre solde est insuffisant"),
};

export const templates: Record<Lang, Record<NoticeKind, T>> = {
  en: {
    subscribed: (f) => ({ title: `Subscribed to ${f.plan}`, body: `You're subscribed to ${f.plan} by ${f.business}. ${f.amount} was paid now. Next renewal: ${f.next ?? "none"}. Cancel any time, at no cost.` }),
    renewed: (f) => ({ title: `${f.plan} renewed`, body: `Paid ${f.amount} for ${f.plan}. Next renewal: ${f.next ?? "none, this was the last one"}.` }),
    charge_failed: (f) => ({ title: `Couldn't renew ${f.plan}`, body: `We couldn't collect ${f.amount} for ${f.plan} because ${reasonText.en(f.reason)}. We'll try again soon. Top up before ${f.graceEnds} to keep it running.` }),
    recovered: (f) => ({ title: `${f.plan} renewed after a retry`, body: `Paid. ${f.plan} renewed after your top-up (${f.amount}).` }),
    reminder_short: (f) => ({ title: `Top up before ${f.plan} renews`, body: `${f.plan} renews ${f.whenRelative ?? ""} (${f.when}) for ${f.amount}. You're ${f.shortBy} short. Top up to keep it running.` }),
    lapsed: (f) => ({ title: `${f.plan}: this period was skipped`, body: `This period of ${f.plan} wasn't paid in time, so it was skipped. You won't be charged for it later. Next renewal: ${f.next ?? "none"}.` }),
    cancelled: (f) => ({ title: `${f.plan} cancelled`, body: `Cancelled. Nothing more can be taken for ${f.plan}, and that's enforced on chain.` }),
    ended: (f) => ({ title: `${f.plan} ended`, body: `${f.business} ended your ${f.plan} subscription. Nothing more will be taken.` }),
  },
  pcm: {
    subscribed: (f) => ({ title: `You don subscribe to ${f.plan}`, body: `You don subscribe to ${f.plan} from ${f.business}. You don pay ${f.amount} now. Next renewal na ${f.next ?? "none"}. You fit cancel anytime, e no go cost you anything.` }),
    renewed: (f) => ({ title: `${f.plan} don renew`, body: `We don collect ${f.amount} for ${f.plan}. Next renewal na ${f.next ?? "none, na the last one be this"}.` }),
    charge_failed: (f) => ({ title: `${f.plan} no fit renew`, body: `We no fit collect ${f.amount} for ${f.plan} because ${reasonText.pcm(f.reason)}. We go try again soon. Top up before ${f.graceEnds} make e no stop.` }),
    recovered: (f) => ({ title: `${f.plan} don renew after we try again`, body: `E don pay. ${f.plan} don renew after you top up (${f.amount}).` }),
    reminder_short: (f) => ({ title: `Top up before ${f.plan} renew`, body: `${f.plan} go renew ${f.whenRelative ?? ""} (${f.when}) for ${f.amount}. Your money still short by ${f.shortBy}. Abeg top up make e no stop.` }),
    lapsed: (f) => ({ title: `${f.plan}: we skip this period`, body: `This period for ${f.plan} no pay on time, so we skip am. We no go charge you for am later. Next renewal na ${f.next ?? "none"}.` }),
    cancelled: (f) => ({ title: `${f.plan} don cancel`, body: `E don cancel. Nobody fit collect anything again for ${f.plan}, and na the blockchain dey enforce am.` }),
    ended: (f) => ({ title: `${f.plan} don end`, body: `${f.business} don end your ${f.plan} subscription. Dem no go collect anything again.` }),
  },
  yo: {
    subscribed: (f) => ({ title: `O ti forúkọsílẹ̀ fún ${f.plan}`, body: `O ti forúkọsílẹ̀ fún ${f.plan} láti ọ̀dọ̀ ${f.business}. O ti san ${f.amount} báyìí. Ìsọdọ̀tun tó kàn: ${f.next ?? "kò sí"}. O lè fagilé nígbàkúùgbà láìsí owó kankan.` }),
    renewed: (f) => ({ title: `${f.plan} ti di ọ̀tun`, body: `A ti gba ${f.amount} fún ${f.plan}. Ìsọdọ̀tun tó kàn: ${f.next ?? "kò sí, èyí ni èyí tó kẹ́yìn"}.` }),
    charge_failed: (f) => ({ title: `A kò lè sọ ${f.plan} dọ̀tun`, body: `A kò lè gba ${f.amount} fún ${f.plan} nítorí pé ${reasonText.yo(f.reason)}. A ó tún gbìyànjú láìpẹ́. Fi owó kún un ṣáájú ${f.graceEnds} kí ó má dúró.` }),
    recovered: (f) => ({ title: `${f.plan} ti di ọ̀tun lẹ́yìn àtúngbìyànjú`, body: `Ó ti san. ${f.plan} ti di ọ̀tun lẹ́yìn tí o fi owó kún un (${f.amount}).` }),
    reminder_short: (f) => ({ title: `Fi owó kún un kí ${f.plan} tó di ọ̀tun`, body: `${f.plan} yóò di ọ̀tun ${f.whenRelative ?? ""} (${f.when}) fún ${f.amount}. Owó rẹ kù ${f.shortBy}. Jọ̀ọ́ fi owó kún un kí ó má dúró.` }),
    lapsed: (f) => ({ title: `${f.plan}: a fo àkókò yìí`, body: `A kò san àkókò yìí fún ${f.plan} lásìkò, nítorí náà a fò ó. A kò ní gba owó rẹ̀ lẹ́yìn. Ìsọdọ̀tun tó kàn: ${f.next ?? "kò sí"}.` }),
    cancelled: (f) => ({ title: `A ti fagilé ${f.plan}`, body: `A ti fagilé e. Kò sí ẹni tó lè gba owó kankan mọ́ fún ${f.plan}, blockchain ló sì ń mú un ṣẹ.` }),
    ended: (f) => ({ title: `${f.plan} ti parí`, body: `${f.business} ti parí ${f.plan} rẹ. A kò ní gba owó kankan mọ́.` }),
  },
  ha: {
    subscribed: (f) => ({ title: `Ka yi rajista a ${f.plan}`, body: `Ka yi rajista a ${f.plan} na ${f.business}. An biya ${f.amount} yanzu. Sabuntawa ta gaba: ${f.next ?? "babu"}. Za ka iya sokewa a kowane lokaci kyauta.` }),
    renewed: (f) => ({ title: `An sabunta ${f.plan}`, body: `An karɓi ${f.amount} don ${f.plan}. Sabuntawa ta gaba: ${f.next ?? "babu, wannan ce ta ƙarshe"}.` }),
    charge_failed: (f) => ({ title: `Ba a iya sabunta ${f.plan} ba`, body: `Ba mu iya karɓar ${f.amount} don ${f.plan} ba saboda ${reasonText.ha(f.reason)}. Za mu sake gwadawa nan ba da jimawa ba. Ka ƙara kuɗi kafin ${f.graceEnds} don kada ya tsaya.` }),
    recovered: (f) => ({ title: `An sabunta ${f.plan} bayan sake gwadawa`, body: `An biya. An sabunta ${f.plan} bayan ka ƙara kuɗi (${f.amount}).` }),
    reminder_short: (f) => ({ title: `Ka ƙara kuɗi kafin ${f.plan} ya sabunta`, body: `${f.plan} zai sabunta ${f.whenRelative ?? ""} (${f.when}) kan ${f.amount}. Kuɗinka ya gaza da ${f.shortBy}. Ka ƙara kuɗi don kada ya tsaya.` }),
    lapsed: (f) => ({ title: `${f.plan}: an tsallake wannan lokaci`, body: `Ba a biya wannan lokaci na ${f.plan} a kan lokaci ba, don haka an tsallake shi. Ba za a caje ka a kansa daga baya ba. Sabuntawa ta gaba: ${f.next ?? "babu"}.` }),
    cancelled: (f) => ({ title: `An soke ${f.plan}`, body: `An soke. Ba wanda zai iya karɓar komai kuma don ${f.plan}, kuma blockchain ne ke tabbatar da hakan.` }),
    ended: (f) => ({ title: `${f.plan} ya ƙare`, body: `${f.business} ya kawo ƙarshen ${f.plan} ɗinka. Ba za a karɓi komai kuma ba.` }),
  },
  fr: {
    subscribed: (f) => ({ title: `Abonné à ${f.plan}`, body: `Vous êtes abonné à ${f.plan} de ${f.business}. ${f.amount} a été payé. Prochain renouvellement : ${f.next ?? "aucun"}. Résiliable à tout moment, sans frais.` }),
    renewed: (f) => ({ title: `${f.plan} renouvelé`, body: `${f.amount} payé pour ${f.plan}. Prochain renouvellement : ${f.next ?? "aucun, c'était le dernier"}.` }),
    charge_failed: (f) => ({ title: `Échec du renouvellement de ${f.plan}`, body: `Impossible de prélever ${f.amount} pour ${f.plan} : ${reasonText.fr(f.reason)}. Nouvel essai bientôt. Rechargez avant ${f.graceEnds} pour ne pas l'interrompre.` }),
    recovered: (f) => ({ title: `${f.plan} renouvelé après un nouvel essai`, body: `Payé. ${f.plan} a été renouvelé après votre recharge (${f.amount}).` }),
    reminder_short: (f) => ({ title: `Rechargez avant le renouvellement de ${f.plan}`, body: `${f.plan} se renouvelle ${f.whenRelative ?? ""} (${f.when}) pour ${f.amount}. Il vous manque ${f.shortBy}. Rechargez pour ne pas l'interrompre.` }),
    lapsed: (f) => ({ title: `${f.plan} : période sautée`, body: `Cette période de ${f.plan} n'a pas été payée à temps, elle a donc été sautée. Elle ne vous sera pas facturée plus tard. Prochain renouvellement : ${f.next ?? "aucun"}.` }),
    cancelled: (f) => ({ title: `${f.plan} résilié`, body: `Résilié. Plus rien ne peut être prélevé pour ${f.plan}, et c'est garanti on-chain.` }),
    ended: (f) => ({ title: `${f.plan} terminé`, body: `${f.business} a mis fin à votre abonnement ${f.plan}. Plus rien ne sera prélevé.` }),
  },
};

export function isLang(x: string | null | undefined): x is Lang {
  return !!x && (LANGS as readonly string[]).includes(x);
}

export function templateNotice(kind: NoticeKind, lang: Lang, facts: Facts) {
  const t = templates[lang][kind](facts);
  return { title: t.title.replace(/\s+/g, " ").trim(), body: t.body.replace(/\s+/g, " ").trim() };
}

/** The facts a rewrite must keep, character for character. */
export function protectedFacts(f: Facts): string[] {
  return [f.amount, f.shortBy, f.plan, f.when, f.graceEnds, f.next].filter((x): x is string => !!x);
}

export function keepsFacts(text: string, f: Facts): boolean {
  return protectedFacts(f).every((p) => text.includes(p));
}

const NoticeSchema = z.object({ title: z.string(), body: z.string() });

const SYSTEM = `You write short billing notices for Renew, a stablecoin subscription app used mostly in Nigeria and West Africa.
You are given the kind of notice, the target language, a draft, and the facts.
Rewrite the draft so it reads naturally to a native speaker of the target language: warm, plain, no jargon, no blame.
Rules:
- Copy every value in "protected" exactly as given (same digits, symbols, spelling). Never convert, round, translate or reformat them.
- Do not add facts, promises, links, amounts or dates that are not in the input.
- Title: at most 8 words. Body: at most 2 short sentences.`;

/** Free model on Cloudflare Workers AI (10,000 neurons a day at no cost; a notice uses about 100). */
export const FREE_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

type Written = { title: string; body: string; writtenBy: "template" | "claude" | "llama" };

/** Shared guard: an AI rewrite is used only if it is short and keeps every protected fact. */
function accept(out: { title?: unknown; body?: unknown } | null | undefined, facts: Facts): { title: string; body: string } | null {
  if (!out || typeof out.title !== "string" || typeof out.body !== "string") return null;
  const title = out.title.trim();
  const body = out.body.trim();
  if (!title || !body || title.length > 80 || body.length > 400 || !keepsFacts(`${title} ${body}`, facts)) return null;
  return { title, body };
}

function userPrompt(kind: NoticeKind, lang: Lang, facts: Facts, draft: { title: string; body: string }) {
  return JSON.stringify({ kind, language: LANG_NAMES[lang], draft, facts, protected: protectedFacts(facts) });
}

/**
 * AI rewrite with a hard fallback. Claude is used when an API key is set; otherwise the free
 * Workers AI model. If the call fails, the output is not valid, or any protected fact is missing,
 * the template is used. Amounts and dates always come from the chain, never from the model.
 */
export async function writeNotice(
  kind: NoticeKind,
  lang: Lang,
  facts: Facts,
  opts: { apiKey?: string; model?: string; ai?: Ai },
): Promise<Written> {
  const draft = templateNotice(kind, lang, facts);
  // English templates are already final; the model is only worth calling for other languages.
  if (lang === "en") return { ...draft, writtenBy: "template" };
  if (opts.apiKey) {
    try {
      const client = new Anthropic({ apiKey: opts.apiKey, maxRetries: 1, timeout: 20_000 });
      const response = await client.messages.parse({
        model: opts.model ?? "claude-opus-5-5",
        max_tokens: 1024,
        output_config: { effort: "low", format: zodOutputFormat(NoticeSchema) },
        system: SYSTEM,
        messages: [{ role: "user", content: userPrompt(kind, lang, facts, draft) }],
      });
      const ok = response.stop_reason === "end_turn" ? accept(response.parsed_output, facts) : null;
      if (ok) return { ...ok, writtenBy: "claude" };
    } catch (e) {
      if (e instanceof Anthropic.APIError) console.warn(`claude notice failed: ${e.status} ${e.message}`);
      else console.warn("claude notice failed", e);
    }
    return { ...draft, writtenBy: "template" };
  }
  if (opts.ai) {
    try {
      const res = (await opts.ai.run(FREE_MODEL as Parameters<Ai["run"]>[0], {
        messages: [
          { role: "system", content: `${SYSTEM}\nReply with JSON only: {"title": string, "body": string}.` },
          { role: "user", content: userPrompt(kind, lang, facts, draft) },
        ],
        max_tokens: 300,
        temperature: 0.3,
        response_format: {
          type: "json_schema",
          json_schema: { type: "object", properties: { title: { type: "string" }, body: { type: "string" } }, required: ["title", "body"] },
        },
      } as never)) as { response?: unknown };
      const raw = res?.response;
      const parsed = typeof raw === "string" ? safeJson(raw) : (raw as { title?: unknown; body?: unknown } | undefined);
      const ok = accept(parsed, facts);
      if (ok) return { ...ok, writtenBy: "llama" };
    } catch (e) {
      console.warn("workers ai notice failed", e);
    }
  }
  return { ...draft, writtenBy: "template" };
}

function safeJson(s: string): { title?: unknown; body?: unknown } | null {
  try {
    return JSON.parse(s.slice(s.indexOf("{"), s.lastIndexOf("}") + 1));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Formatting helpers for facts
// ---------------------------------------------------------------------------------------------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "8 Dec, 14:03 UTC" (fixed format so facts survive rewrites and match across languages). */
export function fmtTime(ts: number): string {
  const d = new Date(ts * 1000);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${hh}:${mm} UTC`;
}

const REL: Record<Lang, (n: number, unit: "minute" | "hour" | "day") => string> = {
  en: (n, u) => `in ${n} ${u}${n === 1 ? "" : "s"}`,
  pcm: (n, u) => `inside ${n} ${u}${n === 1 ? "" : "s"}`,
  yo: (n, u) => `ní ${u === "minute" ? "ìṣẹ́jú" : u === "hour" ? "wákàtí" : "ọjọ́"} ${n}`,
  ha: (n, u) => `cikin ${u === "minute" ? "minti" : u === "hour" ? "awa" : "kwana"} ${n}`,
  fr: (n, u) => `dans ${n} ${u === "minute" ? "minute" : u === "hour" ? "heure" : "jour"}${n === 1 ? "" : "s"}`,
};

export function fmtRelative(seconds: number, lang: Lang): string {
  const s = Math.max(0, seconds);
  if (s < 3600) return REL[lang](Math.max(1, Math.round(s / 60)), "minute");
  if (s < 86400) return REL[lang](Math.round(s / 3600), "hour");
  return REL[lang](Math.round(s / 86400), "day");
}
