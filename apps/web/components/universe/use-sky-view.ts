"use client";

import { type CosmicEvent, emitCosmic } from "@stellar/universe/bus";
import { type PageView, viewAt } from "@stellar/universe/modes";
import { getUniverseState, setUniverseState } from "@stellar/universe/state";
import { useEffect } from "react";
import { isWide } from "@/lib/client/wide";

/** `step`: how far one has come on this screen, from 0 to 1. */
type Place = (phone: boolean, step: number) => PageView;

/** The passcode's window stands in the middle of the galaxy. With every digit you are a step closer. */
const LOCK: Place = (phone, step) =>
  viewAt("home", 0.5, 0.5, {
    ms: step > 0 ? 520 : 1400,
    fill: (phone ? 1.75 : 1.15) * (1 + step * 0.32),
    pitch: 0.62,
    exposure: 1,
  });
/** Setup looks at the galaxy from further out, and comes closer once there is a database. */
const FAR: Place = () => viewAt("group", 0.5, 0.09, { ms: 1600, fill: 0.36, exposure: 0.9 });
const NEARER: Place = (phone) =>
  viewAt("home", 0.5, phone ? 0.34 : 0.41, { ms: 1800, fill: phone ? 1.22 : 0.9, exposure: 0.85 });

export const SKY = { lock: LOCK, far: FAR, nearer: NEARER };

/** Puts the sky behind a screen that is not one of the app's pages, for as long as it shows. */
export function useSkyView(place: Place, step = 0): void {
  useEffect(() => {
    setUniverseState({ active: true, view: place(!isWide(), step) });
  }, [place, step]);
  useEffect(
    () => () => {
      // The next screen may already have asked for a view of its own.
      if (getUniverseState().view?.framing === place(!isWide(), 0).framing)
        setUniverseState({ view: null });
    },
    [place],
  );
}

/** What happens in a galaxy that is only looked at: small things, one after the other. */
const LIFE: readonly CosmicEvent[] = [
  { type: "task_created", id: "life" },
  { type: "routine_checked", id: "life" },
  { type: "goal_progress", id: "life", amount: 0.4 },
  { type: "task_completed", id: "life" },
  { type: "focus_break" },
  { type: "overdue_postponed", count: 3 },
  { type: "changed", id: "life" },
];
const LIFE_MS = 2600;

/** Keeps the galaxy busy while nobody does anything in it. */
export function useSkyLife(): void {
  useEffect(() => {
    let i = 0;
    const next = () => {
      if (!document.hidden) emitCosmic(LIFE[i++ % LIFE.length] as CosmicEvent);
    };
    const first = setTimeout(next, 900);
    const timer = setInterval(next, LIFE_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
}
