"use client";

import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { play, SPRING } from "./motion.ts";

const TICKS = Array.from({ length: 60 }, (_, i) => i);

export interface TimerRingProps {
  /** Fraction of the phase remaining, 1 → 0. The ring empties clockwise from 12 o'clock. */
  fraction: number;
  /** Accessible description, e.g. "22 minutes 57 seconds remaining". */
  label: string;
  /** Diameter in pixels; by default what the screen has room for. */
  size?: number;
  running: boolean;
  paused?: boolean;
  onBreak?: boolean;
  /** The one the galaxy stands behind. */
  main?: boolean;
  children: ReactNode;
  className?: string;
}

/**
 * The timer is an eclipse: a dark disc, a ring of light that runs out clockwise, a corona, and
 * the galaxy behind it. When a phase begins the ring lights from twelve o'clock all the way
 * round, then the corona opens.
 */
export function TimerRing({
  fraction,
  label,
  size,
  running,
  paused,
  onBreak,
  main,
  children,
  className,
}: TimerRingProps) {
  const ref = useRef<HTMLDivElement>(null);
  const p = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0));

  const lit = useRef(running || paused);
  const share = useRef(p);
  share.current = p;
  useEffect(() => {
    const was = lit.current;
    lit.current = running || paused;
    const ring = ref.current;
    if (was || !running || !ring) return;
    // Drawn anew in every frame of this, so in a layer of its own while it lasts.
    const arc = ring.querySelector<HTMLElement>(".arc");
    const run = play(ring, [{ "--p": 0.002 }, { "--p": share.current }], {
      duration: 1150,
      easing: "cubic-bezier(0.5, 0.05, 0.2, 1)",
    });
    if (run && arc) {
      arc.style.willChange = "transform";
      run.onfinish = run.oncancel = () => (arc.style.willChange = "");
    }
    play(
      ring.querySelector(".halo"),
      [
        { opacity: 0.1, transform: "scale(0.86)" },
        { opacity: 1, transform: "scale(1.12)", offset: 0.75 },
        { opacity: 0.75, transform: "none" },
      ],
      1900,
    );
    play(
      ring.querySelector(".corona"),
      [
        { opacity: 0, transform: "rotate(-50deg) scale(0.8)" },
        { opacity: 0.85, transform: "none" },
      ],
      1900,
    );
  }, [running, paused]);

  return (
    <div
      ref={ref}
      role="timer"
      aria-label={label}
      className={`sp-ring ${className ?? ""}`}
      style={{ "--p": p, ...(size ? { "--size": `${size}px` } : {}) } as CSSProperties}
      data-testid="timer-ring"
      data-on={running || undefined}
      data-paused={paused || undefined}
      data-break={onBreak || undefined}
      data-universe-ring={main || undefined}
    >
      <i className="halo" />
      <i className="corona" />
      <i className="corona" />
      <i className="disc" />
      <svg className="ticks" viewBox="-150 -150 300 300" aria-hidden="true">
        {TICKS.map((i) => (
          <path
            key={i}
            d={`M0 -146V-${i % 5 ? 143 : 139}`}
            stroke="var(--sp-champagne)"
            strokeOpacity={i % 5 ? 0.35 : 0.8}
            strokeWidth={i % 5 ? 1 : 1.5}
            strokeLinecap="round"
            transform={`rotate(${i * 6})`}
          />
        ))}
      </svg>
      <i className="track" />
      <i className="arc" />
      <i className="head" />
      <div style={{ position: "relative" }}>{children}</div>
    </div>
  );
}

/** "24:59": while the timer runs the last digit just changes; the others drop into place. */
export function Clock({
  value,
  running,
  className,
}: {
  value: string;
  running: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  const last = useRef(value);
  useLayoutEffect(() => {
    const was = last.current;
    last.current = value;
    if (!running || was === value || was.length !== value.length || !ref.current) return;
    [...ref.current.children].forEach((digit, i) => {
      if (was[i] === value[i] || i === value.length - 1) return;
      play(digit, [{ transform: "translateY(24%)", opacity: 0 }, {}], {
        duration: 420,
        easing: SPRING,
      });
    });
  }, [value, running]);
  return (
    <p
      ref={ref}
      className={`clock tnum ${className ?? ""}`}
      data-testid="timer-clock"
      data-long={value.length > 5 || undefined}
      aria-hidden="true"
    >
      {[...value].map((c, i) => (
        <span key={i} className={c === ":" ? "c" : undefined}>
          {c}
        </span>
      ))}
    </p>
  );
}
