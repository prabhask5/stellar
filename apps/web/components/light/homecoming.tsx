"use client";

import { emitCosmic } from "@stellar/universe/bus";
import { viewAt } from "@stellar/universe/modes";
import { onSkyPlace, setUniverseState, skyPlace } from "@stellar/universe/state";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getRows } from "@/lib/client/cache";
import { fetchTable, TABLES } from "@/lib/client/data/core";
import { useReady } from "@/lib/client/data/hooks";
import { loadLight, withLight } from "@/lib/client/light";
import { play } from "@/lib/client/motion";

const from = (framing: "web" | "group" | "home", ms: number, fill?: number) => ({
  ...viewAt(framing, 0.5, 0.41, { ms, ...(fill ? { fill } : {}) }),
});
/** How far everything has come when the next leg of the flight begins. */
const LEGS = [
  [0.12, from("web", 1800, 0.1)],
  [0.3, from("group", 2000)],
  [0.66, from("home", 2400, 0.7)],
] as const;

/** Rows do not come in evenly; each step is a wave of them. One turn is the whole way. */
const STEPS = (() => {
  const out: number[] = [];
  for (let n = 0; n < 1204;) {
    n = Math.min(1204, n + 14 + Math.round(26 * (1 + Math.sin(n / 90))));
    out.push(n / 1204);
  }
  return out;
})();
const STEP_MS = 130;
/** The flight is as long as there is something to bring, within what is worth watching. */
const SHORTEST = 0.6;
/** The sky is still being made when this begins; after this it goes on without. */
const SKY_WAIT_MS = 4000;

const until = (ready: () => boolean, listen: (f: () => void) => () => void, ms: number) =>
  new Promise<void>((resolve) => {
    if (ready()) return resolve();
    const done = () => {
      clearTimeout(t);
      off();
      resolve();
    };
    const t = setTimeout(done, ms);
    const off = listen(() => ready() && done());
  });

/**
 * The first time on a device you fly home while everything comes in: from the whole cosmic
 * web, past the neighbours, into your own galaxy. Any touch ends the flight.
 */
export function Homecoming({ onDone }: { onDone: () => void }) {
  const ready = useReady((s) => s.ready);
  const words = useRef<HTMLDivElement>(null);
  const [share, setShare] = useState(0);
  const [total, setTotal] = useState<number | null>(null);

  useEffect(() => {
    setUniverseState({ view: from("web", 0, 0.05) });
    document.documentElement.dataset.away = "";
    play(words.current, [{ opacity: 0 }, {}], 700);
    return () => {
      delete document.documentElement.dataset.away;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    let over = false;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const land = () => {
      if (over) return;
      over = true;
      off();
      delete document.documentElement.dataset.away;
      setUniverseState({ view: null });
      withLight((light) => {
        const app = document.querySelector<HTMLElement>(".sp-app");
        if (app) light.arrive(app, 1);
        light.wave("var(--sp-champagne)", 1.2, 500);
      });
      emitCosmic({ type: "tasks_cleared" });
      onDone();
    };
    const events = ["pointerdown", "keydown"] as const;
    for (const e of events) window.addEventListener(e, land, true);
    const off = () => {
      for (const e of events) window.removeEventListener(e, land, true);
    };
    const everything = Promise.allSettled(TABLES.map(fetchTable));
    void (async () => {
      void loadLight().catch(() => {});
      const results = await everything;
      // Without an answer there is nothing to bring home; the page says so itself.
      if (results.every((r) => r.status === "rejected")) return land();
      const rows = TABLES.reduce((n, t) => n + getRows(t).length, 0);
      await until(() => skyPlace().drawn, onSkyPlace, SKY_WAIT_MS);
      if (over) return;
      setTotal(rows);
      const pace = STEP_MS * Math.max(SHORTEST, Math.min(1, rows / 1204));
      const legs = [...LEGS];
      for (const step of STEPS) {
        await wait(pace);
        if (over) return;
        setShare(step);
        while (legs[0] && step > legs[0][0]) setUniverseState({ view: legs.shift()![1] });
      }
      await wait(500);
      if (over) return;
      play(words.current, [{ opacity: 1 }, { opacity: 0, filter: "blur(8px)" }], {
        duration: 420,
        fill: "forwards",
      });
      await wait(380);
      land();
    })();
    return () => {
      over = true;
      off();
    };
  }, [ready, onDone]);

  return createPortal(
    <div
      className="fixed inset-0 z-[70] grid content-end justify-items-center pb-[13vh] text-center"
      data-testid="homecoming"
    >
      <div ref={words} role="status">
        <h1 className="text-[28px] font-semibold leading-[34px] tracking-[-0.014em]">
          Bringing your universe home
        </h1>
        <span
          className="sp-bar mx-auto mb-3.5 mt-5 block !h-1 w-[260px]"
          data-none={share === 0 || undefined}
          style={{ "--v": share, "--c": "var(--sp-accent)" } as CSSProperties}
          aria-hidden="true"
        >
          <i style={{ transitionDuration: "0.3s" }} />
        </span>
        <p className="text-[15px] leading-[18px] text-fg-2 tnum">
          {total === null
            ? "\u00a0"
            : `${Math.round(share * total).toLocaleString("en-US")} of ${total.toLocaleString("en-US")}`}
        </p>
      </div>
    </div>,
    document.body,
  );
}
