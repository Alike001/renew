import { connectorsForWallets } from "@rainbow-me/rainbowkit";
import { coinbaseWallet, injectedWallet, metaMaskWallet, okxWallet, rabbyWallet, trustWallet, walletConnectWallet } from "@rainbow-me/rainbowkit/wallets";
import { createConfig, http } from "wagmi";
import { chain, walletConnectProjectId } from "./env";

/**
 * Wallets that are installed announce themselves (EIP-6963) and are listed under "Installed" automatically.
 * With a WalletConnect project id we also list the popular wallets and a QR code for phone wallets;
 * without one, only wallets that need no WalletConnect relay are offered.
 */
const connectors = connectorsForWallets(
  walletConnectProjectId
    ? [
        { groupName: "Popular", wallets: [metaMaskWallet, rabbyWallet, coinbaseWallet, walletConnectWallet] },
        { groupName: "More", wallets: [okxWallet, trustWallet, injectedWallet] },
      ]
    : [{ groupName: "Other wallets", wallets: [injectedWallet, coinbaseWallet] }],
  { appName: "Renew", projectId: walletConnectProjectId ?? "not-set" },
);

export const wagmiConfig = createConfig({
  chains: [chain],
  connectors,
  multiInjectedProviderDiscovery: true,
  transports: { [chain.id]: http() },
  ssr: true,
});
