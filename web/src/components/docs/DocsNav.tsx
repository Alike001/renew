"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export const DOCS = [
  ["/docs", "Start here"],
  ["/docs/how-it-works", "How it works"],
  ["/docs/payments", "Take payments"],
  ["/docs/webhooks", "Webhooks"],
  ["/docs/api", "REST API"],
  ["/docs/agents", "Agents and MCP"],
  ["/docs/notices", "Notices and Telegram"],
  ["/docs/security", "Security model"],
  ["/docs/addresses", "Addresses"],
] as const;

export function DocsNav() {
  const path = usePathname();
  return (
    <nav className="docs-nav" aria-label="Docs">
      {DOCS.map(([href, label]) => (
        <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>{label}</Link>
      ))}
    </nav>
  );
}

export function DocsPager() {
  const path = usePathname();
  const i = DOCS.findIndex(([h]) => h === path);
  const prev = i > 0 ? DOCS[i - 1] : null;
  const next = i >= 0 && i < DOCS.length - 1 ? DOCS[i + 1] : null;
  return (
    <div className="docs-pager">
      {prev ? <Link href={prev[0]}><small>Previous</small>{prev[1]}</Link> : <span />}
      {next ? <Link href={next[0]} className="next"><small>Next</small>{next[1]}</Link> : <span />}
    </div>
  );
}
