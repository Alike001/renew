import { aevumFork, aevumTestnet } from "@aevum-kit/aevum";
import type { Chain } from "viem";

/** 44005 (Aevum testnet) in production; 440050 for `make fork` during local development. */
export const CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? 44005);
export const chain: Chain = CHAIN_ID === aevumFork.id ? aevumFork : aevumTestnet;
export const EXPLORER = chain.id === aevumTestnet.id ? "https://explorer-test.qday.info" : null;
export const FAUCET_URL = "https://faucet.qday.info";
export const walletConnectProjectId = process.env.NEXT_PUBLIC_WC_PROJECT_ID || undefined;
export const repoUrl = (process.env.NEXT_PUBLIC_REPO_URL?.trim() || "https://github.com/Alike001/renew").replace(/\.git$|\/+$/g, "");
/** Public API base. The app talks to it through the /api rewrite in next.config.ts. */
export const PUBLIC_API = process.env.NEXT_PUBLIC_API_URL || "https://renew.iamalikex.tech/api";
