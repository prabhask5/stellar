/**
 * What the app tells the universe, and the pointer input from the Home stage. A few plain
 * values with listeners and no imports: the app writes here from its first render, long
 * before the host (a lazy chunk) exists to read it.
 */
import type { PageView, Reach } from "./modes.ts";
import type { DeviceStar } from "./renderer/devices.ts";
import type { QualitySetting } from "./renderer/quality.ts";

export interface UniverseAppState {
  /** False while signed out: the CSS starfield is all there is. */
  active: boolean;
  pathname: string;
  setting: QualitySetting;
  /** A focus phase is running or paused. */
  focusing: boolean;
  /** How far out Home looks. */
  reach: Reach;
  /** A view that stands in for the page's own: the lock, setup, the flight home, a great event. */
  view: PageView | null;
  /** The owner's devices, this one too. */
  devices: readonly DeviceStar[];
  /** Draw what is around the galaxy. */
  surroundings: boolean;
  /**
   * The demo has the sky stand still in the middle of whatever it does. "unseen": what happens
   * meanwhile is not taken up, and it goes on where the page has it by then.
   */
  held: false | "still" | "unseen";
}

let state: UniverseAppState = {
  active: false,
  pathname: "/",
  setting: "auto",
  focusing: false,
  reach: "home",
  view: null,
  devices: [],
  surroundings: true,
  held: false,
};
const stateListeners = new Set<(s: UniverseAppState) => void>();

export function getUniverseState(): UniverseAppState {
  return state;
}

export function setUniverseState(patch: Partial<UniverseAppState>): void {
  let changed = false;
  for (const key of Object.keys(patch) as (keyof UniverseAppState)[]) {
    if (patch[key] !== undefined && patch[key] !== state[key]) changed = true;
  }
  if (!changed) return;
  state = { ...state, ...patch };
  for (const l of stateListeners) l(state);
}

export function onUniverseState(listener: (s: UniverseAppState) => void): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

/** Pointer input on the Home stage. Angles in pixels of travel; `zoom` > 1 moves closer. */
export type StageInput =
  | { type: "grab" }
  | { type: "drag"; dx: number; dy: number }
  | { type: "release" }
  | { type: "zoom"; factor: number }
  | { type: "reset" };

let inputListener: ((input: StageInput) => void) | null = null;

export function sendStageInput(input: StageInput): void {
  inputListener?.(input);
}

export function onStageInput(listener: ((input: StageInput) => void) | null): void {
  inputListener = listener;
}

/**
 * Where the sky's own lights are on screen, in parts of the viewport. The interface takes
 * its light from there. Until the galaxy is drawn it is where the starfield is brightest.
 */
export interface SkyPlace {
  x: number;
  y: number;
  /** Device id → where its star is. */
  stars: ReadonlyMap<string, { x: number; y: number }>;
  /** False while there is no galaxy to take light from or fly into. */
  drawn: boolean;
}

const place = { x: 0.62, y: 0.3, stars: new Map<string, { x: number; y: number }>(), drawn: false };
const placeListeners = new Set<() => void>();

export const skyPlace = (): SkyPlace => place;

export function onSkyPlace(listener: () => void): () => void {
  placeListeners.add(listener);
  return () => {
    placeListeners.delete(listener);
  };
}

/** `at` holds x and y of the galaxy's centre, then of each device's star in the order of `ids`. */
export function setSkyPlace(at: ArrayLike<number>, ids: readonly string[]): void {
  place.x = at[0] ?? place.x;
  place.y = at[1] ?? place.y;
  if (place.stars.size !== ids.length) place.stars.clear();
  ids.forEach((id, i) => {
    const known = place.stars.get(id);
    const x = at[2 + i * 2] ?? 0;
    const y = at[3 + i * 2] ?? 0;
    if (known) {
      known.x = x;
      known.y = y;
    } else place.stars.set(id, { x, y });
  });
  for (const l of placeListeners) l();
}

/**
 * Where the galaxy will stand when the camera has arrived. The glass takes its light from there
 * at once: following the flight would paint every card again in every frame of it.
 */
let heading: { x: number; y: number; until: number } | null = null;

export function setSkyHeading(x: number, y: number, ms: number): void {
  heading = ms > 0 ? { x, y, until: performance.now() + ms } : null;
  for (const l of placeListeners) l();
}

/** Null when the sky is where it is going. */
export function skyHeading(): { x: number; y: number; until: number } | null {
  if (heading && performance.now() >= heading.until) heading = null;
  return heading;
}

/**
 * Where the glass is, for the sky to frost what is behind it (`renderer/frost.ts`). Kept, so a
 * sky that comes later finds it.
 */
let panes: Float32Array | null = null;
let panesListener: ((panes: Float32Array) => void) | null = null;

export function setSkyPanes(next: Float32Array): void {
  panes = next;
  panesListener?.(next);
}

export function onSkyPanes(listener: ((panes: Float32Array) => void) | null): void {
  panesListener = listener;
  if (listener && panes) listener(panes);
}

export function setSkyDrawn(drawn: boolean): void {
  if (place.drawn === drawn) return;
  place.drawn = drawn;
  for (const l of placeListeners) l();
}
