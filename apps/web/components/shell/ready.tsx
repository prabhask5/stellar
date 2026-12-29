"use client";

import { useLayoutEffect } from "react";

/** The whole app is here: whatever was shown while it came goes (lib/opening-script.ts). */
export function Ready() {
  useLayoutEffect(() => {
    document.documentElement.dataset.ready = "";
  }, []);
  return null;
}
