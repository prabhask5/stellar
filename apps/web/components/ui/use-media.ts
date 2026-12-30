"use client";

import { useEffect, useSyncExternalStore } from "react";
import { WIDE } from "@/lib/client/wide";

/** Subscribes to a media query. False during SSR and the first client render. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** From 900px, and on a phone held sideways: sheets become centred dialogs, the tab bar becomes a rail. */
export const useIsWide = () => useMediaQuery(WIDE);
/**
 * Room for a popover beside its trigger: a wide and reasonably tall viewport. A phone held
 * sideways is wide but only ~390px high, where a calendar or emoji grid cannot fit next to
 * anything; pickers open in a sheet there, as they do on a phone held upright.
 */
export const usePopoverFits = () => useMediaQuery("(min-width: 900px) and (min-height: 600px)");
/** ≥1200px: sidebar and multi-column layouts. */
export const useIsDesktop = () => useMediaQuery("(min-width: 1200px)");
export const useIsTouch = () => useMediaQuery("(pointer: coarse)");
export const useReducedMotionPref = () => useMediaQuery("(prefers-reduced-motion: reduce)");

const never = () => () => {};
/**
 * False on the server and while its markup is being hydrated, true from then on. A page that
 * is navigated to is true in its very first render, so it is whole when it arrives.
 */
export function useMounted(): boolean {
  return useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
}

/** Told to the window when `--kb` has changed. */
export const KEYBOARD = "sp-keyboard";

/**
 * Keeps `--kb` (on-screen keyboard height) current from visualViewport so
 * sheets and the quick-add bar stay above the iOS keyboard without layout jumps.
 */
export function useKeyboardInset(): void {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let frame = 0;
    let was = "";
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const hidden = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
        // Small differences are browser chrome, not a keyboard.
        const now = hidden > 120 ? `${Math.round(hidden)}px` : "0px";
        if (now === was) return;
        was = now;
        document.documentElement.style.setProperty("--kb", now);
        document.documentElement.toggleAttribute("data-keyboard", hidden > 120);
        window.dispatchEvent(new Event(KEYBOARD));
      });
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      cancelAnimationFrame(frame);
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);
}
