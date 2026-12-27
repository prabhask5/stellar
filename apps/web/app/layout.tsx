import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { DemoTools } from "@/components/demo/demo-tools";
import { ManifestLink } from "@/components/shell/manifest-link";
import { ServiceWorker } from "@/components/shell/service-worker";
import { SettledViewport } from "@/components/shell/settled-viewport";
import { TouchFeelLoader } from "@/components/shell/touch-feel-loader";
import { Starfield } from "@/components/sky/starfield";
import { UniverseHost } from "@/components/universe/universe-host";
import { installable } from "@/lib/page-metadata";
import "./globals.css";

const inter = localFont({
  // Inter, variable in weight and optical size (SIL Open Font License, see OFL.txt beside it). In the
  // repository, so a build needs no network and every build has the same glyphs.
  src: "../../../packages/ui-tokens/fonts/inter-latin.woff2",
  display: "swap",
  // The fallback for platforms without a system font this good. Apple devices (the main
  // target) never use it, so it is not preloaded for everyone.
  preload: false,
  variable: "--font-inter",
  weight: "100 900",
});

export const metadata: Metadata = {
  title: { default: "Stellar Planner", template: "%s · Stellar Planner" },
  description: "Tasks, goals, routines and focus, with a galaxy of your own behind them.",
  applicationName: "Stellar Planner",
  ...installable(false),
  formatDetection: { telephone: false, date: false, address: false, email: false },
  other: { "mobile-web-app-capable": "yes" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#070615",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The colour is inline so the very first frame is already dark: a stylesheet that arrives a
    // moment later would let the browser's white default show through on launch.
    <html
      lang="en"
      className={inter.variable}
      data-tier="auto"
      data-first=""
      style={{ backgroundColor: "#070615" }}
    >
      <body>
        <ManifestLink />
        <Starfield />
        <UniverseHost />
        <div className="sp-shell">{children}</div>
        <SettledViewport />
        <ServiceWorker />
        <TouchFeelLoader />
        <DemoTools />
      </body>
    </html>
  );
}
