"use client";

import { isBlockingActive } from "@stellar/shared";
import { setUniverseState } from "@stellar/universe/state";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useSkyDevices } from "@/lib/client/data/devices";
import { useFocus, useSettings } from "@/lib/client/data/hooks";
import { useLocalPref } from "@/lib/client/prefs";

/** This device draws the lightest sky, whatever the setting for all of them says. */
export const SAVE_BATTERY = "sp-save-battery";

/**
 * Tells the universe about the signed-in app: which page is showing, how richly to draw,
 * which devices there are, and whether a focus phase is on. It renders nothing; the layer
 * reads the state it writes.
 */
export function UniverseBridge() {
  const pathname = usePathname();
  const settings = useSettings();
  const [saving] = useLocalPref<"1" | "0">(SAVE_BATTERY, "0");
  const quality = saving === "1" ? "minimal" : settings?.quality_tier;
  const surroundings = settings?.sky_neighbours ?? true;
  const devices = useSkyDevices();
  const focus = useFocus()?.state;
  const focusing = Boolean(focus && isBlockingActive(focus));

  useEffect(() => {
    setUniverseState({ active: true, pathname });
  }, [pathname]);

  useEffect(() => () => setUniverseState({ active: false }), []);

  useEffect(() => {
    if (!quality) return;
    setUniverseState({ setting: quality });
    // The lightest tier also drops the interface's blur, before the renderer has loaded.
    if (quality === "minimal") document.documentElement.dataset.tier = "low";
  }, [quality]);

  useEffect(() => {
    setUniverseState({ focusing });
  }, [focusing]);

  useEffect(() => {
    setUniverseState({ surroundings });
  }, [surroundings]);

  useEffect(() => {
    setUniverseState({ devices });
  }, [devices]);

  return null;
}
