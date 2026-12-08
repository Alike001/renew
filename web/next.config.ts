import type { NextConfig } from "next";

/** The Renew API (Cloudflare Worker in production, `pnpm --filter @renew/services start:node` locally). */
const API = (process.env.RENEW_API_URL ?? "http://localhost:8798").replace(/\/+$/, "");

const config: NextConfig = {
  // The shared config package ships TypeScript source.
  transpilePackages: ["@aevum-kit/aevum"],
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API}/:path*` }];
  },
};

export default config;
