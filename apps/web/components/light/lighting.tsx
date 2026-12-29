"use client";

import type { CountdownEvent } from "@stellar/db";
import { eventInstant, isBlockingActive } from "@stellar/shared";
import { emitCosmic, onCosmic } from "@stellar/universe/bus";
import { viewAt } from "@stellar/universe/modes";
import { setUniverseState, skyPlace } from "@stellar/universe/state";
import { useEffect, useRef } from "react";
import { usePath } from "@/lib/client/path";
import { useCollection, useFocus, useSettings, useTimeZone } from "@/lib/client/data/hooks";
import { loadLight, withLight } from "@/lib/client/light";
import { calm } from "@/lib/client/motion";
import { serverNow } from "@/lib/client/session";
import { isWide } from "@/lib/client/wide";

const phone = () => !isWide();
const root = () => document.documentElement;
const app = () => document.querySelector<HTMLElement>(".sp-app");

/** What brings the page back: any touch, any key. */
const WAKES = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"] as const;

/** For a goal reached, the page steps aside and you watch. Any touch brings it back. */
const ASIDE_MS = 10_500;
/** The tap that reached the goal, and what the hand does right after it, do not count. */
const ASIDE_GRACE_MS = 900;
/** Someone who has touched something this lately is in the middle of it. */
const BUSY_MS = 4000;

function useAside(wanted: boolean): void {
  useEffect(() => {
    if (!wanted) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let grace: ReturnType<typeof setTimeout> | null = null;
    const back = () => {
      if (timer) clearTimeout(timer);
      if (grace) clearTimeout(grace);
      timer = grace = null;
      window.removeEventListener("pointerdown", back, true);
      window.removeEventListener("keydown", back, true);
      if (!root().hasAttribute("data-aside")) return;
      delete root().dataset.aside;
      setUniverseState({ view: null });
      withLight((light) => {
        const page = app();
        if (page) light.arrive(page, 1, { title: false });
      });
    };
    // Reached on another device, it is shown to whoever only looks on here.
    let last = -Infinity;
    const touched = () => void (last = performance.now());
    const busy = () =>
      performance.now() - last < BUSY_MS || document.querySelector("[role=dialog]") !== null;
    const off = onCosmic((event) => {
      if (event.type !== "goal_completed" || (event.device && busy())) return;
      if (calm() || !skyPlace().drawn || document.hidden) return;
      if (timer) clearTimeout(timer);
      root().dataset.aside = "";
      setUniverseState({
        view: {
          ...viewAt("home", 0.5, 0.5, {
            ms: 1800,
            fill: phone() ? 0.85 : 0.62,
            exposure: 1.05,
          }),
          shiftX: phone() ? 0 : 0.12,
          shiftY: 0.02,
        },
      });
      timer = setTimeout(back, ASIDE_MS);
      grace = setTimeout(() => {
        window.addEventListener("pointerdown", back, true);
        window.addEventListener("keydown", back, true);
      }, ASIDE_GRACE_MS);
    });
    for (const e of WAKES) window.addEventListener(e, touched, { passive: true, capture: true });
    return () => {
      off();
      back();
      for (const e of WAKES) window.removeEventListener(e, touched, { capture: true });
    };
  }, [wanted]);
}

/** A running timer that is left alone: everything but the eclipse goes away. */
const CINEMA_AFTER_MS = 5000;
/** The timer itself; Space works it too (focus-page.tsx). */
const TIMER = '.sp-stage :is([data-universe-ring], [data-testid="timer-controls"])';
/** How long a mouse on its way to the timer has to get there. */
const REACH_MS = 700;

const onTimer = (e: Event): boolean =>
  e instanceof KeyboardEvent
    ? e.key === " " || (e.key === "Enter" && onTimerAt(e.target))
    : onTimerAt(e.target);
const onTimerAt = (at: EventTarget | null): boolean =>
  at instanceof Element && at.closest(TIMER) !== null;

/**
 * It is entered while the timer runs, and stays for whoever pauses, resumes, skips or ends it
 * there. Everything else that is touched brings the page back.
 */
function useCinema(here: boolean, running: boolean): void {
  const runs = useRef(running);
  const wait = useRef(() => {});
  useEffect(() => {
    runs.current = running;
    if (running) wait.current();
  }, [running]);
  useEffect(() => {
    if (!here) return;
    let timer: ReturnType<typeof setTimeout>;
    let reach: ReturnType<typeof setTimeout> | null = null;
    const inside = () => root().hasAttribute("data-cinema");
    const enter = () => {
      if (!runs.current || inside()) return;
      const stage = document.querySelector<HTMLElement>(".sp-stage");
      const ring = stage?.querySelector("[data-universe-ring]");
      // Someone reading a sheet, or with the keyboard in a field, is not away.
      if (!stage || !ring || document.querySelector('[role="dialog"]')) return again();
      const r = ring.getBoundingClientRect();
      const top = r.top - stage.getBoundingClientRect().top;
      const dx = window.innerWidth / 2 - (r.left + r.width / 2);
      const dy = window.innerHeight * 0.46 - (r.top + r.height / 2) + (phone() ? 0 : 12);
      stage.style.transformOrigin = `50% ${r.height / 2 + top}px`;
      stage.style.transform = `translate(${dx}px, ${dy}px) scale(${phone() ? 1.06 : 1.22})`;
      root().dataset.cinema = "";
      setUniverseState({
        view: {
          ...viewAt("focus", 0.5, 0.46, {
            ms: 1500,
            fill: phone() ? 2 : 1.25,
            exposure: 0.85,
            pitch: 0.34,
          }),
          shiftY: 1 - 2 * 0.46 - (phone() ? 0 : 24 / window.innerHeight),
        },
      });
    };
    const stay = () => {
      if (reach) clearTimeout(reach);
      reach = null;
    };
    const leave = () => {
      stay();
      if (!inside()) return;
      delete root().dataset.cinema;
      const stage = document.querySelector<HTMLElement>(".sp-stage");
      if (stage) stage.style.transform = "";
      setUniverseState({ view: null });
    };
    const again = () => {
      clearTimeout(timer);
      timer = setTimeout(enter, CINEMA_AFTER_MS);
    };
    wait.current = again;
    const stir = (e: Event) => {
      if (inside()) {
        if (onTimer(e)) return stay();
        if (e.type === "pointermove") {
          reach ??= setTimeout(() => {
            leave();
            again();
          }, REACH_MS);
          return;
        }
        leave();
      }
      again();
    };
    again();
    for (const e of WAKES) window.addEventListener(e, stir, { passive: true, capture: true });
    return () => {
      wait.current = () => {};
      clearTimeout(timer);
      leave();
      for (const e of WAKES) window.removeEventListener(e, stir, { capture: true });
    };
  }, [here]);
}

/** Longest delay a timer can take; later dates are looked at again the next time the app opens. */
const MAX_DELAY = 2 ** 31 - 1;

/** The moment a date you were counting down to is here, while you are looking. */
function useArrivals(events: readonly CountdownEvent[], tz: string): void {
  useEffect(() => {
    const now = serverNow();
    const next = events
      .map((e) => ({ id: e.id, at: eventInstant(e, tz) }))
      .filter((e) => e.at > now)
      .sort((a, b) => a.at - b.at)[0];
    if (!next || next.at - now > MAX_DELAY) return;
    const t = setTimeout(
      () => emitCosmic({ type: "event_arrived", id: next.id }),
      next.at - now + 50,
    );
    return () => clearTimeout(t);
  }, [events, tz]);
}

/** Keeps the interface lit, and gives the great moments the whole screen. Renders nothing. */
export function Lighting() {
  const settings = useSettings();
  const pathname = usePath();
  const focus = useFocus()?.state;
  const { rows: events } = useCollection("sp_events");
  const running = Boolean(focus && isBlockingActive(focus) && focus.status === "running");

  useEffect(() => {
    let stop = () => {};
    let gone = false;
    void loadLight()
      .then((light) => {
        if (gone) return;
        const glass = light.startGlass();
        const conductor = light.startConductor();
        stop = () => {
          glass();
          conductor();
        };
      })
      .catch(() => {});
    return () => {
      gone = true;
      stop();
    };
  }, []);

  useAside(settings?.sky_aside ?? true);
  useCinema(pathname === "/focus" && (settings?.sky_aside ?? true), running);
  useArrivals(events, useTimeZone());
  return null;
}
