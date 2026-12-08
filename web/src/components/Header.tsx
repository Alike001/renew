"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "./Icons";

const links = [
  { href: "/try", label: "Try it live", cls: "try" },
  { href: "/me", label: "My subscriptions" },
  { href: "/merchant", label: "For business" },
  { href: "/agents", label: "Agents" },
  { href: "/demo/writer", label: "Demo app" },
  { href: "/docs", label: "Docs" },
];

export function Header() {
  const pathname = usePathname();
  return (
    <header className="topbar">
      <div className="shell">
        <Link href="/" className="brand" aria-label="Renew home">
          <Logo size={26} />
          Renew
        </Link>
        <nav className="nav" aria-label="Main">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className={l.cls} aria-current={pathname.startsWith(l.href) ? "page" : undefined}>
              {l.label}
            </Link>
          ))}
        </nav>
        <ConnectButton showBalance={false} chainStatus="icon" accountStatus={{ smallScreen: "avatar", largeScreen: "address" }} label="Connect wallet" />
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <div className="shell">
        <span>Renew · stablecoin subscriptions on QDay Aevum testnet · test tokens only</span>
        <span>
          <a href="/docs">Docs</a> · <a href="/docs#security">Security</a> · Based on Aevum Starter Kit (MIT, PQA Labs)
        </span>
      </div>
    </footer>
  );
}
