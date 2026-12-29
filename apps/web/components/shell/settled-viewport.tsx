"use client";

import { useSettledViewport } from "@/components/ui/use-media";

/** For every page there is: the passcode screen and the way into the demo open short as well. */
export function SettledViewport() {
  useSettledViewport();
  return null;
}
