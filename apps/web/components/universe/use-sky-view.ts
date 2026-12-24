"use client";

import { type PageView, viewAt } from "@stellar/universe/modes";
import { getUniverseState, setUniverseState } from "@stellar/universe/state";
import { useEffect } from "react";

type Place = (phone: boolean) => PageView;

const LOCK: Place = (phone) =>
  viewAt("home", 0.5, phone ? 0.11 : 0.08, {
    ms: 1400,
    fill: phone ? 1.5 : 0.95,
    exposure: 0.85,
  });
/** Setup looks at the galaxy from further out, and comes closer once there is a database. */
const FAR: Place = () => viewAt("group", 0.5, 0.09, { ms: 1600, fill: 0.36, exposure: 0.9 });
const NEARER: Place = () => viewAt("group", 0.5, 0.09, { ms: 1600, fill: 0.62, exposure: 0.9 });

export const SKY = { lock: LOCK, far: FAR, nearer: NEARER };

/** Puts the sky behind a screen that is not one of the app's pages, for as long as it shows. */
export function useSkyView(place: Place): void {
  useEffect(() => {
    const phone = window.innerWidth < 768;
    setUniverseState({ active: true, view: place(phone) });
    return () => {
      // The next screen may already have asked for a view of its own.
      if (getUniverseState().view?.framing === place(phone).framing)
        setUniverseState({ view: null });
    };
  }, [place]);
}
