"use client";

import type { FocusSettings, FocusState } from "@stellar/db";
import {
  formatClock,
  phaseDurationMs,
  phaseLabel,
  remainingMs,
  type TimerAction,
  type TimerPhase,
} from "@stellar/shared";
import { type CSSProperties, type ReactNode, useLayoutEffect, useRef } from "react";
import { Clock, TimerRing } from "@stellar/ui-tokens/ring";
import { cx } from "@/components/ui/cx";
import { PauseIcon, PlayIcon, SkipIcon, StopIcon } from "@/components/ui/icons";
import { timerAction, toTimerSettings, toTimerState } from "@/lib/client/data/focus";
import { useTick } from "@/lib/client/data/hooks";
import { haptic } from "@/lib/client/haptics";
import { play, SPRING } from "@/lib/client/motion";

/**
 * Each phase has its own colour, from the sky's palette: gold for focus (the app's accent),
 * lilac for a short break, pale blue for the long one.
 */
const PHASES: {
  phase: TimerPhase;
  label: string;
  key: "focus_min" | "short_break_min" | "long_break_min";
  color: string;
}[] = [
  { phase: "focus", label: "Focus", key: "focus_min", color: "var(--sp-accent)" },
  { phase: "short_break", label: "Short break", key: "short_break_min", color: "var(--sp-lilac)" },
  { phase: "long_break", label: "Long break", key: "long_break_min", color: "var(--sp-azure)" },
];
export const phaseColor = (phase: TimerPhase): string =>
  PHASES.find((p) => p.phase === phase)?.color ?? "var(--sp-accent)";

/** What is left of the phase, in milliseconds and as a share of it. */
function useRemaining(state: FocusState, settings: FocusSettings) {
  const running = state.status === "running";
  const now = useTick(
    250,
    running,
    state.phase_ends_at ? Date.parse(state.phase_ends_at) : undefined,
  );
  const cfg = toTimerSettings(settings);
  const total = state.phase_total_ms ?? phaseDurationMs(state.phase, cfg);
  // Never more than the phase is long: this device's guess at the start time and the
  // server's can differ by a moment, which showed "25:01" for an instant after Start.
  const remaining = Math.min(
    remainingMs(toTimerState(state), now, cfg),
    total > 0 ? total : Infinity,
  );
  const fresh = state.status === "idle" || state.status === "awaiting";
  return { remaining, fraction: fresh ? 1 : total > 0 ? remaining / total : 0 };
}

/**
 * The whole Pomodoro cycle at a glance: focus, short break, focus, short break … focus,
 * long break. One bar per phase (long for focus, short for a break) in its phase's colour; the
 * thick one is now, and fills as the phase passes. Display only.
 */
export function PhaseStrip({ state, settings }: { state: FocusState; settings: FocusSettings }) {
  const { fraction } = useRemaining(state, settings);
  const rounds = Math.max(1, settings.rounds_before_long);
  // A break belongs to the round it follows.
  const round = Math.min(rounds, Math.max(1, ((state.round - 1) % rounds) + 1));
  const current = (round - 1) * 2 + (state.phase === "focus" ? 0 : 1);
  const started = state.status !== "idle";
  const steps = Array.from({ length: rounds * 2 }, (_, i) => {
    const phase: TimerPhase =
      i % 2 === 0 ? "focus" : i === rounds * 2 - 1 ? "long_break" : "short_break";
    return { phase, round: Math.floor(i / 2) + 1 };
  });
  return (
    <div data-testid="phase-strip">
      <ol
        aria-label="Pomodoro cycle"
        data-arrive
        data-bone="none"
        className="sp-strip flex h-2.5 w-full items-center gap-1"
        style={{ "--p": fraction } as CSSProperties}
      >
        {steps.map((step, i) => {
          const here = i === current;
          const done = started && i < current;
          return (
            <li
              key={i}
              aria-current={here ? "step" : undefined}
              aria-label={`${phaseLabel(step.phase)}, round ${step.round}${done ? ", done" : here ? ", current" : ""}`}
              title={`${phaseLabel(step.phase)} · round ${step.round}`}
              data-step={step.phase}
              data-state={here ? "current" : done ? "done" : "upcoming"}
              className="min-w-0"
              style={
                {
                  "--c": phaseColor(step.phase),
                  flex: step.phase === "focus" ? 3 : step.phase === "long_break" ? 2 : 1,
                } as CSSProperties
              }
            />
          );
        })}
      </ol>
      <ul
        aria-label="Phase lengths in minutes"
        data-arrive
        className="mt-2.5 flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[13px] text-fg-2"
      >
        {PHASES.map((p) => (
          <li key={p.phase} className="flex min-w-0 items-center whitespace-nowrap">
            <span
              aria-hidden
              className="mr-[7px] size-2 shrink-0 rounded-full"
              style={{ background: p.color }}
            />
            <span>
              {p.label} <span className="tnum">{settings[p.key]}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function spoken(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m} ${m === 1 ? "minute" : "minutes"} ${s} ${s === 1 ? "second" : "seconds"} remaining`;
}

export interface TimerFaceProps {
  state: FocusState;
  settings: FocusSettings;
  size?: number;
  /** The one on the page, which the galaxy stands behind. */
  main?: boolean;
  className?: string;
}

/** The eclipse with the remaining time, derived from phase_ends_at (the timer never ticks in the database). */
export function TimerFace({ state, settings, size, main, className }: TimerFaceProps) {
  const { remaining, fraction } = useRemaining(state, settings);
  const running = state.status === "running";
  const round = `Round ${state.round} of ${settings.rounds_before_long}`;
  const caption = state.status === "paused" ? "Paused" : running ? round : "Ready when you are";
  const clock = formatClock(remaining);

  return (
    <TimerRing
      fraction={fraction}
      label={`${phaseLabel(state.phase)}: ${spoken(remaining)}`}
      size={size}
      running={running}
      paused={state.status === "paused"}
      onBreak={state.phase !== "focus"}
      main={main}
      className={className}
    >
      <p className="eyebrow text-(--hot)" data-testid="phase-label">
        {phaseLabel(state.phase)}
      </p>
      {/* An hour or more has two more digits, and takes a smaller size. */}
      <Clock
        value={clock}
        running={running}
        className={cx(
          "text-timer text-fg",
          clock.length > 5 && "!text-[min(60px,calc(var(--size,312px)/5.2))]",
        )}
      />
      <p className="text-[15px] leading-[18px] text-fg-2 tnum" data-testid="timer-caption">
        {caption}
      </p>
      {state.status === "paused" && <p className="sr-only">{round}</p>}
    </TimerRing>
  );
}

function RoundButton({
  label,
  onClick,
  disabled,
  children,
  primary,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
  primary?: boolean;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const last = useRef(label);
  // Start, Pause and Resume are one button that changes; it gives as it does.
  useLayoutEffect(() => {
    if (last.current === label) return;
    last.current = label;
    play(ref.current, [{ transform: "scale(0.86)" }, { transform: "none" }], {
      duration: 520,
      easing: SPRING,
    });
  }, [label]);
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={() => {
        haptic();
        onClick();
      }}
      className={cx("sp-ctl text-fg  disabled:cursor-default", primary && "sp-ctl--play")}
    >
      {children}
    </button>
  );
}

/** End (stop square), Start / Pause (the big gold button), Skip. */
export function TimerControls({ state }: { state: FocusState }) {
  const main: { action: TimerAction; label: string } =
    state.status === "running"
      ? { action: "pause", label: "Pause" }
      : state.status === "paused"
        ? { action: "resume", label: "Resume" }
        : {
            action: "start",
            label:
              state.status === "awaiting"
                ? `Start ${phaseLabel(state.phase).toLowerCase()}`
                : "Start focus",
          };
  const idle = state.status === "idle";
  const press = (action: TimerAction) => timerAction(action, Number(state.version));
  return (
    <div className="flex items-center justify-center gap-[26px]" data-testid="timer-controls">
      <RoundButton label="End session" disabled={idle} onClick={() => press("end")}>
        <StopIcon size={21} />
      </RoundButton>
      <RoundButton label={main.label} primary onClick={() => press(main.action)}>
        {state.status === "running" ? <PauseIcon size={34} /> : <PlayIcon size={34} />}
      </RoundButton>
      <RoundButton label="Skip phase" disabled={idle} onClick={() => press("skip")}>
        <SkipIcon size={21} />
      </RoundButton>
    </div>
  );
}
