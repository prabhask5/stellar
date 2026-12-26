/**
 * Cosmic event bus. The app emits what just happened; the universe host (a lazy chunk)
 * listens and plays it. This module has no imports, so emitting an event never pulls the
 * renderer into a bundle.
 */
export interface ScreenPoint {
  /** Viewport pixels. */
  x: number;
  y: number;
}

/** On every event: the device it happened on, when that is not this one. */
interface Elsewhere {
  device?: string;
}
interface Item extends Elsewhere {
  id: string;
  /** The control that was tapped. */
  origin?: ScreenPoint;
}

export type CosmicEvent =
  | ({ type: "task_created" } & Item)
  | ({ type: "task_completed" } & Item)
  | ({ type: "task_uncompleted" } & Item)
  | ({ type: "task_deleted" } & Item)
  /** The last open task of the day is done. */
  | ({ type: "tasks_cleared" } & Elsewhere)
  | ({ type: "overdue_postponed"; count: number; origin?: ScreenPoint } & Elsewhere)
  /** `amount` is the size of the step as a share of the goal's total, 0…1. */
  | ({ type: "goal_progress"; amount: number } & Item)
  | ({ type: "goal_completed" } & Item)
  | ({ type: "routine_checked" } & Item)
  | ({ type: "routine_day_complete"; date: string; origin?: ScreenPoint } & Elsewhere)
  /** A date the owner was counting down to is here. */
  | { type: "event_arrived"; id: string }
  | ({ type: "focus_started" } & Elsewhere)
  | ({ type: "focus_paused" } & Elsewhere)
  | ({ type: "focus_resumed" } & Elsewhere)
  | ({ type: "focus_break" } & Elsewhere)
  | ({ type: "focus_completed" } & Elsewhere)
  /** Stopped before it was over. */
  | ({ type: "focus_ended" } & Elsewhere)
  /** Anything else the owner did: a name, a date, an order, a new list, a setting. */
  | ({ type: "changed" } & Item)
  /** Another device came into the sky. */
  | { type: "device_joined"; device: string };

export type CosmicEventType = CosmicEvent["type"];
export type CosmicListener = (event: CosmicEvent) => void;

export const COSMIC_EVENT_TYPES: readonly CosmicEventType[] = [
  "task_created",
  "task_completed",
  "task_uncompleted",
  "task_deleted",
  "tasks_cleared",
  "overdue_postponed",
  "goal_progress",
  "goal_completed",
  "routine_checked",
  "routine_day_complete",
  "event_arrived",
  "focus_started",
  "focus_paused",
  "focus_resumed",
  "focus_break",
  "focus_completed",
  "focus_ended",
  "changed",
  "device_joined",
];

const listeners = new Set<CosmicListener>();
/** Events emitted before the host has loaded are replayed when it subscribes. */
const backlog: { event: CosmicEvent; at: number }[] = [];
const BACKLOG_MS = 4000;
const BACKLOG_MAX = 24;
/** The latest events, oldest first: what the end-to-end tests read. */
const log: CosmicEventType[] = [];
const LOG_MAX = 200;

/**
 * What stands between an event and the sky. The interface puts itself here (see
 * `components/light`): a spark first flies from the control into the galaxy, and the event
 * is delivered when it lands.
 */
type Conductor = (event: CosmicEvent, deliver: (event: CosmicEvent) => void) => void;
let conductor: Conductor | null = null;

export function setConductor(next: Conductor | null): void {
  conductor = next;
}

/** How many events there have been: whoever is about to say `changed` sees if more was said. */
let said = 0;

/**
 * Something was changed. Unless what was done says more about itself in the same breath (a task
 * that is completed is changed, too), the sky answers with a glint.
 */
export function noticed(id: string, origin?: ScreenPoint): void {
  const before = said;
  queueMicrotask(() => {
    if (said === before) emitCosmic({ type: "changed", id, origin });
  });
}

export function emitCosmic(event: CosmicEvent): void {
  said++;
  log.push(event.type);
  if (log.length > LOG_MAX) log.shift();
  if (conductor) conductor(event, deliver);
  else deliver(event);
}

function deliver(event: CosmicEvent): void {
  if (listeners.size === 0) {
    backlog.push({ event, at: Date.now() });
    if (backlog.length > BACKLOG_MAX) backlog.shift();
    return;
  }
  for (const l of listeners) l(event);
}

export function onCosmic(listener: CosmicListener): () => void {
  listeners.add(listener);
  if (backlog.length > 0) {
    const fresh = backlog.splice(0).filter((b) => Date.now() - b.at < BACKLOG_MS);
    for (const b of fresh) listener(b.event);
  }
  return () => {
    listeners.delete(listener);
  };
}

/** Centre of an element, for events that start where the user tapped. */
export function originOf(el: Element | null | undefined): ScreenPoint | undefined {
  if (!el) return undefined;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** Every event type emitted so far in this page, oldest first (the last 200). */
export function cosmicLog(): readonly CosmicEventType[] {
  return log;
}

/** Test hook. */
export function resetCosmicBus(): void {
  listeners.clear();
  conductor = null;
  backlog.length = 0;
  log.length = 0;
}
