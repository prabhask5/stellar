"use client";

import { parseAmount } from "@/lib/client/amount";
import { haptic } from "@/lib/client/haptics";
import { formatAmount } from "@stellar/shared";
import { ownEscape } from "./came-from";
import { useCallback, useEffect, useRef, useState } from "react";
import { cx } from "./cx";

export interface StepperProps {
  value: number;
  onStep: (delta: number, element: HTMLElement) => void;
  /** Called when a number is typed. Enables "tap the number to type". */
  onSet?: (value: number, element: HTMLElement) => void;
  label: string;
  step?: number;
  min?: number;
  max?: number;
  unit?: string | null;
  /** Show the editable number between − and +. */
  showValue?: boolean;
  className?: string;
}

/** −/+ segmented control. Holding a button repeats; tapping the number lets you type an exact value. */
export function Stepper({
  value,
  onStep,
  onSet,
  label,
  step = 1,
  min = 0,
  max = Infinity,
  unit,
  showValue = false,
  className,
}: StepperProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  /** Done by the keyboard: it stays where the number is. */
  const back = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const hold = useRef<{
    timer: ReturnType<typeof setTimeout> | null;
    interval: ReturnType<typeof setInterval> | null;
    fired: boolean;
  }>({
    timer: null,
    interval: null,
    fired: false,
  });
  const latest = useRef({ onStep, step, value, min, max });
  useEffect(() => {
    latest.current = { onStep, step, value, min, max };
  });

  const stop = useCallback(() => {
    if (hold.current.timer) clearTimeout(hold.current.timer);
    if (hold.current.interval) clearInterval(hold.current.interval);
    hold.current.timer = null;
    hold.current.interval = null;
  }, []);
  useEffect(() => stop, [stop]);

  const start = (dir: 1 | -1, el: HTMLElement) => {
    stop();
    hold.current.fired = false;
    hold.current.timer = setTimeout(() => {
      hold.current.fired = true;
      hold.current.interval = setInterval(() => {
        const now = latest.current;
        // At the floor the button disables itself, and a disabled button never reports the
        // finger lifting: stop here, or the repeat would run on unseen.
        if (dir < 0 ? now.value <= now.min : now.value >= now.max) return stop();
        haptic();
        now.onStep(dir * now.step, el);
      }, 90);
    }, 420);
  };

  const click = (dir: 1 | -1, el: HTMLElement) => {
    // A long press already stepped repeatedly; ignore the click that ends it.
    if (hold.current.fired) {
      hold.current.fired = false;
      return;
    }
    haptic();
    onStep(dir * step, el);
  };

  const commit = () => {
    // Beyond an end it is that end: what was typed is not ignored in silence.
    const n = Math.min(max, Math.max(min, parseAmount(draft)));
    setEditing(false);
    if (draft.trim() !== "" && Number.isFinite(n) && n !== value && inputRef.current)
      onSet?.(n, inputRef.current);
  };

  const button = (dir: 1 | -1) => (
    <button
      type="button"
      aria-label={`${dir > 0 ? "Increase" : "Decrease"} ${label}`}
      disabled={dir < 0 ? value <= min : value >= max}
      onClick={(e) => click(dir, e.currentTarget)}
      onPointerDown={(e) => start(dir, e.currentTarget)}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      className="flex h-[38px] w-11 items-center justify-center text-fg transition-colors duration-100 hover:bg-fill-selected active:bg-fill-thumb disabled:text-fg-2/40"
    >
      <span aria-hidden="true" className="text-[20px] leading-9">
        {dir > 0 ? "+" : "−"}
      </span>
    </button>
  );

  return (
    <div
      className={cx(
        "sp-stepper soft inline-flex shrink-0 select-none items-stretch overflow-hidden rounded-[12px]",
        className,
      )}
      role="group"
      aria-label={label}
      data-bone="block"
    >
      {button(-1)}
      <span className="z-[1] -ml-px w-px self-stretch bg-separator" aria-hidden="true" />
      {showValue && (
        <>
          {editing ? (
            <input
              autoComplete="off"
              enterKeyHint="done"
              ref={inputRef}
              autoFocus
              {...ownEscape}
              inputMode="decimal"
              aria-label={`${label} amount`}
              value={draft}
              onChange={(e) => setDraft(e.target.value.replace(/[^\d.,]/g, ""))}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === "Enter") commit();
                if (e.key === "Escape") setEditing(false);
                if (e.key !== "Enter" && e.key !== "Escape") return;
                back.current = true;
                // The number has the focus by then, and would be pressed by the same Enter.
                e.preventDefault();
              }}
              className="w-16 bg-transparent px-1 text-center text-fg outline-none tnum"
            />
          ) : (
            <button
              type="button"
              ref={(el) => {
                if (el && back.current) el.focus({ preventScroll: true });
                back.current = false;
              }}
              aria-label={`${label}: ${formatAmount(value)}${unit ? ` ${unit}` : ""}. Tap to type a value`}
              disabled={!onSet}
              onClick={() => {
                setDraft(formatAmount(value));
                setEditing(true);
              }}
              className="min-w-12 px-2 text-center text-[15px] font-medium text-fg tnum hover:bg-fill-hover"
            >
              {formatAmount(value)}
            </button>
          )}
          <span className="z-[1] -ml-px w-px self-stretch bg-separator" aria-hidden="true" />
        </>
      )}
      {button(1)}
    </div>
  );
}
