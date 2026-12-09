import type { Metadata } from "next";
import { IBM_Plex_Mono, Schibsted_Grotesk } from "next/font/google";
import type { ReactNode } from "react";
import { Footer, Header } from "@/components/Header";
import { Providers } from "./providers";
import "./globals.css";

const schibsted = Schibsted_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], variable: "--font-schibsted", display: "swap" });
const plex = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-plex", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL("https://renew.iamalikex.tech"),
  title: { default: "Renew: subscriptions in stablecoins", template: "%s · Renew" },
  description: "Your naira card got declined. Your subscription doesn't have to. Pay for subscriptions with the stablecoin dollars you already hold: Renew renews by itself, warns you first, cancels in one tap, and can never take more than you agreed. On QDay Aevum.",
  openGraph: {
    title: "Renew: subscriptions in stablecoins",
    description: "A card on file for stablecoins. Renews by itself, cancels in one tap, enforced on chain. Built on QDay Aevum.",
    url: "https://renew.iamalikex.tech",
    siteName: "Renew",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${schibsted.variable} ${plex.variable}`}>
      <body>
        <Providers>
          <Header />
          {children}
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
