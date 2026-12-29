"use client";

import type { ReactNode } from "react";
import { HomecomingGate } from "@/components/light/homecoming-gate";
import { Stage } from "@/components/light/stage";
import { UniverseBridge } from "@/components/universe/universe-bridge";
import { Take } from "@/components/demo/take";
import { AppLock } from "./app-lock";
import { CommandBar } from "./command-bar";
import { Deferred } from "./deferred";
import { SideNav, TabBar } from "./nav";
import { Providers } from "./providers";
import { ZoneGate } from "./zone-gate";

// Not needed to paint or to take the first tap: fetched when the browser is idle.
const loadDataStatus = () => import("./data-status").then((m) => m.DataStatus);
// Messages and questions follow something the owner did, never the first paint.
const loadMessages = () => import("./messages").then((m) => m.Messages);
const loadAsking = () => import("@/components/ui/asking").then((m) => m.Asking);
const loadShortcuts = () => import("./shortcuts").then((m) => m.Shortcuts);
// Keeps the timer honest on every page; it pulls in the timer state machine, which only
// the Focus page needs at first paint.
const loadFocusTicker = () => import("./focus-ticker").then((m) => m.FocusTicker);
// Lit glass, sparks, pages that arrive, and the great events that ask the page to step aside.
const loadLighting = () => import("@/components/light/lighting").then((m) => m.Lighting);

/** Everything around a signed-in page: data providers, navigation, messages, ⌘K, shortcuts, lock. */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <Providers>
      <SideNav />
      <Stage>
        <Take>
          <ZoneGate>{children}</ZoneGate>
        </Take>
      </Stage>
      <TabBar />
      <Deferred load={loadLighting} soon />
      <Deferred load={loadDataStatus} />
      <Deferred load={loadMessages} />
      <Deferred load={loadAsking} />
      <CommandBar />
      <Deferred load={loadShortcuts} />
      <Deferred load={loadFocusTicker} />
      <AppLock />
      <UniverseBridge />
      <HomecomingGate />
    </Providers>
  );
}
