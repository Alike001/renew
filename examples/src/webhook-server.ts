/**
 * A business backend that receives Renew webhooks and keeps a "who has Pro" list.
 *   RENEW_WEBHOOK_SECRET=whsec_… pnpm --filter examples webhook-server
 * Point your webhook URL (dashboard → Developers) at https://<your-host>/webhooks/renew.
 */
import crypto from "node:crypto";
import http from "node:http";

const secret = process.env.RENEW_WEBHOOK_SECRET;
if (!secret) throw new Error("Set RENEW_WEBHOOK_SECRET (shown once when you set the webhook URL).");
const pro = new Set<string>();
const seen = new Set<string>();

/** Renew-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, `${t}.${body}`)> */
function verify(raw: string, header: string | undefined): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=") as [string, string]));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const mac = crypto.createHmac("sha256", secret!).update(`${t}.${raw}`).digest("hex");
  const v1 = parts.v1 ?? "";
  return mac.length === v1.length && crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(v1));
}

http
  .createServer((req, res) => {
    if (req.method !== "POST" || req.url !== "/webhooks/renew") return res.writeHead(404).end();
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      if (!verify(raw, req.headers["renew-signature"] as string | undefined)) return res.writeHead(401).end("bad signature");
      const evt = JSON.parse(raw) as { id: string; type: string; data: { subscription?: { subscriber: string } } };
      if (seen.has(evt.id)) return res.writeHead(200).end("duplicate"); // deliveries can repeat: dedupe on id
      seen.add(evt.id);
      const who = evt.data.subscription?.subscriber;
      if (who && ["charge.succeeded", "charge.recovered", "subscription.created"].includes(evt.type)) pro.add(who);
      if (who && ["subscription.cancelled", "subscription.lapsed", "subscription.ended"].includes(evt.type)) pro.delete(who);
      console.log(evt.type, who ?? "", "· Pro users:", pro.size);
      res.writeHead(200).end("ok");
    });
  })
  .listen(Number(process.env.PORT ?? 8899), () => console.log("Listening for Renew webhooks on :", process.env.PORT ?? 8899));
