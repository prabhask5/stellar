import { isRushed } from "./clock";

/**
 * The one who uses the app while you watch: a fingertip on a phone, a pointer on a computer. It
 * goes from one thing to the next at the pace of a calm hand, and is seen only while it is busy.
 */
const IDLE_MS = 1100;
/** How slow a journey goes: 1 as it is meant, less in a test, and next to nothing on a jump. */
export const quick = (): number =>
  isRushed() ? 0.01 : Number(sessionStorage.getItem("sp-demo-quick") ?? 0) || 1;
const frame = () => new Promise<number>(requestAnimationFrame);
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
/** Slow, quick, slow: how a hand moves. */
export const ease = (t: number): number => t * t * t * (t * (6 * t - 15) + 10);

export function makeGhost() {
  const touch = window.matchMedia("(pointer: coarse)").matches;
  const el = document.createElement("i");
  el.setAttribute("data-demo-tools", "");
  el.ariaHidden = "true";
  el.className = "sp-hand";
  el.dataset.kind = touch ? "finger" : "pointer";
  let x = window.innerWidth * 0.62;
  let y = window.innerHeight * 0.72;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const at = (nx: number, ny: number) => {
    x = nx;
    y = ny;
    el.style.translate = `${x}px ${y}px`;
  };
  at(x, y);
  document.body.append(el);
  const show = () => {
    clearTimeout(idle);
    el.dataset.seen = "";
    idle = setTimeout(() => delete el.dataset.seen, IDLE_MS * Math.min(2, quick()));
  };

  return {
    at: (nx: number, ny: number) => (show(), at(nx, ny)),
    async to(nx: number, ny: number, signal: AbortSignal, brisk = false): Promise<void> {
      if (isRushed()) return at(nx, ny);
      const [fromX, fromY] = [x, y];
      const far = Math.hypot(nx - fromX, ny - fromY);
      const ms = clamp((brisk ? 90 : 260) + far * (brisk ? 0.7 : 0.95), 90, 900) * quick();
      const began = performance.now();
      show();
      for (let t = 0; t < 1 && !signal.aborted;) {
        t = Math.min(1, ((await frame()) - began) / ms);
        const f = ease(Math.max(0, t));
        // Not along a ruler.
        const bow = Math.sin(Math.PI * f) * Math.min(26, far * 0.06);
        at(fromX + (nx - fromX) * f + bow, fromY + (ny - fromY) * f - bow * 0.5);
        show();
      }
    },
    down() {
      show();
      el.dataset.down = "";
    },
    up() {
      show();
      delete el.dataset.down;
      if (isRushed()) return;
      const ring = document.createElement("i");
      ring.className = "sp-hand-ring";
      ring.setAttribute("data-demo-tools", "");
      ring.style.translate = `${x}px ${y}px`;
      ring.addEventListener("animationend", () => ring.remove());
      setTimeout(() => ring.remove(), 900);
      document.body.append(ring);
    },
    gone() {
      clearTimeout(idle);
      el.remove();
    },
  };
}
export type Ghost = ReturnType<typeof makeGhost>;

/** What an element scrolls in: the inside of a sheet, or the page. */
export function scrollerOf(el: Element): Element {
  for (let at = el.parentElement; at && at !== document.body; at = at.parentElement)
    if (at.scrollHeight > at.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(at).overflowY))
      return at;
  return document.scrollingElement!;
}

/** Scrolls as a hand does: it sets off, glides, and comes to rest. */
export async function glide(
  scroller: Element,
  to: number,
  signal: AbortSignal,
  ms?: number,
): Promise<void> {
  const from = scroller.scrollTop;
  const end = clamp(to, 0, scroller.scrollHeight - scroller.clientHeight);
  const way = end - from;
  if (Math.abs(way) < 3) return;
  if (isRushed()) return void scroller.scrollTo({ top: end, behavior: "instant" });
  const time = (ms ?? clamp(420 + Math.abs(way) * 0.55, 420, 1300)) * quick();
  const began = performance.now();
  for (let t = 0; t < 1 && !signal.aborted;) {
    t = Math.min(1, ((await frame()) - began) / time);
    scroller.scrollTo({ top: from + way * ease(Math.max(0, t)), behavior: "instant" });
  }
}
