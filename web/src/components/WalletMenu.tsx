"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { erc20Abi, type Address } from "viem";
import { useDisconnect, useReadContract } from "wagmi";
import { useConfig } from "@/lib/api";
import { chain, FAUCET_URL } from "@/lib/env";
import { addrUrl, short, usd } from "@/lib/format";

/** A soft two-colour mark made from the address, so each wallet looks a little different. */
function Mark({ address, size = 22 }: { address: string; size?: number }) {
  const h = parseInt(address.slice(2, 8), 16);
  const a = h % 360;
  const b = (a + 40 + ((h >> 8) % 80)) % 360;
  return <span className="wmark" style={{ width: size, height: size, background: `linear-gradient(135deg, hsl(${a} 62% 58%), hsl(${b} 58% 42%))` }} aria-hidden />;
}

function Menu({ address, onClose }: { address: Address; onClose: () => void }) {
  const { data: cfg } = useConfig();
  const { disconnect } = useDisconnect();
  const [copied, setCopied] = useState(false);
  const balance = useReadContract({ address: cfg?.token, abi: erc20Abi, functionName: "balanceOf", args: [address], chainId: chain.id, query: { enabled: !!cfg } });
  const copy = async () => {
    await navigator.clipboard.writeText(address).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="wmenu" role="menu">
      <div className="wmenu-head">
        <Mark address={address} size={36} />
        <div className="stack" style={{ gap: 2, minWidth: 0 }}>
          <strong className="mono">{short(address)}</strong>
          <span className="tiny muted row" style={{ gap: 6 }}><i className="live-dot" /> QDay Aevum testnet</span>
        </div>
      </div>
      <div className="wmenu-bal">
        <span className="tiny muted">Balance</span>
        <span className="amount" style={{ fontSize: 22 }}>{balance.data !== undefined ? usd(balance.data) : "…"}<span className="unit">tUSD8</span></span>
        <a className="tiny" href={FAUCET_URL} target="_blank" rel="noreferrer">Get test tUSD8 from the faucet</a>
      </div>
      <div className="wmenu-links">
        <Link href="/me" onClick={onClose}>My subscriptions</Link>
        <Link href="/merchant" onClick={onClose}>My business</Link>
        <Link href="/agents" onClick={onClose}>My AI agents</Link>
      </div>
      <div className="wmenu-row">
        <button className="btn sm" onClick={copy}>{copied ? "Copied" : "Copy address"}</button>
        <a className="btn sm" href={addrUrl(address) ?? "#"} target="_blank" rel="noreferrer">On explorer</a>
      </div>
      <button className="wmenu-out" onClick={() => { disconnect(); onClose(); }}>Disconnect</button>
    </div>
  );
}

/** The wallet button in the header: connect, wrong network, or the account menu. */
export function WalletMenu() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", click);
    window.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", click); window.removeEventListener("keydown", key); };
  }, [open]);

  return (
    <ConnectButton.Custom>
      {({ account, chain: c, openConnectModal, openChainModal, mounted }) => {
        const ready = mounted;
        if (!ready) return <span className="wbtn" style={{ opacity: 0 }} aria-hidden>Connect wallet</span>;
        if (!account || !c) return <button className="wbtn connect" onClick={openConnectModal}>Connect wallet</button>;
        if (c.unsupported) return <button className="wbtn wrong" onClick={openChainModal}>Switch to QDay Aevum</button>;
        return (
          <div className="wwrap" ref={box}>
            <button className="wbtn" onClick={() => setOpen((x) => !x)} aria-expanded={open} aria-haspopup="menu">
              <Mark address={account.address} />
              <span className="mono waddr">{short(account.address)}</span>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden style={{ transform: open ? "rotate(180deg)" : undefined, transition: "transform .15s" }}><path d="m6 9 6 6 6-6" /></svg>
            </button>
            {open ? <Menu address={account.address as Address} onClose={() => setOpen(false)} /> : null}
          </div>
        );
      }}
    </ConnectButton.Custom>
  );
}
