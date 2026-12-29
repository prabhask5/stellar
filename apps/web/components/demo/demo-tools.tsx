"use client";

import { type ComponentType, useEffect, useState } from "react";
import { useDemo } from "@/lib/client/path";

/** The demo's own controls, over everything. They are fetched with the demo, and never by the app. */
export function DemoTools() {
  const demo = useDemo();
  const [Slip, setSlip] = useState<ComponentType | null>(null);
  useEffect(() => {
    if (demo) void import("./slip").then((m) => setSlip(() => m.DemoSlip));
  }, [demo]);
  return demo && Slip ? <Slip /> : null;
}
