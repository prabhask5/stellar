"use client";

import { type ReactNode, type Ref, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cx } from "@/components/ui/cx";
import { loadLight, withLight } from "@/lib/client/light";
import { play } from "@/lib/client/motion";

/**
 * What every place that asks for the passcode is made of: its dots, the app's own keys, and the
 * line under the dots. The sign-in and the lock (passcode-pad.tsx) and choosing one
 * (choosing.tsx) differ only in what they do with what is typed.
 */
export const LEAST = 6;
export const MOST = 12;
export const NOT_THAT = "Not that one.";
/** The last dot is seen full for a moment, however soon there is an answer. */
export const FULL_MS = 190;
export const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "spare", "0", "Delete"] as const;

/** The dots, one for each digit. */
export function Dots({
  length,
  typed,
  open,
  looks,
  ref,
}: {
  length: number;
  typed: number;
  /** Somebody is asked about it, or for how long it is: a wave goes through them until then. */
  looks?: boolean;
  /** It was the right one: they hop, one after the other. */
  open?: boolean;
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={ref}
      role="status"
      aria-label={`${typed} of ${length} digits`}
      className={cx(
        "flex h-[22px] items-center justify-center",
        length > 9 ? "gap-2" : "gap-[13px]",
      )}
    >
      {Array.from({ length }, (_, i) => (
        <i
          key={i}
          className="sp-passcode-dot"
          data-on={i < typed || undefined}
          data-hop={open || undefined}
          data-looks={(looks && !open) || undefined}
          style={{ animationDelay: `${open ? i * 45 : 280 + i * 75}ms` }}
        />
      ))}
    </div>
  );
}

/** Wrong: they shake, once. Resolves when they stand still again. */
export async function shake(dots: HTMLElement | null): Promise<void> {
  const step = (x: number) => ({ transform: `translateX(${x}px)` });
  await play(dots, [step(0), step(-9), step(8), step(-6), step(4), step(-2), step(0)], {
    duration: 420,
    easing: "ease-in-out",
  })?.finished.catch(() => {});
}

/** What stands under the dots, with room kept for it. Each new line is a new element: it is read out. */
export function Said({ children, counting }: { children: string; counting?: boolean }) {
  return (
    <>
      <p
        key={counting ? "counting" : children}
        className="mb-9 h-[26px] pt-[5px] text-center text-[14px] font-semibold leading-[18px] text-[#ffc4cb] short:mb-4"
        role={children && !counting ? "alert" : undefined}
        aria-hidden={counting || undefined}
      >
        {children}
      </p>
      {/* The seconds are not read out one by one. */}
      {counting && <Once>{children}</Once>}
    </>
  );
}
function Once({ children }: { children: string }) {
  const [first] = useState(children);
  return (
    <p className="sr-only" role="alert">
      {first}
    </p>
  );
}

/**
 * The keys. A light goes from the one that was pressed to its dot. The place beside the zero is
 * empty, or has a word of its own on it.
 */
export function Keys({
  onKey,
  closed,
  spare,
  dots,
  typed,
}: {
  onKey: (key: string) => void;
  /** None is taken for a while. */
  closed?: boolean;
  spare?: ReactNode;
  dots: { readonly current: HTMLDivElement | null };
  typed: number;
}) {
  useEffect(() => void loadLight().catch(() => {}), []);
  const tap = (key: string, from: HTMLElement) => {
    const dot = dots.current?.children[typed];
    if (dot && key !== "Delete" && !closed)
      withLight((light) =>
        light.spark(light.middle(from), light.middle(dot), "var(--sp-star-0)", 240),
      );
    onKey(key);
  };
  return (
    <div
      className={cx(
        "grid grid-cols-[repeat(3,72px)] justify-center gap-x-[18px] gap-y-3.5 transition-opacity duration-200 short:grid-cols-[repeat(3,60px)] short:gap-y-2",
        closed && "opacity-40",
      )}
      role="group"
      aria-label="Keypad"
      data-testid="keypad"
    >
      {KEYS.map((key) =>
        key === "spare" ? (
          <span key={key} className="grid place-items-center">
            {spare}
          </span>
        ) : (
          <button
            key={key}
            type="button"
            aria-disabled={closed || undefined}
            onClick={(e) => tap(key, e.currentTarget)}
            className={cx(
              "grid h-[72px] place-items-center rounded-full short:h-[60px]",
              key === "Delete" ? WORD : "sp-key text-[28px] leading-none text-fg",
            )}
          >
            {key}
          </button>
        ),
      )}
    </div>
  );
}
/** A key with a word on it instead of a digit. */
export const WORD = "text-[15px] font-semibold text-fg active:opacity-60";

/** What a keyboard types while a keypad is on show: the digits, and what takes one back. */
export function useTyped(press: (key: string) => void, on: boolean): void {
  const latest = useRef(press);
  // With the paint, not after it: a key pressed the moment the keypad is free again counts.
  useLayoutEffect(() => {
    latest.current = press;
  });
  useLayoutEffect(() => {
    if (!on) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (/^\d$/.test(event.key)) latest.current(event.key);
      else if (event.key === "Backspace") latest.current("Delete");
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on]);
}

/** The seconds that are left until then. */
export function useCountdown(until: number | undefined, onOver?: () => void): number {
  const seconds = () => Math.max(0, Math.ceil(((until ?? 0) - Date.now()) / 1000));
  const [left, setLeft] = useState(seconds);
  const over = useRef(onOver);
  useLayoutEffect(() => {
    over.current = onOver;
  });
  useLayoutEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const now = seconds();
      setLeft(now);
      if (now > 0) timer = setTimeout(tick, (((until ?? 0) - Date.now()) % 1000) + 20);
      else if (until) over.current?.();
    };
    tick();
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [until]);
  return left;
}

/** How long to wait: to the second, for as long as somebody would stay for it. */
export function waitWords(seconds: number): string {
  if (seconds < 60) return seconds === 1 ? "a second" : `${Math.max(1, seconds)} seconds`;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} minutes`;
}
export const tooMany = (seconds: number): string =>
  `Too many tries. Again in ${waitWords(seconds)}.`;
