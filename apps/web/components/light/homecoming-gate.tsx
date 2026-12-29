"use client";

import { type ComponentType, useCallback, useEffect, useState } from "react";
import { usePath } from "@/lib/client/path";
import { calm } from "@/lib/client/motion";
import { useSync } from "@/lib/client/sync-store";

/**
 * Nothing is stored on this device, because it is new or was cleared: the flight home is fetched
 * and flown. It is flown again whenever a device begins with nothing, and never otherwise.
 */
export function HomecomingGate() {
  const fresh = useSync((s) => s.fresh);
  const pathname = usePath();
  const [Flight, setFlight] = useState<ComponentType<{ onDone: () => void }> | null>(null);
  useEffect(() => {
    if (!fresh || pathname !== "/" || calm()) return;
    void import("./homecoming").then((m) => setFlight(() => m.Homecoming)).catch(() => {});
    // Decided once, for the page the app opened on.
  }, [fresh]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = useCallback(() => setFlight(null), []);
  // Whoever has gone on to another page is home already.
  return Flight && pathname === "/" ? <Flight onDone={done} /> : null;
}
