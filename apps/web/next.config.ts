import path from "node:path";
import type { NextConfig } from "next";
import pkg from "./package.json" with { type: "json" };

// Next reads this file in several processes, which have to agree on it (scripts/build.mjs sets it).
const nextConfig: NextConfig = {
  output: "standalone",
  env: { STELLAR_VERSION: pkg.version, STELLAR_BUILD: process.env.STELLAR_BUILD },
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  transpilePackages: ["@stellar/shared", "@stellar/db", "@stellar/ui-tokens", "@stellar/universe"],
  serverExternalPackages: ["@node-rs/argon2", "pg", "web-push"],
  // Scripts, styles and fonts are served under /demo, for the planner's own pages as well: they
  // hold no data, and with them there the demo has everything it needs under one path.
  assetPrefix: "/demo",
  async rewrites() {
    return [
      "/universe-worker.js",
      "/lock-worker.js",
      "/opening-worker.js",
      "/sw.js",
      "/icons/:path*",
      "/splash/:path*",
      "/emoji/:path*",
      "/extension/:path*",
    ].map((path) => ({ source: `/demo${path}`, destination: path }));
  },
  poweredByHeader: false,
  reactStrictMode: true,
  typedRoutes: false,
  devIndicators: false,
  // Agent context for this repository is the root CLAUDE.md; `next dev` must not write files of its own.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Baseline hardening for every response. No Content-Security-Policy here: Next's inline
  // bootstrap scripts would need per-request nonces, which static shells cannot carry.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          // The planner is never meant to be framed by another site.
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
          },
        ],
      },
      {
        // The extension's pages, which demo mode shows in a frame of its own.
        source: "/demo/extension/pages/:path*",
        headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
      },
      {
        // Always the same name, whatever is in them: something on the way that keeps one for a
        // while (Cloudflare does, for hours) would mix an old one with a new page.
        source: "/:demo(demo)?/:file(sw.js|universe-worker.js|lock-worker.js|opening-worker.js)",
        headers: [{ key: "Cache-Control", value: "no-store" }],
      },
      {
        // The demo's own service worker looks after /demo as well as what is under it.
        source: "/demo/sw.js",
        headers: [{ key: "Service-Worker-Allowed", value: "/demo" }],
      },
    ];
  },
};

export default nextConfig;
