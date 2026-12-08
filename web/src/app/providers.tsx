"use client";

import "@rainbow-me/rainbowkit/styles.css";
import { RainbowKitProvider, darkTheme, lightTheme } from "@rainbow-me/rainbowkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { WagmiProvider } from "wagmi";
import { chain } from "@/lib/env";
import { wagmiConfig } from "@/lib/wagmi";

const theme = { lightMode: lightTheme({ accentColor: "#0b57ff", borderRadius: "medium" }), darkMode: darkTheme({ accentColor: "#4d84ff", borderRadius: "medium" }) };

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } }));
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider initialChain={chain} locale="en-US" theme={theme} appInfo={{ appName: "Renew" }}>
          {children}
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
