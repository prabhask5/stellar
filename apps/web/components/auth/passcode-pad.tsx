"use client";

import { type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Key } from "@/components/ui/key";
import { PasskeyIcon } from "@/components/ui/icons-more";
import { canHavePasskeys } from "@/lib/client/passkey";
import { SKY, useSkyLife, useSkyView } from "@/components/universe/use-sky-view";
import { loadLight } from "@/lib/client/light";
import { calm, play, SOFT } from "@/lib/client/motion";
import {
  Dots,
  FULL_MS,
  Keys,
  Said,
  shake,
  tooMany,
  useCountdown,
  useTyped,
  wait,
  WORD,
} from "./keypad";

export interface PadHands {
  /** Wrong: the dots shake, and are empty again. Resolves when they begin to. */
  wrong: () => Promise<void>;
  /** Right: you fly past the glass, towards the galaxy. */
  right: () => Promise<void>;
}

/**
 * The passcode over the living galaxy. The sign-in and the lock are this one page, and it has no
 * words: a window of glass with the dots, the keys, and a passkey for whoever has one. With each
 * digit you come a step closer to the galaxy. Only who checks what is typed is different.
 */
export function PasscodePad({
  length,
  said,
  until,
  onWaited,
  resting,
  closed,
  onDone,
  onPasskey,
  passkeyWaits,
  onLonger,
  hands,
}: {
  length: number;
  /** What went wrong. There are no other words. */
  said: string;
  /** None is taken until then, in epoch milliseconds: it is counted down. */
  until?: number;
  onWaited?: () => void;
  /** While a passcode is being checked. */
  resting?: boolean;
  /** For as long as none can be taken: the keys show it. */
  closed?: boolean;
  onDone: (passcode: string) => void;
  /** There is a passkey for this address. */
  onPasskey?: () => void;
  /** The browser, or the server, was asked about one. */
  passkeyWaits?: boolean;
  /** Only where the server cannot say how many digits there are: one more dot. */
  onLonger?: () => void;
  hands: Ref<PadHands>;
}) {
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  // What is typed is also kept where the next key can read it at once: two can arrive faster than
  // the dots are drawn again.
  const digits = useRef("");
  const filled = useRef(0);
  const shaking = useRef(false);
  /** Typed while a passcode was being checked, or before it was known how long it is. */
  const early = useRef<string[]>([]);
  const card = useRef<HTMLElement>(null);
  const dots = useRef<HTMLDivElement>(null);
  const left = useCountdown(until, onWaited);
  const busy = resting || closed;

  useSkyView(SKY.lock, typed.length / length);
  useSkyLife();
  useEffect(() => {
    play(card.current, [{ opacity: 0, transform: "scale(0.94)" }, {}], {
      duration: 700,
      easing: SOFT,
    });
    let stop = () => {};
    void loadLight()
      .then((light) => (stop = light.startGlass()))
      .catch(() => {});
    return () => stop();
  }, []);

  const set = (next: string) => {
    digits.current = next;
    setTyped(next);
  };
  const full = () => wait(Math.max(0, filled.current + FULL_MS - performance.now()));
  useImperativeHandle(hands, () => ({
    wrong: async () => {
      await full();
      shaking.current = true;
      void shake(dots.current).then(() => {
        if (shaking.current) set("");
        shaking.current = false;
      });
    },
    right: async () => {
      await full();
      setOpen(true);
      if (!calm()) await wait(420);
      await play(
        card.current,
        [
          { opacity: 1, transform: "none" },
          { opacity: 0, transform: "scale(1.5)", filter: "blur(10px)" },
        ],
        { duration: 480, easing: "cubic-bezier(0.5, 0, 0.9, 0.5)", fill: "forwards" },
      )?.finished.catch(() => {});
    },
  }));

  const press = (key: string) => {
    if (left > 0) return;
    if (busy) return void early.current.push(key);
    // Whoever types on while the dots still shake begins again.
    const before = shaking.current ? "" : digits.current;
    shaking.current = false;
    const next =
      key === "Delete" ? before.slice(0, -1) : before.length < length ? before + key : before;
    if (next === before && next !== "") return;
    set(next);
    if (next.length !== length) return;
    filled.current = performance.now();
    onDone(next);
  };
  useTyped(press, true);
  const latest = useRef(press);
  useLayoutEffect(() => {
    latest.current = press;
  });
  useLayoutEffect(() => {
    if (!busy) for (const key of early.current.splice(0)) latest.current(key);
  }, [busy]);

  return (
    <main
      className="flex min-h-dvh flex-col items-center justify-center px-safe pb-safe pt-safe"
      aria-label="Passcode"
      data-testid="lock"
      data-ready={closed ? undefined : ""}
    >
      <section
        ref={card}
        className="glass sp-lock-glass flex w-[340px] max-w-[calc(100%-32px)] flex-col items-center rounded-[32px] px-[26px] pb-[26px] pt-[30px] short:py-5 flat:py-3"
      >
        <Dots
          ref={dots}
          length={length}
          typed={typed.length}
          open={open}
          looks={!passkeyWaits && !said && Boolean(resting ? typed.length === length : closed)}
        />
        <Said counting={left > 0}>{left > 0 ? tooMany(left) : said}</Said>
        <Keys
          onKey={press}
          closed={closed || left > 0}
          dots={dots}
          typed={typed.length}
          spare={
            onLonger && (
              <button type="button" className={`${WORD} size-full rounded-full`} onClick={onLonger}>
                Longer
              </button>
            )
          }
        />
        {onPasskey && canHavePasskeys() && (
          <Key
            className="mt-5"
            icon={<PasskeyIcon size={20} />}
            waits={passkeyWaits}
            aria-disabled={resting || undefined}
            onClick={resting ? undefined : onPasskey}
          >
            Use a passkey
          </Key>
        )}
      </section>
    </main>
  );
}
