"use client";

import { useIsRestoring } from "@tanstack/react-query";
import { type ComponentType, useCallback, useEffect, useLayoutEffect, useState } from "react";
import { usePath } from "@/lib/client/path";
import { calm } from "@/lib/client/motion";
import { readMeta } from "@/lib/client/session";
import { useSync } from "@/lib/client/sync-store";

/**
 * Nothing is stored on this device, because it is new or was cleared: the flight home is fetched
 * and flown. It is flown again whenever a device begins with nothing, and never otherwise.
 */
export function HomecomingGate() {
  const fresh = useSync((s) => s.fresh);
  const pathname = usePath();
  const [Flight, setFlight] = useState<ComponentType<{ onDone: () => void }> | null>(null);
  // Nobody has signed in on this device before: whether it has something is about to be known.
  const looking = useIsRestoring();
  useLayoutEffect(() => {
    const { dataset } = document.documentElement;
    if (looking && !readMeta() && pathname === "/" && !calm()) dataset.away = "";
    else if (!looking && !fresh) delete dataset.away;
  }, [looking]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!fresh || pathname !== "/" || calm()) return;
    // The page is away from the start: it is not seen before the flight it comes at the end of.
    document.documentElement.dataset.away = "";
    void import("./homecoming")
      .then((m) => setFlight(() => m.Homecoming))
      .catch(() => delete document.documentElement.dataset.away);
    // Decided once, for the page the app opened on.
  }, [fresh]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (pathname !== "/") delete document.documentElement.dataset.away;
  }, [pathname]);
  const done = useCallback(() => setFlight(null), []);
  // Whoever has gone on to another page is home already.
  return Flight && pathname === "/" ? <Flight onDone={done} /> : null;
}
