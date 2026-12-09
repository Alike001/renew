"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { repoUrl } from "@/lib/env";
import { GitHubIcon, Logo } from "./Icons";

const links = [
  { href: "/try", label: "Try it free", cls: "try" },
  { href: "/me", label: "My cards" },
  { href: "/merchant", label: "For business" },
  { href: "/agents", label: "AI agents" },
  { href: "/proof", label: "Proof" },
  { href: "/docs", label: "Docs" },
];

export function Header() {
  const pathname = usePathname();
  const onNight = pathname === "/";
  return (
    <header className={`topbar${onNight ? " on-night" : ""}`}>
      <div className="shell">
        <Link href="/" className="brand" aria-label="Renew home">
          <Logo size={28} />
          Renew
        </Link>
        <nav className="nav" aria-label="Main">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className={l.cls} aria-current={pathname.startsWith(l.href) ? "page" : undefined}>
              {l.label}
            </Link>
          ))}
        </nav>
        <a className="gh" href={repoUrl} target="_blank" rel="noreferrer" aria-label="Renew on GitHub"><GitHubIcon /></a>
        <ConnectButton showBalance={false} chainStatus="icon" accountStatus={{ smallScreen: "avatar", largeScreen: "address" }} label="Connect wallet" />
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <div className="shell">
        <div className="cols">
          <div>
            <Link href="/" className="brand"><Logo size={26} /> Renew</Link>
            <p style={{ maxWidth: 300 }}>A card on file for stablecoins. Subscriptions that renew by themselves, warn you first, and stop the moment you say so. Enforced on QDay Aevum.</p>
          </div>
          <div>
            <h4>Use</h4>
            <Link href="/try">Try it free, no wallet</Link>
            <Link href="/me">My Renew cards</Link>
            <Link href="/demo/writer">Quill, a demo app</Link>
          </div>
          <div>
            <h4>Build</h4>
            <Link href="/merchant">Business dashboard</Link>
            <Link href="/agents">AI agents and MCP</Link>
            <Link href="/docs">API, webhooks, button</Link>
          </div>
          <div>
            <h4>Check it</h4>
            <Link href="/proof">Every transaction</Link>
            <Link href="/docs#security">What the contract promises</Link>
            <a href={repoUrl} target="_blank" rel="noreferrer">Source on GitHub</a>
          </div>
        </div>
        <div className="base">
          <span>QDay Aevum testnet · tUSD8 test tokens only · not audited</span>
          <span>MIT · Based on the Aevum Starter Kit (MIT, PQA Labs)</span>
        </div>
      </div>
    </footer>
  );
}
