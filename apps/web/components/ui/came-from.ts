import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Where the keyboard was when something opened over the page. When that goes, it is there again,
 * unless it went somewhere else by itself meanwhile. (Radix only gives it back to a trigger of its own.)
 */
export function useCameFrom(): () => void {
  // As the first render is made: a field in what opens takes the focus before any effect.
  const [came] = useState(() => (typeof document === "undefined" ? null : document.activeElement));
  return () => {
    const now = document.activeElement;
    if (now && now !== document.body && now.isConnected && !now.closest("[inert]")) return;
    if (!(came instanceof HTMLElement) || came === document.body || !came.isConnected) return;
    // A field would bring the keyboard of a phone up again, which nobody asked for.
    if (came.matches("input, textarea") && matchMedia("(pointer: coarse)").matches) return;
    came.focus({ preventScroll: true });
  };
}

/** The same for what is no sheet: it stands in it, and does this when that goes. */
export function GivesBack(): null {
  const goBack = useCameFrom();
  const latest = useRef(goBack);
  useLayoutEffect(() => {
    latest.current = goBack;
  });
  useEffect(() => () => void setTimeout(() => latest.current()), []);
  return null;
}

/** Escape ends this first (a number that is written, a row that is carried) and not what it is in. */
export const ownEscape = { "data-escape": "" };
export const escapeIsTaken = (): boolean =>
  document.activeElement?.closest("[data-escape]") != null ||
  document.documentElement.dataset.carries !== undefined;
