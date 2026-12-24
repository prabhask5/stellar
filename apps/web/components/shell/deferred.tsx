"use client";

import { type ComponentType, useEffect, useState } from "react";
import { whenIdle } from "@/lib/client/idle";

/**
 * Parts of the shell that nothing on screen waits for (the offline pill, the pressed-state
 * listener) are fetched once the browser is idle, so they cost the first paint nothing.
 */
export function Deferred({
  load,
  soon = false,
}: {
  load: () => Promise<ComponentType>;
  /** Right after the first frame instead of when idle: it is part of how that frame goes on. */
  soon?: boolean;
}) {
  const [Component, setComponent] = useState<ComponentType | null>(null);
  useEffect(() => {
    const fetchIt = () => {
      void load()
        .then((c) => setComponent(() => c))
        .catch(() => {});
    };
    if (!soon) return whenIdle(fetchIt, 1500);
    const frame = requestAnimationFrame(() => requestAnimationFrame(fetchIt));
    return () => cancelAnimationFrame(frame);
  }, [load, soon]);
  return Component ? <Component /> : null;
}
