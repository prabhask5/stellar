/**
 * The galaxy is the lamp. Every pane of glass catches its light on the side that faces it,
 * and what happens out there comes back as a ring of light that crosses the glass.
 */
import { onSkyPlace, skyPlace } from "@stellar/universe/state";
import { play } from "../motion";

export const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));

/** The middle of the galaxy, in viewport pixels; `inside` keeps it on the screen. */
export function heart(inside = false): [x: number, y: number] {
  const { x, y } = skyPlace();
  return inside
    ? [clamp(x, 0.02, 0.98) * window.innerWidth, clamp(y, 0.02, 0.98) * window.innerHeight]
    : [x * window.innerWidth, y * window.innerHeight];
}

/** Panes on the screen (or nearly), with where they are. */
export function panes(root: ParentNode = document): [el: HTMLElement, rect: DOMRect][] {
  const out: [HTMLElement, DOMRect][] = [];
  for (const el of root.querySelectorAll<HTMLElement>(".glass")) {
    const rect = el.getBoundingClientRect();
    if (rect.bottom < -80 || rect.top > window.innerHeight + 80 || rect.width === 0) continue;
    if (el.closest(".sp-ghost")) continue;
    out.push([el, rect]);
  }
  return out;
}

/** How far a point is from the nearest edge of a box. */
export const reach = (r: DOMRect, x: number, y: number): number =>
  Math.hypot(clamp(x, r.left, r.right) - x, clamp(y, r.top, r.bottom) - y);

const lit = new WeakMap<Element, [number, number]>();

function relight(): void {
  frame = 0;
  const [x, y] = heart();
  // All reads first, then all writes: one layout however many panes there are.
  const seen = panes();
  for (const [el, rect] of seen) {
    const at: [number, number] = [Math.round(x - rect.left), Math.round(y - rect.top)];
    const was = lit.get(el);
    // Under two pixels nobody can tell, and a pane that is not touched is not painted again.
    if (was && Math.abs(was[0] - at[0]) < 2 && Math.abs(was[1] - at[1]) < 2) continue;
    lit.set(el, at);
    el.style.setProperty("--lx", `${at[0]}px`);
    el.style.setProperty("--ly", `${at[1]}px`);
  }
}

let frame = 0;
/** Lights the glass again in the next frame, however often it is asked. */
export function light(): void {
  frame ||= requestAnimationFrame(relight);
}

/** At once: for a page that is about to be painted for the first time. */
export function lightNow(): void {
  if (frame) cancelAnimationFrame(frame);
  relight();
}

/** Keeps the glass lit while the sky, the page or the window moves. */
export function startGlass(): () => void {
  const offSky = onSkyPlace(light);
  const dom = new MutationObserver(light);
  dom.observe(document.body, { childList: true, subtree: true });
  const size = new ResizeObserver(light);
  size.observe(document.body);
  window.addEventListener("scroll", light, { passive: true, capture: true });
  window.addEventListener("resize", light);
  light();
  return () => {
    offSky();
    dom.disconnect();
    size.disconnect();
    window.removeEventListener("scroll", light, { capture: true });
    window.removeEventListener("resize", light);
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  };
}

/** A ring of light from the galaxy, over every pane as it reaches it. */
export function wave(color = "var(--sp-champagne)", power = 1, delay = 0): void {
  if (document.documentElement.dataset.tier === "low") return;
  const [x, y] = heart();
  for (const [el, rect] of panes()) {
    el.style.setProperty("--fc", color);
    play(el, [{ "--fl": 0 }, { "--fl": power, offset: 0.22, easing: "ease-out" }, { "--fl": 0 }], {
      duration: 1300,
      delay: delay + reach(rect, x, y) * 0.75,
      easing: "ease-in",
    });
  }
}
