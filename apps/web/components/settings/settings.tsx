"use client";

import { useDemoState } from "@/components/shell/demo";
import { Page, PageHeader } from "@/components/ui/page";
import { AboutSection } from "./about";
import { AppearanceSection } from "./appearance";
import { ConnectionSection } from "./connection";
import { DataSection } from "./data";
import { ExtensionSection } from "./extension";
import { GeneralSection } from "./general";
import { QuotesSection } from "./quotes";
import { SecuritySection } from "./security";
import { SkySection } from "./sky";
import { TokensSection } from "./tokens";

const SECTIONS = [
  ["general", "General"],
  ["appearance", "Appearance"],
  ["quotes", "Quotes"],
  ["notifications", "Notifications"],
  ["security", "Security"],
  ["extension", "Extension"],
  ["tokens", "API tokens"],
  ["connection", "Connection"],
  ["data", "Data"],
  ["about", "About"],
] as const;

/** Sections that only make sense with a server and an owner; the demo has neither. */
const LIVE_ONLY = new Set([
  "notifications",
  "security",
  "extension",
  "tokens",
  "connection",
  "data",
  "about",
]);

export function Settings({ notifications }: { notifications?: React.ReactNode }) {
  // `null` on the first frame. The live sections ask the server for data, which the demo
  // refuses, so they wait until this is known to be a real session.
  const demoState = useDemoState();
  const demo = demoState === true;
  return (
    <Page>
      <PageHeader title="Settings" />
      <SkySection />
      <nav
        aria-label="Settings sections"
        className="no-scrollbar -mx-1 mb-5 mt-6 flex gap-2 overflow-x-auto overflow-y-hidden px-1 py-1"
      >
        {SECTIONS.filter(
          ([id]) => (id !== "notifications" || notifications) && !(demo && LIVE_ONLY.has(id)),
        ).map(([id, label]) => (
          <a
            key={id}
            href={`#${id}`}
            className="soft flex h-9 shrink-0 items-center rounded-chip px-3 text-[14px] font-medium text-fg-2 hover:text-fg"
          >
            {label}
          </a>
        ))}
      </nav>
      <div className="flex flex-col gap-9">
        <GeneralSection />
        <AppearanceSection />
        <QuotesSection />
        {demoState === false && (
          <>
            {notifications}
            <SecuritySection />
            <ExtensionSection />
            <TokensSection />
            <ConnectionSection />
            <DataSection />
            <AboutSection />
          </>
        )}
        {demo && (
          <p className="text-footnote text-fg-2">
            Notifications, security, the browser extension, the connection and data export belong to
            a real instance and are not part of the demo.
          </p>
        )}
      </div>
    </Page>
  );
}
