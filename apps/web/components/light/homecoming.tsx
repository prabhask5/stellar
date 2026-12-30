"use client";

import { emitCosmic } from "@stellar/universe/bus";
import { type PageView, viewAt, viewFor } from "@stellar/universe/modes";
import { onSkyPlace, setUniverseState, skyPlace } from "@stellar/universe/state";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type CollectionTable, getRows } from "@/lib/client/cache";
import { countOf, fetchTable, TABLES } from "@/lib/client/data/core";
import { useReady } from "@/lib/client/data/hooks";
import { loadLight, withLight } from "@/lib/client/light";
import { play } from "@/lib/client/motion";

const at = (framing: "web" | "group", ms: number, fill?: number): PageView =>
  viewAt(framing, 0.5, 0.41, { ms, ...(fill ? { fill } : {}) });
/** How much of everything is here when the next leg of the flight begins. */
const LEGS = [
  [0, at("web", 5200, 0.1)],
  [0.3, at("group", 3600)],
] as const;
/** The last leg, all the way to where the page has the galaxy; the page is there before its end. */
const LAND_MS = 2600;
const PAGE_AT_MS = 1150;
/** A sky that is not there after this is not waited for. */
const SKY_WAIT_MS = 1200;
/** The last number is read before the words go. */
const READ_MS = 650;

/** What is coming in, in the owner's words. */
const NAMES: Partial<Record<CollectionTable, string>> = {
  sp_tasks: "Tasks",
  sp_task_lists: "Task lists",
  sp_goals: "Goals",
  sp_goal_lists: "Goal lists",
  sp_routines: "Routines",
  sp_routine_logs: "Routines and their logs",
  sp_events: "Events",
  sp_quotes: "Quotes",
  sp_focus_sessions: "Focus sessions",
  sp_block_lists: "Block lists",
  sp_block_list_sites: "Blocked sites",
};

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const skyIsDrawn = () =>
  new Promise<void>((resolve) => {
    if (skyPlace().drawn) return resolve();
    const done = () => {
      clearTimeout(timer);
      off();
      resolve();
    };
    const timer = setTimeout(done, SKY_WAIT_MS);
    const off = onSkyPlace(() => skyPlace().drawn && done());
  });

/** Where Home has the galaxy on this screen: the flight ends exactly there. */
const home = (): PageView => {
  const nav = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--nav-w"));
  const screen = { width: window.innerWidth, height: window.innerHeight, nav: nav || 0 };
  return { ...viewFor("/", screen), ms: LAND_MS };
};

/**
 * The first time on a device you fly home while everything comes in: from the whole cosmic web,
 * past the neighbours, into your own galaxy. It is as far as your things are, says how many are
 * here, and lands when all of them are. Any touch ends the flight.
 */
export function Homecoming({ onDone }: { onDone: () => void }) {
  const ready = useReady((s) => s.ready);
  const words = useRef<HTMLDivElement>(null);
  const [landed, setLanded] = useState(false);
  const [come, setCome] = useState({ here: 0, all: 0, what: "" });

  useEffect(() => {
    setUniverseState({ view: at("web", 0, 0.05) });
    document.documentElement.dataset.away = "";
    play(words.current, [{ opacity: 0 }, {}], 700);
    return () => {
      delete document.documentElement.dataset.away;
      setUniverseState({ view: null });
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    let over = false;
    const arrive = () => {
      setLanded(true);
      delete document.documentElement.dataset.away;
      withLight((light) => {
        const app = document.querySelector<HTMLElement>(".sp-app");
        if (app) light.arrive(app, 1);
        light.wave("var(--sp-champagne)", 1.2, 500);
      });
      emitCosmic({ type: "tasks_cleared" });
    };
    /** Straight home, from wherever one is. */
    const skip = () => {
      if (over) return;
      over = true;
      off();
      arrive();
      onDone();
    };
    const events = ["pointerdown", "keydown"] as const;
    for (const e of events) window.addEventListener(e, skip, true);
    const off = () => {
      for (const e of events) window.removeEventListener(e, skip, true);
    };

    const legs = [...LEGS];
    const counts = new Map<CollectionTable, { here: number; all: number }>();
    const tell = (table: CollectionTable, here: number, all: number) => {
      counts.set(table, { here, all });
      // How many there are is known when every table has answered once.
      if (over || counts.size < TABLES.length) return;
      const sums = [...counts.values()];
      const here_ = sums.reduce((n, c) => n + c.here, 0);
      const all_ = sums.reduce((n, c) => n + c.all, 0);
      setCome({ here: here_, all: all_, what: NAMES[table] ?? "" });
      const share = here_ / Math.max(1, all_);
      while (legs[0] && share >= legs[0][0]) setUniverseState({ view: legs.shift()![1] });
    };
    void (async () => {
      void loadLight().catch(() => {});
      // How many there are is quicker to say than what they are, so it is asked beside it.
      for (const table of TABLES)
        void countOf(table)
          .catch(() => 0)
          .then((all) => counts.has(table) || tell(table, 0, all));
      const [results] = await Promise.all([
        Promise.allSettled(
          TABLES.map((table) =>
            fetchTable(table, (here, all) => tell(table, here, all)).then(() => {
              const n = getRows(table).length;
              tell(table, n, n);
            }),
          ),
        ),
        skyIsDrawn(),
      ]);
      if (over) return;
      // Without an answer there is nothing to bring home; the page says so itself.
      if (results.every((r) => r.status === "rejected")) return skip();
      setUniverseState({ view: home() });
      await wait(READ_MS);
      if (over) return;
      play(words.current, [{ opacity: 1 }, { opacity: 0, filter: "blur(8px)" }], {
        duration: 420,
        fill: "forwards",
      });
      await wait(PAGE_AT_MS - READ_MS);
      if (over) return;
      // The page comes up while the galaxy still glides into its place behind it.
      over = true;
      off();
      arrive();
      await wait(LAND_MS - PAGE_AT_MS);
      onDone();
    })();
    return () => {
      over = true;
      off();
    };
  }, [ready, onDone]);

  const share = come.all ? come.here / come.all : 0;
  return createPortal(
    <div
      className={`fixed inset-0 z-[70] grid content-end justify-items-center pb-[13vh] text-center ${landed ? "pointer-events-none" : ""}`}
      data-testid="homecoming"
    >
      <div ref={words} role="status">
        <h1 className="text-[28px] font-semibold leading-[34px] tracking-[-0.014em]">
          Bringing your universe home
        </h1>
        <span
          className="sp-bar mx-auto mb-3 mt-[18px] block !h-1 w-[260px]"
          data-none={share === 0 || undefined}
          style={{ "--v": share, "--c": "var(--sp-accent)" } as CSSProperties}
          aria-hidden="true"
        >
          <i style={{ transitionDuration: "0.3s" }} />
        </span>
        <b className="block text-[20px] font-semibold leading-6 tnum">
          {come.all === 0
            ? "\u00a0"
            : `${come.here.toLocaleString("en-US")} of ${come.all.toLocaleString("en-US")}`}
        </b>
        <p className="mt-1.5 text-[14px] leading-5 text-fg-2">{come.what || "\u00a0"}</p>
      </div>
    </div>,
    document.body,
  );
}
