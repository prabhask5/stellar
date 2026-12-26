/**
 * Where the camera stands for each page, and what the engine does. Pure rules, shared by the
 * app's layer (page → view) and the engine (state → frames).
 */
import { type Framing, type FramingName, FRAMINGS } from "./renderer/camera.ts";

/** Everything the camera needs to know about a place. */
export interface PageView extends Framing {
  framing: FramingName;
  /** Where the galaxy's centre sits, in clip space (0, 0 = the middle of the viewport). */
  shiftX: number;
  shiftY: number;
  /** Radians round the galaxy; null leaves the view turned as it is. */
  yaw: number | null;
  /** How long the way there takes. */
  ms: number;
  /** The owner may turn and zoom it, and it drifts by itself when left alone. */
  interactive: boolean;
}

/** How far out Home looks: the galaxy, its neighbours, or the whole cosmic web. */
export type Reach = "home" | "group" | "web";

/** The viewport, and on Focus the middle of the timer's ring, in parts of it. */
export interface Screen {
  width: number;
  height: number;
  /** Width of the navigation beside the page; 0 on a phone. */
  nav: number;
  ring?: { x: number; y: number };
}

type Place = "universe" | "tasks" | "goals" | "routines" | "focus" | "settings";

const PLACES: Record<string, Place> = {
  "/": "universe",
  "/tasks": "tasks",
  "/goals": "goals",
  "/routines": "routines",
  "/focus": "focus",
  "/settings": "settings",
};

/** The sky swings a little to a side of its own for every page. */
const YAW: Record<Place, number> = {
  universe: 0.6,
  tasks: 0.95,
  goals: 0.25,
  routines: 1.3,
  focus: 0.7,
  settings: 0.5,
};

/** Behind content the galaxy stands in a free spot: x and y in parts of the screen, and its size. */
type Spot = readonly [x: number, y: number, fill: number];
const SPOT: Record<Exclude<Place, "universe" | "focus">, { desk: Spot; phone: Spot }> = {
  tasks: { desk: [0.86, 0.8, 0.8], phone: [0.84, 0.1, 1.05] },
  goals: { desk: [0.72, 0.09, 0.85], phone: [0.8, 0.09, 1.05] },
  routines: { desk: [0.62, 0.93, 1], phone: [0.8, 0.09, 1.05] },
  settings: { desk: [0.6, 0.86, 1], phone: [0.8, 0.09, 1.05] },
};

export const MOVE_MS = 1200;
export const REACH_MS = 2600;

/** A framing at a spot on the screen (parts of it, from the top left). */
export function viewAt(
  framing: FramingName,
  x: number,
  y: number,
  more: Partial<Omit<PageView, "framing" | "shiftX" | "shiftY">> = {},
): PageView {
  return {
    ...FRAMINGS[framing],
    framing,
    shiftX: x * 2 - 1,
    shiftY: 1 - y * 2,
    yaw: null,
    ms: MOVE_MS,
    interactive: false,
    ...more,
  };
}

/**
 * Where the installed app begins: straight above the galaxy, which fills the screen. The launch
 * pictures are taken from here, so the still that iOS shows is the sky's own first frame.
 */
export const LAUNCH: PageView = viewAt("home", 0.5, 0.48, {
  pitch: 1.25,
  fill: 1.5,
  yaw: 0.3,
  ms: 0,
});
/** From there to where the page has it. */
export const LAUNCH_MS = 2600;

export const isPhone = (s: Screen): boolean => s.nav === 0;

/** Page → where the camera stands. */
export function viewFor(pathname: string, s: Screen, reach: Reach = "home"): PageView {
  const place = PLACES[pathname] ?? "settings";
  const phone = isPhone(s);
  const yaw = YAW[place];
  if (place === "universe") {
    const fill = {
      home: phone ? 1.22 : 0.9,
      group: phone ? 0.4 : FRAMINGS.group.fill,
      web: phone ? 0.1 : FRAMINGS.web.fill,
    }[reach];
    const x = 0.5 + s.nav / 2 / Math.max(1, s.width);
    return viewAt(reach, x, phone ? 0.34 : 0.41, { fill, yaw, interactive: true });
  }
  if (place === "focus")
    return viewAt("focus", s.ring?.x ?? 0.5, s.ring?.y ?? 0.4, {
      fill: phone ? 1.9 : 1.02,
      exposure: 0.8,
      pitch: 0.34,
      yaw,
    });
  const [x, y, fill] = SPOT[place][phone ? "phone" : "desk"];
  return viewAt("page", x, y, { fill, pitch: 0.42, exposure: 0.95, yaw });
}

/**
 * How much of a page's scroll the galaxy takes part in. Behind content it rises with the page,
 * slower than what is written on it; around the timer it stays with the timer. On Home it is held
 * by hand and stands still.
 */
export const scrollShare = (view: PageView): number =>
  view.framing === "page" ? 0.7 : view.framing === "focus" ? 1 : 0;

/**
 * What the engine is doing:
 *   live    the galaxy is redrawn every frame
 *   still   nothing moves by itself: one drawn frame, and no frame is requested
 *   waking  a still sky while an event plays: the cached galaxy plus the event's glow
 *   hidden  the tab or the installed app is in the background: no frames at all
 */
export type RunState = "live" | "waking" | "still" | "hidden";

export interface RunInput {
  visible: boolean;
  /** Reduced motion, or a device that cannot afford motion. */
  still: boolean;
  /** An event is playing or about to. */
  playing: boolean;
}

export function runState(input: RunInput): RunState {
  if (!input.visible) return "hidden";
  if (!input.still) return "live";
  return input.playing ? "waking" : "still";
}
