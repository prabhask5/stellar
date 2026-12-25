"use client";

import { useCallback, useSyncExternalStore } from "react";
import { isDemo } from "./demo";

const listeners = new Set<() => void>();
/** The demo's own, for as long as its tab is open: the owner's are not its to change. */
const played = new Map<string, string>();

export function forgetPlayed(): void {
  played.clear();
  for (const l of listeners) l();
}

function read(key: string): string | null {
  if (isDemo()) return played.get(key) ?? null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** A small device-local preference (view toggles and the like), kept in localStorage. */
export function useLocalPref<T extends string>(key: string, fallback: T): [T, (value: T) => void] {
  const value = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      window.addEventListener("storage", l);
      return () => {
        listeners.delete(l);
        window.removeEventListener("storage", l);
      };
    },
    () => (read(key) as T | null) ?? fallback,
    () => fallback,
  );
  const set = useCallback(
    (next: T) => {
      try {
        if (isDemo()) played.set(key, next);
        else localStorage.setItem(key, next);
      } catch {
        // storage unavailable: the preference lasts for this render only
      }
      for (const l of listeners) l();
    },
    [key],
  );
  return [value, set];
}

/** "Show completed" is remembered per view. */
export function useShowCompleted(
  view: string,
  defaultOn = false,
): [boolean, (on: boolean) => void] {
  const [raw, setRaw] = useLocalPref<"1" | "0">(`sp-show-completed:${view}`, defaultOn ? "1" : "0");
  return [raw === "1", (on) => setRaw(on ? "1" : "0")];
}
