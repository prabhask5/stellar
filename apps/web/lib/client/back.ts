import { useEffect, useRef } from "react";

/**
 * Back, while something lies over the page, takes that away and nothing else: the page stays,
 * and so does what was typed (whoever closes it saves as ever). The history has no entry for what
 * is open, so the step is taken back at once, before the router hears of it.
 */
type Layer = () => void;
const open: Layer[] = [];
/** Over all of them, whenever they came. */
const above: Layer[] = [];
/** One that the app takes itself: the router is to hear of it, whatever lies over the page. */
let own = false;
/** The step that undoes one; it is nobody's either. */
let undoing: ReturnType<typeof setTimeout> | null = null;

function onPop(event: PopStateEvent): void {
  if (own) return void (own = false);
  if (undoing) {
    clearTimeout(undoing);
    undoing = null;
    event.stopImmediatePropagation();
    return;
  }
  const top = above.at(-1) ?? open.at(-1);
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
export function useBack(active: boolean, close: () => void, isAbove = false): void {
  const now = useRef(close);
  useEffect(() => {
    now.current = close;
  });
  useEffect(() => {
    if (!active) return;
    const layer = () => now.current();
    const all = isAbove ? above : open;
    all.push(layer);
    return () => void all.splice(all.indexOf(layer), 1);
  }, [active, isAbove]);
}

/** The step of a control of the app's own, wherever it leads. */
export function goBack(): void {
  own = true;
  window.history.back();
}

const LIST_KEY = "sp-list-opened";
/** A list is opened by its address: closing it goes back to where that was done, and leaves no step behind. */
export function openedList(search: string): void {
  try {
    sessionStorage.setItem(LIST_KEY, search);
  } catch {
    // It is then closed by another address, which is right as well.
  }
}
/** Goes back from a list that was opened in this tab. One that was led to has nothing to go back to. */
export function closedList(): boolean {
  try {
    if (sessionStorage.getItem(LIST_KEY) !== window.location.search) return false;
    sessionStorage.removeItem(LIST_KEY);
  } catch {
    return false;
  }
  goBack();
  return true;
}
