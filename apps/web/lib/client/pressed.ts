/** The last thing that was pressed, so a sheet can grow out of it. One passive listener. */
let last: { el: HTMLElement; at: number } | null = null;

/** What stands for a press: the tile it was in, else the row, the pane or the control itself. */
const TILE = ".sp-tile";
const CONTROL = "[data-flip], button, a[href]";
const RECENT_MS = 1200;

const remember = (e: Event) => {
  const at = e.target as Element | null;
  const el = at?.closest<HTMLElement>(TILE) ?? at?.closest<HTMLElement>(CONTROL);
  last = el ? { el, at: performance.now() } : null;
};

if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", remember, { passive: true, capture: true });
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Enter" || e.key === " ") remember(e);
    },
    { passive: true, capture: true },
  );
}

/** The element behind what is opening now, when a press opened it and it is on the screen. */
export function pressed(): HTMLElement | null {
  if (!last || performance.now() - last.at > RECENT_MS || !last.el.isConnected) return null;
  const r = last.el.getBoundingClientRect();
  return r.width > 0 && r.bottom > 0 && r.top < window.innerHeight ? last.el : null;
}
