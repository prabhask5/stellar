"use client";

import { usePathname } from "next/navigation";
import { type ComponentType, useCallback, useEffect, useState } from "react";
import { calm } from "@/lib/client/motion";
import { useSync } from "@/lib/client/sync-store";

const KEY = "sp-been-home";

/** Nothing stored on this device, and never was: the flight home is fetched and flown once. */
export function HomecomingGate() {
  const fresh = useSync((s) => s.fresh);
  const pathname = usePathname();
  const [Flight, setFlight] = useState<ComponentType<{ onDone: () => void }> | null>(null);
  useEffect(() => {
    if (!fresh) return;
    try {
      if (localStorage.getItem(KEY)) return;
      localStorage.setItem(KEY, "1");
    } catch {
      return; // without storage it would be flown every time
    }
    if (pathname !== "/" || calm()) return;
    void import("./homecoming").then((m) => setFlight(() => m.Homecoming)).catch(() => {});
    // Decided once, for the page the app opened on.
  }, [fresh]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = useCallback(() => setFlight(null), []);
  return Flight ? <Flight onDone={done} /> : null;
}
