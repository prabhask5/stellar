import { useEffect, useRef } from "react";

/**
 * Back, while something lies over the page, takes that away and nothing else: the page stays,
 * and so does what was typed (whoever closes it saves as ever). The history has no entry for what
 * is open, so the step is taken back at once, before the router hears of it.
 */
type Layer = () => void;
const open: Layer[] = [];
/** The step that undoes one; it is nobody's either. */
let undoing: ReturnType<typeof setTimeout> | null = null;

function onPop(event: PopStateEvent): void {
  if (undoing) {
    clearTimeout(undoing);
    undoing = null;
    event.stopImmediatePropagation();
    return;
  }
  const top = open.at(-1);
  if (!top) return;
  event.stopImmediatePropagation();
  // (Where there is nothing to go forward to, no step comes that could be mistaken for this one.)
  undoing = setTimeout(() => (undoing = null), 700);
  window.history.forward();
  top();
}

if (typeof window !== "undefined") {
  // Asked before the router, which has to hear of it second: not every browser asks those that
  // capture first on the window itself. So this file is loaded first (instrumentation-client.ts).
  window.addEventListener("popstate", onPop, { capture: true });
  // Pages of Settings are told apart by the `#`: neither do they hear of it.
  window.addEventListener("hashchange", (e) => undoing && e.stopImmediatePropagation(), {
    capture: true,
  });
}

/** While `active`, Back is `close`. */
export function useBack(active: boolean, close: () => void): void {
  const now = useRef(close);
  useEffect(() => {
    now.current = close;
  });
  useEffect(() => {
    if (!active) return;
    const layer = () => now.current();
    open.push(layer);
    return () => void open.splice(open.indexOf(layer), 1);
  }, [active]);
}
