"use client";

import { Page, PageHeader } from "@/components/ui/page";
import { AboutSection } from "./about";
import { AppearanceSection } from "./appearance";
import { ConnectionSection } from "./connection";
import { DataSection } from "./data";
import { ExtensionSection } from "./extension";
import { GeneralSection } from "./general";
import { QuotesSection } from "./quotes";
import { SecuritySection } from "./security";
import { goToSection } from "./parts";
import { DevicesSection } from "./devices";
import { SkySection } from "./sky";
import { TokensSection } from "./tokens";

const SECTIONS = [
  ["devices", "Devices"],
  ["sky", "Sky"],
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

export function Settings({ notifications }: { notifications?: React.ReactNode }) {
  return (
    <Page>
      <PageHeader title="Settings" />
      <nav
        aria-label="Settings sections"
        className="sp-chips no-scrollbar mb-6 flex gap-2 md:flex-wrap overflow-x-auto overflow-y-hidden py-1"
      >
        {SECTIONS.filter(([id]) => id !== "notifications" || notifications).map(([id, label]) => (
          <a
            key={id}
            href={`#${id}`}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey) return;
              e.preventDefault();
              goToSection(id);
            }}
            className="soft flex h-9 shrink-0 items-center rounded-chip px-3 text-[14px] font-medium text-fg-2 hover:text-fg"
          >
            {label}
          </a>
        ))}
      </nav>
      <div className="flex flex-col gap-9">
        <div className="grid grid-cols-1 gap-x-4 gap-y-9 md:grid-cols-2">
          <DevicesSection />
          <SkySection />
        </div>
        <GeneralSection />
        <AppearanceSection />
        <QuotesSection />
        {notifications}
        <SecuritySection />
        <ExtensionSection />
        <TokensSection />
        <ConnectionSection />
        <DataSection />
        <AboutSection />
      </div>
    </Page>
  );
}
