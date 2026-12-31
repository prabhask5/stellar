import { hostMatchesPattern } from "@stellar/shared/normalize";
import { isBlockingActive } from "@stellar/shared/timer";
import type { Snapshot } from "./types.ts";

export interface BlockDecision {
  block: boolean;
  /**
   * When a running focus phase ends (local clock, ms). What is blocked for focus alone opens
   * then even with no network.
   */
  unblockAt: number | null;
  /** Everything that is blocked now, from both lists. */
  patterns: string[];
}

/** Local time at which the server-side `phase_ends_at` occurs. */
export function localEndsAt(snapshot: Snapshot): number | null {
  const iso = snapshot.state.phase_ends_at;
  return iso ? Date.parse(iso) - snapshot.skewMs : null;
}

/** The sites that are blocked whatever the timer does. */
export const alwaysOf = (snapshot: Snapshot | null): string[] => snapshot?.blocking.always ?? [];

/**
 * What to block right now, from the cached state alone. The nuclear list: always. The focus list:
 *  - focus + running: until `phase_ends_at`, then not (no network needed);
 *  - focus + paused: until a state change arrives;
 *  - anything else (breaks, awaiting, idle): not.
 */
export function decide(snapshot: Snapshot | null, now: number): BlockDecision {
  const always = alwaysOf(snapshot);
  const calm = { block: always.length > 0, unblockAt: null, patterns: always };
  if (!snapshot || !isBlockingActive(snapshot.state)) return calm;
  const endsAt = snapshot.state.status === "paused" ? null : localEndsAt(snapshot);
  if (endsAt !== null && now >= endsAt) return calm;
  const patterns = [...new Set([...snapshot.blocking.patterns, ...always])];
  return { block: patterns.length > 0, unblockAt: endsAt, patterns };
}

/** Whether any of these covers the host. */
export const covers = (patterns: readonly string[], host: string): boolean =>
  patterns.some((p) => hostMatchesPattern(host, p));

/**
 * What stays when the session is gone. The timer can no longer be followed, so a paused phase must
 * not block for ever; the nuclear list has nothing to do with the timer, and stays until the owner
 * signs in again or disconnects this browser.
 */
export function signedOut(snapshot: Snapshot | null): Snapshot | null {
  if (!snapshot || alwaysOf(snapshot).length === 0) return null;
  return {
    ...snapshot,
    state: {
      ...snapshot.state,
      status: "idle",
      phase: "focus",
      phase_started_at: null,
      phase_ends_at: null,
      paused_remaining_ms: null,
      phase_total_ms: null,
    },
    blocking: { ...snapshot.blocking, active: false, patterns: [] },
  };
}

/** Time left in the current phase, ms (frozen while paused). */
export function remaining(snapshot: Snapshot, now: number): number {
  const { state } = snapshot;
  if (state.status === "paused") return Math.max(0, state.paused_remaining_ms ?? 0);
  // Never more than the phase is long: this device's guess at the start and the server's can differ
  // by a moment, which showed "25:01" for an instant after Start.
  if (state.status === "running")
    return Math.min(
      Math.max(0, (localEndsAt(snapshot) ?? now) - now),
      state.phase_total_ms || Infinity,
    );
  if (state.status === "awaiting" || state.status === "idle") {
    const minutes =
      state.phase === "focus"
        ? snapshot.settings.focus_min
        : state.phase === "short_break"
          ? snapshot.settings.short_break_min
          : snapshot.settings.long_break_min;
    return minutes * 60_000;
  }
  return 0;
}
