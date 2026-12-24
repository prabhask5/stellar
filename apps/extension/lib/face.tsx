import { formatClock } from "@stellar/shared/timer";
import { Clock, TimerRing } from "@stellar/ui-tokens/ring";
import { remaining } from "./blocking.ts";
import type { Snapshot } from "./types.ts";

export interface FaceProps {
  snapshot: Snapshot;
  now: number;
  size?: number;
  /** Above the time: the phase. */
  eyebrow: string;
  /** Below it. */
  caption: string;
  /** Shown whole and in gold, whatever the timer is doing: the phase has just ended. */
  done?: boolean;
}

/** The planner's timer, at the same second as everywhere else. */
export function Face({ snapshot, now, size, eyebrow, caption, done }: FaceProps) {
  const { state } = snapshot;
  const ms = remaining(snapshot, now);
  const live = !done && (state.status === "running" || state.status === "paused");
  const total = state.phase_total_ms ?? ms;
  const clock = formatClock(ms);
  return (
    <TimerRing
      fraction={live && total > 0 ? ms / total : 1}
      label={`${eyebrow}: ${clock} remaining`}
      size={size}
      running={live && state.status === "running"}
      paused={live && state.status === "paused"}
      onBreak={!done && state.phase !== "focus"}
    >
      <p className="eyebrow">{eyebrow}</p>
      <Clock value={clock} running={live} />
      <p className="caption">{caption}</p>
    </TimerRing>
  );
}
