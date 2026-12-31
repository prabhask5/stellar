import { isBlockingActive } from "@stellar/shared/timer";
import type { Snapshot } from "./types.ts";

export interface BlockDecision {
  block: boolean;
  /** When a running focus phase ends (local clock, ms). Blocking lifts then even with no network. */
  unblockAt: number | null;
  patterns: string[];
}

/** Local time at which the server-side `phase_ends_at` occurs. */
export function localEndsAt(snapshot: Snapshot): number | null {
  const iso = snapshot.state.phase_ends_at;
  return iso ? Date.parse(iso) - snapshot.skewMs : null;
}

/**
 * Whether to block right now, from the cached state alone:
 *  - focus + running: block until `phase_ends_at`, then stop (no network needed);
 *  - focus + paused: keep blocking until a state change arrives;
 *  - anything else (breaks, awaiting, idle): do not block.
 */
export function decide(snapshot: Snapshot | null, now: number): BlockDecision {
  if (!snapshot || !isBlockingActive(snapshot.state))
    return { block: false, unblockAt: null, patterns: [] };
  const patterns = snapshot.blocking.patterns;
  if (snapshot.state.status === "paused")
    return { block: patterns.length > 0, unblockAt: null, patterns };
  const endsAt = localEndsAt(snapshot);
  if (endsAt !== null && now >= endsAt) return { block: false, unblockAt: null, patterns: [] };
  return { block: patterns.length > 0, unblockAt: endsAt, patterns };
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
