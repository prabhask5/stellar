"use client";

import { type KeyboardEvent, useLayoutEffect, useRef } from "react";
import { haptic } from "@/lib/client/haptics";
import { play, SPRING } from "@/lib/client/motion";
import { cx } from "./cx";

export interface Segment<T extends string> {
  value: T;
  label: string;
  /** Extra text for screen readers. */
  hint?: string;
}

export interface SegmentedControlProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: readonly Segment<T>[];
  label: string;
  size?: "sm" | "md";
  className?: string;
  /** Segments share the width equally (default) or hug their labels. */
  fit?: "equal" | "content";
}

/** iOS-style segmented control: the light slides to the chosen segment. Arrow keys move it. */
export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  label,
  size = "md",
  className,
  fit = "equal",
}: SegmentedControlProps<T>) {
  const index = options.findIndex((o) => o.value === value);
  const root = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const place = useRef<{ x: number; w: number; at: number } | null>(null);

  // The thumb is as wide as its label, so it is measured: when the choice changes, when the
  // labels do, and when the control gets another width.
  useLayoutEffect(() => {
    const el = root.current;
    const t = thumb.current;
    if (!el || !t) return;
    const put = (animate: boolean) => {
      const to = el.querySelectorAll<HTMLElement>('[role="radio"]')[index];
      if (!to) return void (t.style.opacity = "0");
      const next = { x: to.offsetLeft, w: to.offsetWidth, at: index };
      const was = place.current;
      place.current = next;
      t.style.opacity = "1";
      t.style.width = `${next.w}px`;
      t.style.transform = `translateX(${next.x}px)`;
      if (animate && was && was.at !== next.at)
        play(
          t,
          [
            { width: `${was.w}px`, transform: `translateX(${was.x}px)` },
            { width: `${next.w}px`, transform: `translateX(${next.x}px)` },
          ],
          { duration: 420, easing: SPRING },
        );
    };
    put(true);
    const size = new ResizeObserver(() => put(false));
    size.observe(el);
    return () => size.disconnect();
  }, [index, options]);

  const onKeyDown = (e: KeyboardEvent) => {
    const delta =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? -1
          : 0;
    if (!delta) return;
    e.preventDefault();
    const at = (index + delta + options.length) % options.length;
    const next = options[at];
    if (!next) return;
    onChange(next.value);
    // Roving focus: the keyboard stays on the segment that is now selected.
    (e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[at] ?? null)?.focus();
  };

  return (
    <div
      ref={root}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cx(
        "glass flex rounded-[15px] p-1",
        fit === "equal" ? "w-full" : "w-fit",
        className,
      )}
    >
      <span
        ref={thumb}
        aria-hidden="true"
        className="absolute left-0 top-1 bottom-1 rounded-chip bg-fill-thumb opacity-0 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.09)]"
      />
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={o.hint ? `${o.label}, ${o.hint}` : undefined}
            tabIndex={active ? 0 : -1}
            onClick={() => {
              if (!active) haptic();
              onChange(o.value);
            }}
            className={cx(
              "relative z-[1] flex items-center justify-center whitespace-nowrap rounded-chip font-medium transition-colors duration-200",
              size === "md" ? "h-10 text-[15px] md:h-[34px] md:text-[14px]" : "h-8 text-[13px]",
              // Segments share the leftover width but never shrink below their label ("Calendar" on small phones).
              fit === "equal" ? "min-w-min flex-1 px-1 md:px-[15px]" : "px-[15px]",
              active ? "text-fg" : "text-fg-2 hover:text-fg",
            )}
          >
            <span className="truncate">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
