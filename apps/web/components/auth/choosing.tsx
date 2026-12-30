"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { cx } from "@/components/ui/cx";
import { play, SPRING } from "@/lib/client/motion";
import {
  Dots,
  FULL_MS,
  Keys,
  LEAST,
  MOST,
  Said,
  shake,
  tooMany,
  useCountdown,
  useTyped,
  wait,
  WORD,
} from "./keypad";

export type Ask = "now" | "fresh" | "again";
/** What is not right, and what is asked again because of it. */
export interface Refusal {
  said: string;
  ask: Ask;
}
/** The one there is now was wrong; or there were too many of those, and none is taken until then. */
export type NotNow = { said: string } | { until: number };

/**
 * Choosing a passcode, on the keypad it is then asked for with: a new one, and that one once more;
 * and before them, where there is one already, the one it is now.
 */
export function Choosing({
  first,
  now = LEAST,
  words,
  onNow,
  onChosen,
  sky,
}: {
  first: "now" | "fresh";
  /** How many digits the passcode there is now has. */
  now?: number;
  /** For each thing asked: its title, and a line under it. */
  words: Record<Ask, [title: string, line: string]>;
  /** Says what is wrong with the passcode now, or nothing. */
  onNow?: (now: string) => Promise<NotNow | undefined>;
  onChosen: (chosen: string, now: string) => Promise<Refusal | undefined>;
  /** It stands on the sky itself, and is all there is on the page. */
  sky?: boolean;
}) {
  const [ask, setAsk] = useState<Ask>(first);
  const [length, setLength] = useState(first === "now" ? now : LEAST);
  const [typed, setTyped] = useState("");
  const [said, setSaid] = useState("");
  const [until, setUntil] = useState<number>();
  const left = useCountdown(until, () => setUntil(undefined));
  /** Whoever knows is asked about what was typed. */
  const [looks, setLooks] = useState(false);
  const dots = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  /** What the next key has to know at once: two can come before the dots are drawn again. */
  const it = useRef({
    typed: "",
    now: "",
    fresh: "",
    length,
    ask,
    busy: false,
    early: [] as string[],
  });

  const set = (next: string) => {
    it.current.typed = next;
    setTyped(next);
  };
  const turnTo = (next: Ask, why = "") => {
    const long = next === "now" ? now : next === "fresh" ? LEAST : it.current.length;
    Object.assign(it.current, { ask: next, length: long, typed: "" });
    flushSync(() => {
      setAsk(next);
      setLength(long);
      setTyped("");
      setSaid(why);
    });
    for (const part of page.current?.querySelectorAll("[data-turns]") ?? [])
      play(
        part,
        [
          { opacity: 0, transform: "translateX(18px)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 320 },
      );
  };
  const wrong = async (text: string) => {
    setSaid(text);
    it.current.early = [];
    await shake(dots.current);
    set("");
  };
  const answer = async (given: string) => {
    const state = it.current;
    try {
      if (state.ask === "now") {
        setLooks(true);
        const not = await onNow?.(given).finally(() => setLooks(false));
        if (not && "until" in not) {
          setUntil(not.until);
          return await wrong("");
        }
        if (not) return await wrong(not.said);
        state.now = given;
        return turnTo("fresh");
      }
      if (state.ask === "fresh") {
        state.fresh = given;
        return turnTo("again");
      }
      if (given !== state.fresh) {
        await wrong("That was another one. From the start.");
        return turnTo("fresh", "That was another one. From the start.");
      }
      setLooks(true);
      const refused = await onChosen(given, state.now).finally(() => setLooks(false));
      if (!refused) return;
      await wrong(refused.said);
      turnTo(refused.ask, refused.said);
    } finally {
      state.busy = false;
      while (state.early.length > 0 && !state.busy) latest.current(state.early.shift() as string);
    }
  };
  const press = (key: string) => {
    if (left > 0) return;
    const state = it.current;
    if (state.busy) return void state.early.push(key);
    const next = key === "Delete" ? state.typed.slice(0, -1) : state.typed + key;
    if (state.typed === "" && key !== "Delete") setSaid("");
    set(next);
    if (next.length < state.length) return;
    state.busy = true;
    // The last dot is seen full for a moment.
    void wait(FULL_MS).then(() => answer(next));
  };
  const latest = useRef(press);
  useLayoutEffect(() => {
    latest.current = press;
  });
  useTyped(press, true);
  const longer = () => {
    const state = it.current;
    if (state.busy || state.ask !== "fresh" || state.length >= MOST) return;
    state.length++;
    flushSync(() => setLength(state.length));
    play(
      dots.current?.lastElementChild,
      [
        { opacity: 0, transform: "scale(0)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 360, easing: SPRING },
    );
  };

  return (
    <div
      ref={page}
      className={cx("flex flex-col items-center", sky && "flex-1 md:flex-none")}
      data-testid="choosing"
      data-ask={ask}
    >
      <div data-turns className="text-center">
        <h1
          className={
            sky
              ? "sp-over-sky text-[32px] font-bold leading-[38px] tracking-[-0.02em]"
              : "text-title2"
          }
        >
          {words[ask][0]}
        </h1>
        <p className="sp-over-sky mx-auto mt-2 min-h-[42px] max-w-[330px] text-[15px] leading-[21px] text-fg-2">
          {words[ask][1]}
        </p>
      </div>
      <div data-turns className="mt-2">
        <Dots ref={dots} length={length} typed={typed.length} looks={looks} />
      </div>
      <Said counting={left > 0}>{left > 0 ? tooMany(left) : said}</Said>
      {/* On a phone the keys are where the thumb is. */}
      {sky && <div className="flex-1 md:hidden" />}
      <Keys
        onKey={press}
        closed={left > 0}
        dots={dots}
        typed={typed.length}
        spare={
          ask === "fresh" && length < MOST ? (
            <button
              type="button"
              className={`${WORD} size-full rounded-full`}
              aria-label="Longer: one more digit"
              onClick={longer}
            >
              Longer
            </button>
          ) : undefined
        }
      />
    </div>
  );
}
