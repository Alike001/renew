import type { Metadata } from "next";
import { Bricolage_Grotesque, Inter, JetBrains_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { Footer, Header } from "@/components/Header";
import { Providers } from "./providers";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const bricolage = Bricolage_Grotesque({ subsets: ["latin"], weight: ["500", "600", "700", "800"], variable: "--font-bricolage", display: "swap" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-jetbrains", display: "swap" });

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
    <html lang="en" className={`${inter.variable} ${bricolage.variable} ${jetbrains.variable}`}>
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
