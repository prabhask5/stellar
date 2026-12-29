/**
 * What happens in the planner happens in the sky. An action leaves your finger, flies into the
 * galaxy, plays there, and comes back as a wave through the glass. What another device did
 * falls the other way: out of that device's star, onto its row.
 */
import { type CosmicEvent, type CosmicEventType, setConductor } from "@stellar/universe/bus";
import { getUniverseState, skyPlace } from "@stellar/universe/state";
import { calm, play, SPRING } from "../motion";
import { useSync } from "../sync-store";
import { clamp, heart, wave } from "./glass";
import { middle, spark } from "./sparks";

type Deliver = (event: CosmicEvent) => void;

/** The light an event has on its way, how strong its wave is, and how long after it the wave starts. */
const LIGHT: Record<CosmicEventType, [color: string, power: number, delay: number]> = {
  task_created: ["var(--sp-azure)", 0.85, 60],
  task_completed: ["var(--sp-star-0)", 0.85, 60],
  task_uncompleted: ["var(--sp-lilac)", 0.85, 60],
  task_deleted: ["var(--sp-peach)", 0.85, 60],
  tasks_cleared: ["var(--sp-champagne)", 1.6, 0],
  overdue_postponed: ["var(--sp-peach)", 0.85, 60],
  goal_progress: ["var(--sp-rose)", 0.85, 60],
  goal_completed: ["var(--sp-champagne)", 1.6, 60],
  routine_checked: ["var(--sp-mint)", 0.85, 60],
  routine_day_complete: ["var(--sp-mint)", 1.4, 60],
  event_arrived: ["var(--sp-champagne)", 1.4, 300],
  focus_started: ["var(--sp-star-0)", 1.2, 250],
  focus_paused: ["var(--sp-lilac)", 0.6, 120],
  focus_resumed: ["var(--sp-star-0)", 0.7, 120],
  focus_break: ["var(--sp-lilac)", 0, 0],
  focus_completed: ["var(--sp-champagne)", 1.5, 0],
  focus_ended: ["var(--sp-peach)", 0.6, 120],
  changed: ["var(--sp-champagne)", 0.45, 60],
  device_joined: ["var(--sp-lilac)", 0, 0],
};

/** These happen in the sky itself; nothing flies there from the page. */
const IN_THE_SKY: ReadonlySet<CosmicEventType> = new Set([
  "tasks_cleared",
  "event_arrived",
  "focus_started",
  "focus_paused",
  "focus_resumed",
  "focus_break",
  "focus_completed",
  "focus_ended",
  "device_joined",
]);

export const starColor = (device: string): string => {
  const star = getUniverseState().devices.find((d) => d.id === device);
  return `var(--sp-star-${(star?.star ?? 0) % 8})`;
};

/** The row an item is shown in, when it is on the screen. */
export function rowOf(key: string): HTMLElement | null {
  const row = document.querySelector<HTMLElement>(`main [data-flip="${CSS.escape(key)}"]`);
  const r = row?.getBoundingClientRect();
  return r && r.width > 0 && r.bottom > 0 && r.top < window.innerHeight ? row : null;
}

function shine(event: CosmicEvent, at = 0): void {
  const [color, power, delay] = LIGHT[event.type];
  if (power) wave(color, power, delay + at);
}

/** From a point on the page into the galaxy; there the event plays, and its light comes back. */
function lift(
  event: CosmicEvent,
  from: readonly [number, number] | undefined,
  deliver: Deliver,
): void {
  const to = heart(true);
  const start = from ?? [window.innerWidth / 2, window.innerHeight];
  const far = Math.hypot(start[0] - to[0], start[1] - to[1]);
  spark(start, to, LIGHT[event.type][0], clamp(far * 0.7, 300, 560), () => {
    deliver({ ...event, origin: { x: to[0], y: to[1] } } as CosmicEvent);
    shine(event);
  });
}

/** What you wrote folds into a point of light, drops into its place, and unfolds there. */
function unfold(
  row: HTMLElement,
  from: readonly [number, number],
  then: (at: readonly [number, number]) => void,
): void {
  const inner = row.querySelector<HTMLElement>(".sp-row") ?? row;
  const [first, ...rest] = [...inner.children];
  const check = first?.querySelector("[role=checkbox]") ?? first;
  if (!first || !check) return then(from);
  for (const el of [first, ...rest]) el.animate([{ opacity: 0 }, { opacity: 0 }], 430);
  const at = middle(check);
  spark(from, at, LIGHT.task_created[0], 420, () => {
    play(
      first,
      [
        { transform: "scale(0.2)", opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 560, easing: SPRING },
    );
    rest.forEach((el, i) =>
      play(
        el,
        [
          { clipPath: "inset(0 100% 0 0)", opacity: 0 },
          { clipPath: "inset(0 0 0 0)", opacity: 1 },
        ],
        { duration: 560, delay: 60 + i * 60, fill: "backwards" },
      ),
    );
    then(at);
  });
}

/** Offline, what you do waits, and goes up when the way is open again. */
const waiting: { event: CosmicEvent; deliver: Deliver }[] = [];
const MAX_WAITING = 40;

function conduct(event: CosmicEvent, deliver: Deliver): void {
  // Nothing to fly into, nobody watching, or no wish to see things fly: it just happens.
  if (!skyPlace().drawn || calm() || document.hidden) return deliver(event);
  if ("device" in event && event.device && event.type !== "device_joined") {
    deliver(event);
    wave(starColor(event.device), 0.7, 60);
    return;
  }
  if (IN_THE_SKY.has(event.type)) {
    deliver(event);
    shine(event);
    return;
  }
  if (!useSync.getState().online) {
    waiting.push({ event, deliver });
    if (waiting.length > MAX_WAITING) waiting.shift();
    return;
  }
  const origin = "origin" in event && event.origin;
  const from = origin ? ([origin.x, origin.y] as const) : undefined;
  if (event.type === "task_created" && from) {
    // Its row exists once React has drawn it.
    requestAnimationFrame(() => {
      const row = rowOf(`task:${event.id}`);
      if (row) unfold(row, from, (at) => lift(event, at, deliver));
      else lift(event, from, deliver);
    });
    return;
  }
  lift(event, from, deliver);
}

const BETWEEN_MS = 260;

async function goUp(): Promise<void> {
  const marks = [...document.querySelectorAll<HTMLElement>("main .sp-wait")];
  const status = document.querySelector("[data-sync-status]");
  for (const [i, { event, deliver }] of waiting.splice(0).entries()) {
    const at = marks[i]?.isConnected ? marks[i] : status;
    lift(event, at ? middle(at) : undefined, deliver);
    await new Promise((r) => setTimeout(r, BETWEEN_MS));
  }
}

export function startConductor(): () => void {
  setConductor(conduct);
  const offSync = useSync.subscribe((now, before) => {
    if (now.online && !before.online && waiting.length) void goUp();
  });
  return () => {
    setConductor(null);
    offSync();
    waiting.length = 0;
  };
}

/** How long a line of light stands around what has changed. */
const GLOW_MS = 1900;
/** Something has changed in its place, by itself: a line of light around it, for a moment. */
export function glow(row: HTMLElement | null, color = "var(--sp-accent)"): void {
  const at = row?.querySelector<HTMLElement>(".sp-row") ?? row;
  if (!at || document.hidden) return;
  if (getComputedStyle(at).position === "static") at.style.position = "relative";
  const light = document.createElement("i");
  light.className = "sp-glow";
  light.ariaHidden = "true";
  light.style.setProperty("--c", color);
  at.append(light);
  play(
    light,
    [
      { opacity: 0, transform: "scale(1.05)" },
      { opacity: 1, transform: "none", offset: 0.18 },
      { opacity: 1, transform: "none", offset: 0.6 },
      { opacity: 0, transform: "none" },
    ],
    GLOW_MS,
  );
  setTimeout(() => light.remove(), GLOW_MS - 20);
}
/** Once the page has been drawn with the change in it. */
const thenGlow = (key: string, color?: string): void =>
  void setTimeout(() => glow(rowOf(key), color), 60);

/**
 * Done on another device: a light falls out of that device's star onto the row, and when it
 * lands the row changes. Without a row to land on, `then` runs at once.
 */
export function fall(key: string, device: string, then: () => void): void {
  const row = rowOf(key);
  const star = skyPlace().stars.get(device);
  if (!row || !star || !skyPlace().drawn || calm() || document.hidden) {
    then();
    return thenGlow(key, starColor(device));
  }
  const color = starColor(device);
  const mark = row.querySelector("[role=checkbox], .sp-bar, .sp-stepper") ?? row;
  const from = [
    clamp(star.x, 0, 1) * window.innerWidth,
    clamp(star.y, 0, 1) * window.innerHeight,
  ] as const;
  spark(from, middle(mark), color, 720, () => {
    then();
    thenGlow(key, color);
  });
}
