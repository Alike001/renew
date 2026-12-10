"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { isAddress, type Address } from "viem";
import { useAccount } from "wagmi";
import { useApi, useConfig, type Plan } from "@/lib/api";
import { short, when } from "@/lib/format";
import { Code } from "@/components/ui";

interface Access {
  access: boolean;
  status: string;
  subscriptionId: number | null;
  paidUntil: number | null;
}

const TEMPLATES: { name: string; body: string }[] = [
  { name: "Polite payment reminder", body: "Hello {name},\n\nThis is a friendly reminder that invoice {ref} for {amount} is due on {date}. You can pay any time before then. Thank you for your business.\n\nBest regards," },
  { name: "Cover letter opener", body: "Dear {name},\n\nI'm writing to apply for the {role} position. Over the last {years} years I have {achievement}, and I'd love to bring that experience to your team." },
  { name: "Client update", body: "Hi {name},\n\nQuick update on {project}: {done} is finished, {next} starts this week, and we're on track for {date}. Nothing is needed from you right now." },
  { name: "Price change notice", body: "Hello {name},\n\nFrom {date}, {plan} will cost {amount} per month. Nothing changes for you until then, and you can cancel any time before." },
];

export default function Writer() {
  const { address } = useAccount();
  const { data: cfg } = useConfig();
  const [viewing, setViewing] = useState<Address | null>(null);
  useEffect(() => {
    const a = new URLSearchParams(window.location.search).get("address");
    if (a && isAddress(a)) setViewing(a);
  }, []);
  const who = viewing ?? address;
  const plan = cfg?.demo.livePlan ?? 1;
  const planInfo = useApi<{ plan: Plan }>(cfg ? `/v1/plans/${plan}` : null);
  const access = useApi<Access>(who ? `/v1/access?plan=${plan}&subscriber=${who}` : null, { refetchMs: 5000 });
  const pro = !!access.data?.access;

  const [text, setText] = useState("Paste or write something here.\n\nQuill counts words for everyone. Pro unlocks templates, find & fill, and export.");
  const words = useMemo(() => (text.trim() ? text.trim().split(/\s+/).length : 0), [text]);
  const [fields, setFields] = useState<Record<string, string>>({});
  const blanks = useMemo(() => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))], [text]);

  const fill = () => setText((t) => t.replace(/\{(\w+)\}/g, (m, k: string) => fields[k] || m));
  const exportTxt = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "quill-draft.txt" });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="shell">
      <section className="stack" style={{ maxWidth: 760 }}>
        <span className="eyebrow">Demo business · a real integration</span>
        <h1 style={{ fontSize: "clamp(30px,4vw,44px)" }}>Quill, a small writing tool that takes Renew.</h1>
        <p className="lead">
          Quill&apos;s Pro features are on only while your Renew subscription is paid. Subscribe and they unlock. Cancel and they lock within seconds. Quill asks Renew one question:
          is this wallet paid up?
        </p>
      </section>

      <div className="split">
        <div className="writer">
          <div className="bar">
            <strong>Quill</strong>
            <div className="row" style={{ gap: 8 }}>
              {pro ? <span className="pill good">Pro · paid through Renew</span> : <span className="pill slate">Free</span>}
              <span className="small muted">{words} words · {Math.max(1, Math.round(words / 230))} min read</span>
            </div>
          </div>
          <div className="body">
            <textarea className="input" style={{ minHeight: 220, fontFamily: "var(--font-body)", fontSize: 15 }} value={text} onChange={(e) => setText(e.target.value)} aria-label="Draft" />
            <div className={`locked-overlay${pro ? "" : " on"}`}>
              <div className="content stack">
                <div className="stack" style={{ gap: 8 }}>
                  <strong className="small">Templates (Pro)</strong>
                  <div className="row">
                    {TEMPLATES.map((t) => <button key={t.name} className="btn sm" onClick={() => setText(t.body)}>{t.name}</button>)}
                  </div>
                </div>
                {blanks.length ? (
                  <div className="stack" style={{ gap: 8 }}>
                    <strong className="small">Fill in the blanks (Pro)</strong>
                    <div className="grid-3" style={{ gap: 8 }}>
                      {blanks.map((b) => (
                        <input key={b} className="input" placeholder={b} value={fields[b] ?? ""} onChange={(e) => setFields((f) => ({ ...f, [b]: e.target.value }))} />
                      ))}
                    </div>
                    <button className="btn sm primary" onClick={fill}>Fill</button>
                  </div>
                ) : null}
                <div className="row"><button className="btn sm" onClick={exportTxt}>Export .txt (Pro)</button></div>
              </div>
              {!pro ? (
                <div className="gate">
                  <div className="card stack center" style={{ maxWidth: 340 }}>
                    <strong>Quill Pro: 0.10 tUSD8 every 3 minutes</strong>
                    <span className="small muted">(a real plan, sped up so you can watch it renew)</span>
                    {planInfo.data && !planInfo.data.plan.active ? (
                      <span className="small muted">Quill has paused this plan for now, so it isn&apos;t taking new subscribers. Try again soon.</span>
                    ) : who ? (
                      <Link className="btn primary" href={`/pay/${plan}?return=/demo/writer`}>Subscribe with Renew</Link>
                    ) : (
                      <ConnectButton.Custom>{({ openConnectModal }) => <button className="btn primary" onClick={openConnectModal}>Connect wallet</button>}</ConnectButton.Custom>
                    )}
                    {access.data && access.data.status !== "None" ? <span className="small muted">Your last subscription is {access.data.status.toLowerCase()}.</span> : null}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <aside className="stack">
          <div className="card stack">
            <h3>What Quill sees</h3>
            {who ? (
              <dl className="kv">
                <dt>Wallet</dt><dd className="mono">{short(who)}</dd>
                <dt>Renew says</dt><dd>{access.data ? (pro ? "paid up" : "not paid") : "…"}</dd>
                <dt>Status</dt><dd>{access.data?.status ?? "…"}</dd>
                <dt>Paid until</dt><dd>{access.data?.paidUntil ? when(access.data.paidUntil, true) : "—"}</dd>
                <dt>Subscription</dt><dd>{access.data?.subscriptionId ? <Link href={`/me?address=${who}`}>#{access.data.subscriptionId}</Link> : "—"}</dd>
              </dl>
            ) : (
              <p className="small muted">Connect a wallet, or <a href="/demo/writer?address=0x5Cc0f945C90F7B3aAC0Db856622469766B918150">view as the demo subscriber</a>.</p>
            )}
          </div>
          <div className="card stack">
            <h3>The whole integration</h3>
            <Code>{`const r = await fetch(
  "/api/v1/access?plan=${plan}&subscriber=" + wallet
).then((r) => r.json());
setPro(r.access);`}</Code>
            <p className="small muted">For a server, use the signed webhooks instead: <code>charge.succeeded</code> turns Pro on, <code>subscription.cancelled</code> and <code>subscription.lapsed</code> turn it off.</p>
          </div>
        </aside>
      </div>
    </main>
  );
}
