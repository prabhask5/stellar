/**
 * The galaxy is the lamp. Every pane of glass catches its light on the side that faces it,
 * and what happens out there comes back as a ring of light that crosses the glass.
 */
import { onSkyPlace, setSkyPanes, skyHeading, skyPlace } from "@stellar/universe/state";
import { play } from "../motion";

export const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));

/** The middle of the galaxy, in viewport pixels; `inside` keeps it on the screen. */
export function heart(inside = false): [x: number, y: number] {
  const { x, y } = skyPlace();
  return inside
    ? [clamp(x, 0.02, 0.98) * window.innerWidth, clamp(y, 0.02, 0.98) * window.innerHeight]
    : [x * window.innerWidth, y * window.innerHeight];
}

/** Panes on the screen (or up to `near` pixels from it), with where they are. */
export function panes(root: ParentNode = document, near = 80): [el: HTMLElement, rect: DOMRect][] {
  const out: [HTMLElement, DOMRect][] = [];
  for (const el of root.querySelectorAll<HTMLElement>(".glass")) {
    const rect = el.getBoundingClientRect();
    if (rect.bottom < -near || rect.top > window.innerHeight + near || rect.width === 0) continue;
    if (el.closest(".sp-ghost")) continue;
    out.push([el, rect]);
  }
  return out;
}

/** How far a point is from the nearest edge of a box. */
export const reach = (r: DOMRect, x: number, y: number): number =>
  Math.hypot(clamp(x, r.left, r.right) - x, clamp(y, r.top, r.bottom) - y);

/** Where the light was when a pane was lit, and how large the pane was. */
const lit = new WeakMap<Element, [x: number, y: number, w: number, h: number]>();
/** How round panes are: asked once, for it takes the browser a look at the whole style. */
let round = new WeakMap<Element, number>();

function radius(el: Element, r: DOMRect): number {
  let own = round.get(el);
  if (own === undefined)
    round.set(el, (own = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0));
  return Math.min(own, r.height / 2, r.width / 2);
}

/** Under this many pixels nobody can tell, and a pane that is not touched is not painted again. */
const STEP = 6;
/** And how much a pane has grown or shrunk before its rim is told. */
const SIZE_STEP = 2;
/**
 * While the page scrolls the light follows a few times a second, and exactly once it has stopped:
 * a long list would be painted again in every frame, for a difference nobody sees in passing.
 */
const SCROLL_STEP = 96;
const SCROLL_EVERY_MS = 160;
let scrolling: ReturnType<typeof setTimeout> | null = null;
let followed = 0;

function onScroll(): void {
  if (scrolling) clearTimeout(scrolling);
  scrolling = setTimeout(() => {
    scrolling = null;
    light();
  }, SCROLL_EVERY_MS);
  const now = performance.now();
  if (now - followed < SCROLL_EVERY_MS) return;
  followed = now;
  light();
}

function onResize(): void {
  round = new WeakMap();
  light();
}

/** Where panes that are on their way will stand: lit for there, once, and not for every step. */
let resting: WeakMap<Element, DOMRect> | null = null;
let arriving: ReturnType<typeof setTimeout> | null = null;

function relight(): void {
  frame = 0;
  const goal = skyHeading();
  const [x, y] = goal ? [goal.x * window.innerWidth, goal.y * window.innerHeight] : heart();
  if (goal && !arriving)
    // Once it is there, from where it really stands: the page may have been scrolled meanwhile.
    arriving = setTimeout(
      () => {
        arriving = null;
        light();
      },
      goal.until - performance.now() + 60,
    );
  // All reads first, then all writes: one layout however many panes there are.
  // Those that a scroll may bring before the next look are lit and frosted already.
  const seen = panes(document, 360);
  tellSky(seen);
  const step = scrolling ? SCROLL_STEP : STEP;
  const radii = new Map(seen.map(([el, now]) => [el, radius(el, resting?.get(el) ?? now)]));
  // As they are laid out: on its way in a card is drawn a little smaller than it is.
  const sizes = new Map(seen.map(([el]) => [el, [el.offsetWidth, el.offsetHeight] as const]));
  for (const [el, now] of seen) {
    const rect = resting?.get(el) ?? now;
    const [w, h] = sizes.get(el)!;
    const at: [number, number] = [Math.round(x - rect.left), Math.round(y - rect.top)];
    const was = lit.get(el);
    const moved = !was || Math.abs(was[0] - at[0]) >= step || Math.abs(was[1] - at[1]) >= step;
    const sized = !was || Math.abs(was[2] - w) >= SIZE_STEP || Math.abs(was[3] - h) >= SIZE_STEP;
    if (!moved && !sized) continue;
    lit.set(el, [...at, w, h]);
    el.style.setProperty("--lx", `${at[0]}px`);
    el.style.setProperty("--ly", `${at[1]}px`);
    if (!sized) continue;
    // The far corners of the rim have their light from here (`glass` in nebula.css).
    el.style.setProperty("--gw", `${Math.round(w)}px`);
    el.style.setProperty("--gh", `${Math.round(h)}px`);
    el.style.setProperty("--gr", `${radii.get(el)}px`);
  }
}

let frame = 0;
/** Lights the glass again in the next frame, however often it is asked. */
export function light(): void {
  frame ||= requestAnimationFrame(relight);
}

/** While one of these is on the page, its glass is not to be seen. */
const HIDDEN = [
  "data-aside",
  "data-cinema",
  "data-away",
  "data-fullscreen",
  "data-locked",
] as const;
/** The step between two cards that arrive (see `arrive` in stage.ts). */
const COMES = { first: 110, step: 34 } as const;
let told: string | null = null;

/**
 * Tells the sky where the glass is: it frosts what is behind (`renderer/frost.ts`), instead of
 * the browser doing it for every card in every frame. Glass inside glass has nothing of its own
 * to blur, and what lies over the page (sheets, menus) is still the browser's.
 */
function tellSky(seen: readonly [HTMLElement, DOMRect][]): void {
  const root = document.documentElement;
  const hidden = HIDDEN.some((name) => root.hasAttribute(name));
  const out: number[] = [];
  if (!hidden) {
    const add = (el: Element, r: DOMRect, stays: boolean, wait: number) =>
      out.push(r.left, r.top, r.width, r.height, radius(el, r), stays ? 1 : 0, wait);
    const side = document.querySelector(".sp-side");
    const at = side?.getBoundingClientRect();
    if (side && at && at.width > 0) add(side, at, true, 0);
    let i = 0;
    // Those on the screen first: there is room for so many and no more.
    const off = ({ top, bottom }: DOMRect) => bottom < 0 || top > window.innerHeight;
    for (const [el, now] of [...seen].sort((a, b) => +off(a[1]) - +off(b[1]))) {
      if (!el.closest(".sp-app") || el.parentElement?.closest(".glass")) continue;
      add(
        el,
        resting?.get(el) ?? now,
        false,
        resting ? COMES.first + Math.min(i++, 9) * COMES.step : 0,
      );
    }
    for (const el of document.querySelectorAll(".sp-app .sp-ctl:not(.sp-ctl--play)"))
      add(el, el.getBoundingClientRect(), false, 0);
  }
  // On the page, not on the screen: the sky follows a scroll by itself.
  const down = window.scrollY;
  const now = out.map((v, i) => Math.round(i % 7 === 1 && !out[i + 4] ? v + down : v)).join();
  if (now === told) return;
  told = now;
  setSkyPanes(new Float32Array(out));
}

/** At once: for a page that is about to be painted for the first time. */
export function lightNow(): void {
  if (frame) cancelAnimationFrame(frame);
  relight();
}

/** Panes are about to move to where they stand now. */
export function panesMove(): void {
  resting = new WeakMap(panes());
}

export function panesRest(): void {
  resting = null;
  light();
}

/** The sky tells where it is in every frame it moves; on its way somewhere, that is settled. */
const followSky = (): void => {
  if (!skyHeading() || !arriving) light();
};

/** Keeps the glass lit while the sky, the page or the window moves. */
export function startGlass(): () => void {
  const offSky = onSkyPlace(followSky);
  const dom = new MutationObserver(light);
  dom.observe(document.body, { childList: true, subtree: true });
  // What hides the glass is an attribute of the document.
  const state = new MutationObserver(light);
  state.observe(document.documentElement, { attributes: true, attributeFilter: [...HIDDEN] });
  const size = new ResizeObserver(light);
  size.observe(document.body);
  window.addEventListener("scroll", onScroll, { passive: true, capture: true });
  window.addEventListener("resize", onResize);
  light();
  return () => {
    offSky();
    dom.disconnect();
    state.disconnect();
    // What is still frosted belongs to a page that is gone (the passcode screen has its own card).
    told = null;
    setSkyPanes(new Float32Array(0));
    size.disconnect();
    window.removeEventListener("scroll", onScroll, { capture: true });
    window.removeEventListener("resize", onResize);
    if (frame) cancelAnimationFrame(frame);
    if (arriving) clearTimeout(arriving);
    if (scrolling) clearTimeout(scrolling);
    scrolling = null;
    frame = 0;
    arriving = null;
  };
}

/** How strong a flare is, how long it lasts, and after how long it comes; strongest at `at`. */
interface Flare {
  color: string;
  power: number;
  duration: number;
  delay: number;
  at: number;
}

/** A glow that grows both wider and brighter comes slowly at first, and leaves quickly at first. */
const SWELL = "cubic-bezier(0.3, 0, 0.6, 0.6)";
const FADE = "cubic-bezier(0.3, 0.6, 0.5, 1)";

/**
 * Light that crosses a pane: its rim takes the colour and a glow stands round it. It is painted
 * once, at its strongest, and only fades in and out, so that it costs no frame anything.
 */
export function flare(el: HTMLElement, { color, power, duration, delay, at }: Flare): void {
  const light = document.createElement("i");
  light.className = "sp-flare";
  light.setAttribute("aria-hidden", "true");
  light.style.setProperty("--fc", color);
  light.style.setProperty("--fl", String(power));
  const shown = play(
    light,
    [{ opacity: 0, easing: SWELL }, { opacity: 1, offset: at, easing: FADE }, { opacity: 0 }],
    { duration, delay, fill: "both", easing: "linear" },
  );
  if (!shown) return;
  shining++;
  spent.push(light);
  shown.onfinish = shown.oncancel = () => {
    // All go together: whatever leaves by itself makes the browser sort its layers again.
    if (--shining > 0) return;
    for (const l of spent.splice(0)) l.remove();
  };
  el.append(light);
}
let shining = 0;
const spent: HTMLElement[] = [];

/** A ring of light from the galaxy, over every pane as it reaches it. */
export function wave(color = "var(--sp-champagne)", power = 1, delay = 0): void {
  if (document.documentElement.dataset.tier === "low") return;
  const [x, y] = heart();
  for (const [el, rect] of panes()) {
    flare(el, {
      color,
      power,
      duration: 1300,
      delay: delay + reach(rect, x, y) * 0.75,
      at: 0.4,
    });
  }
}
