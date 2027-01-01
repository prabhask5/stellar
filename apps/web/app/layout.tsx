import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { DemoTools } from "@/components/demo/demo-tools";
import { ManifestLink } from "@/components/shell/manifest-link";
import { Ready } from "@/components/shell/ready";
import { ServiceWorker } from "@/components/shell/service-worker";
import { TouchFeelLoader } from "@/components/shell/touch-feel-loader";
import { Starfield } from "@/components/sky/starfield";
import { UniverseHost } from "@/components/universe/universe-host";
import { DEMO_SCRIPT } from "@/lib/client/demo";
import { LOCK_SCRIPT } from "@/lib/client/lock";
import { FIRST, LAUNCH_SCRIPT } from "@/lib/launch-script";
import { OPENING_SCRIPT } from "@/lib/opening-script";
import { UPRIGHT_SCRIPT } from "@/lib/upright-script";
import { SETTLE_SCRIPT } from "@/lib/settle-script";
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
  title: "Stellar",
  description: "Tasks, goals, routines and focus, with a galaxy of your own behind them.",
  applicationName: "Stellar",
  ...installable(false),
  formatDetection: { telephone: false, date: false, address: false, email: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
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
      // The two scripts below mark it before React is there.
      suppressHydrationWarning
    >
      <body>
        <div
          id="sp-over"
          dangerouslySetInnerHTML={{
            __html: `<i class="sp-first" aria-hidden="true" style="position:fixed;top:0;left:0;font-size:1px;color:transparent;pointer-events:none">${FIRST}</i>`,
          }}
          suppressHydrationWarning
        />
        {/* Before anything is painted: how tall it is, whether it is locked, and how it opens. What stops the keys of a
            phone on its side is first: of two that listen on the window, the first to ask hears a key first. */}
        <script
          dangerouslySetInnerHTML={{
            __html: [
              UPRIGHT_SCRIPT,
              LAUNCH_SCRIPT,
              DEMO_SCRIPT,
              SETTLE_SCRIPT,
              LOCK_SCRIPT,
              OPENING_SCRIPT,
            ].join(";"),
          }}
        />
        <Ready />
        <ManifestLink />
        <Starfield />
        <UniverseHost />
        <div className="sp-shell">{children}</div>
        <ServiceWorker />
        <TouchFeelLoader />
        <DemoTools />
      </body>
    </html>
  );
}
