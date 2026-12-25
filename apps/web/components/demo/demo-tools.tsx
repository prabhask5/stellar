"use client";

import { type ComponentType, useEffect, useState } from "react";
import { useDemo } from "@/lib/client/path";

/**
 * What the demo has on top of the app: the reminder that this is sample data, with the way
 * out, and every screen and moment of the app by name. Fetched only there.
 */
export function DemoTools() {
  const demo = useDemo();
  const [Director, setDirector] = useState<ComponentType | null>(null);
  useEffect(() => {
    if (demo) void import("./director").then((m) => setDirector(() => m.Director)).catch(() => {});
  }, [demo]);
  return demo && Director ? <Director /> : null;
}
