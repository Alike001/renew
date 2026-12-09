import createMDX from "@next/mdx";
import type { NextConfig } from "next";

/** The Renew API (Cloudflare Worker in production, `pnpm --filter @renew/services start:node` locally). */
const API = (process.env.RENEW_API_URL ?? "http://localhost:8798").replace(/\/+$/, "");

const config: NextConfig = {
  // Docs pages are written in MDX (src/app/docs/**/page.mdx).
  pageExtensions: ["ts", "tsx", "md", "mdx"],
  // The shared config package ships TypeScript source.
  transpilePackages: ["@aevum-kit/aevum"],
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API}/:path*` }];
  },
};

// Plugins are named as strings so Turbopack can load them (GitHub tables in the docs).
export default createMDX({ options: { remarkPlugins: [["remark-gfm"]] } })(config);
