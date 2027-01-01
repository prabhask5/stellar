import { isWide as isWidePage } from "@/lib/client/wide";

/** A phone on its side asks to be turned, and a journey waits for that: see `SIDE` in player.ts. */
export const SIDE =
  "(orientation: landscape) and (min-width: 540px) and (max-height: 500px) and (pointer: coarse)";

/** Which version of a journey is played. On its side a phone has a computer's layout, unseen, and its own journeys. */
export const isWide = (): boolean => !matchMedia(SIDE).matches && isWidePage();
