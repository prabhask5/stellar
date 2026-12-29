"use client";

import type { Settings } from "@stellar/db";
import { type DateStr, todayIn, type WeekStart } from "@stellar/shared";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import { create } from "zustand";
import { useMounted } from "@/components/ui/use-media";
import { type Collections, type CollectionTable, type FocusCache, keys } from "../cache";
import { serverNow } from "../session";
import { useSync } from "../sync-store";
import { fallbackTimeZone, fetchFocus, fetchSettings, loadCollection } from "./core";

/** True once a session (or the remembered connection details) is available, so queries may run. */
export const useReady = create<{ ready: boolean }>(() => ({ ready: false }));

const EMPTY: readonly never[] = Object.freeze([]);

export function useCollection<T extends CollectionTable>(
  table: T,
): { rows: Collections[T][]; loading: boolean } {
  const ready = useReady((s) => s.ready);
  const q = useQuery({
    queryKey: keys.table(table),
    queryFn: () => loadCollection(table),
    enabled: ready,
  });
  return { rows: q.data ?? (EMPTY as unknown as Collections[T][]), loading: q.data === undefined };
}

/**
 * Whether a page still waits for its data. It cannot do without `main`. For the `rest` it
 * waits only while an answer can come: offline, or with a server that does not answer, what
 * is known can be used, however little of the rest was ever brought to this device.
 */
export function useWaiting(main: boolean, rest: boolean): boolean {
  const mounted = useMounted();
  const hopeless = useSync((s) => !s.online || s.lost);
  return !mounted || main || (rest && !hopeless);
}

export function useSettings(): Settings | undefined {
  const ready = useReady((s) => s.ready);
  return useQuery({
    queryKey: keys.settings,
    queryFn: fetchSettings,
    enabled: ready,
    staleTime: 30 * 60_000,
  }).data;
}

/** The settings once this page has heard of them itself: not what an earlier one has left. */
export function useFreshSettings(): Settings | undefined {
  const settings = useSettings();
  const { dataUpdatedAt } = useQuery({
    queryKey: keys.settings,
    queryFn: fetchSettings,
    enabled: false,
  });
  return dataUpdatedAt >= performance.timeOrigin ? settings : undefined;
}

export function useFocus(): FocusCache | undefined {
  const ready = useReady((s) => s.ready);
  return useQuery({ queryKey: keys.focus, queryFn: fetchFocus, enabled: ready, staleTime: 60_000 })
    .data;
}

// ── clock ───────────────────────────────────────────────────────────────────
// One shared minute tick; components that show "today" or time-of-day subscribe to it.
let minuteNow = Date.now();
const minuteListeners = new Set<() => void>();
let minuteTimer: ReturnType<typeof setInterval> | null = null;

function subscribeMinute(listener: () => void): () => void {
  minuteListeners.add(listener);
  if (!minuteTimer) {
    const tick = () => {
      minuteNow = serverNow();
      for (const l of minuteListeners) l();
    };
    minuteTimer = setInterval(tick, 20_000);
    document.addEventListener("visibilitychange", tick);
  }
  return () => {
    minuteListeners.delete(listener);
  };
}

/** Server-corrected "now", refreshed a few times a minute. Stable during SSR. */
export function useMinute(): number {
  return useSyncExternalStore(
    subscribeMinute,
    () => minuteNow,
    () => 0,
  );
}

const never = () => () => {};
/** False only on the server and while its markup is hydrated. */
const useHydrated = () =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );

export function useTimeZone(): string {
  const settings = useSettings();
  // Server render and hydration use UTC; the remembered or device zone takes over right after.
  const hydrated = useHydrated();
  return settings?.timezone ?? (hydrated ? fallbackTimeZone() : "UTC");
}

export function useWeekStart(): WeekStart {
  const settings = useSettings();
  return settings?.week_start === 0 ? 0 : 1;
}

/**
 * The day a page is drawn for before it is taken over. The pages are drawn once, when the app is
 * built, and the browser has to find them as it would draw them itself, on any day after that.
 */
const DRAWN_FOR: DateStr = "2026-01-07";

/** Today's date in the owner's time zone. Rolls over at midnight without a reload. */
export function useToday(): DateStr {
  const tz = useTimeZone();
  const now = useMinute();
  const hydrated = useHydrated();
  return hydrated ? todayIn(tz, now || serverNow()) : DRAWN_FOR;
}

/**
 * A fast clock for countdowns: re-renders every `intervalMs` while mounted and visible. With
 * `edge`, the moment that is counted down to, also exactly as each whole second passes, so
 * that every device shows the same second.
 */
export function useTick(intervalMs = 250, active = true, edge?: number): number {
  const [now, setNow] = useState(() => serverNow());
  // The clock is read again in the very render that turns ticking on. Otherwise the first
  // frame after Start or Resume is drawn with the time this was last looked at, and the
  // display jumps.
  const [wasActive, setWasActive] = useState(active);
  if (active !== wasActive) {
    setWasActive(active);
    setNow(serverNow());
  }
  useEffect(() => {
    if (!active) return;
    let t: ReturnType<typeof setTimeout>;
    const next = () => {
      const left = edge === undefined ? Infinity : (((edge - serverNow()) % 1000) + 1000) % 1000;
      t = setTimeout(tick, Math.min(intervalMs, left + 1));
    };
    const tick = () => {
      setNow(serverNow());
      next();
    };
    next();
    return () => clearTimeout(t);
  }, [intervalMs, active, edge]);
  return now;
}
