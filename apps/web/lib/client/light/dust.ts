/**
 * While data loads, a page shows its own shape in dust, and one comet flies over all of it
 * and lights what it passes. When the answer comes the comet bursts where it is; its light
 * spreads over the page, and dust becomes words where it reaches them.
 *
 * A page that is waiting is laid out with sample rows that nobody can see (`.sp-ink` is
 * hidden and out of the accessibility tree). The dust is measured from them, so it has the
 * shape of the real thing and nothing moves when the real thing arrives.
 */
import { calm, OUT, play } from "../motion";
import { clamp, light, reach } from "./glass";
import { grow } from "./stage";

type Bone = [x: number, y: number, w: number, h: number, radius: number];

/** What is drawn as one shape: text line by line, pictures as circles, `data-bone` as a block. */
function bones(ink: Element, origin: DOMRect): Bone[] {
  const out: Bone[] = [];
  const box = (r: DOMRect, round: number | null, radius = 8) => {
    if (r.width < 3 || r.height < 1) return;
    const w = round ? Math.min(r.width, r.height) * round : r.width;
    const h = round ? w : r.height;
    out.push([
      r.left - origin.left + (r.width - w) / 2,
      r.top - origin.top + (r.height - h) / 2,
      w,
      h,
      round ? w / 2 : Math.min(radius, h / 2),
    ]);
  };
  const visit = (el: Element) => {
    if (el.classList.contains("sr-only")) return;
    const bone = el.getAttribute("data-bone");
    if (bone === "none") return;
    if (bone)
      return box(el.getBoundingClientRect(), Number(bone) || null, bone === "tile" ? 14 : 8);
    if (el instanceof SVGElement) return box(el.getBoundingClientRect(), 0.92);
    for (const node of el.childNodes) {
      if (node instanceof Element) visit(node);
      else if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
        const line = document.createRange();
        line.selectNodeContents(node);
        for (const r of line.getClientRects()) {
          const h = Math.min(r.height * 0.56, 24);
          if (r.width >= 3)
            out.push([
              r.left - origin.left,
              r.top - origin.top + (r.height - h) / 2,
              r.width,
              h,
              h / 2,
            ]);
        }
      }
    }
  };
  visit(ink);
  return out;
}

const mask = (r: DOMRect, shapes: Bone[]): string => {
  const rects = shapes
    .map((q) => q.map((n) => n.toFixed(1)))
    .map(([x, y, w, h, rx]) => `<rect x='${x}' y='${y}' width='${w}' height='${h}' rx='${rx}'/>`)
    .join("");
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${r.width}' height='${r.height}'>${rects}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
};

const LOOP_MS = 3700;

interface Step {
  x: number;
  y: number;
  angle: number;
  offset: number;
}

/** Twice across the page, once rising and once falling, with a breath in between. */
function orbit(): Step[] {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const nav = document.querySelector("[data-universe-nav]")?.getBoundingClientRect();
  const left = (nav && nav.height > nav.width ? nav.width : 0) - 120;
  const lane = (from: number, to: number, bend: number) =>
    Array.from({ length: 17 }, (_, i) => {
      const t = i / 16;
      return [
        left + (W + 300 - left) * t,
        H * (from + (to - from) * t - bend * Math.sin(Math.PI * t)),
      ] as const;
    });
  const path = [...lane(0.86, 0.3, 0.2), ...lane(0.3, 0.9, 0.12)];
  return path.map(([x, y], i) => {
    const last = i % 17 === 16;
    const [nx, ny] = path[last ? i : i + 1]!;
    const [px, py] = last ? path[i - 1]! : [x, y];
    return {
      x,
      y,
      angle: Math.atan2(ny - py, nx - px),
      offset: Math.floor(i / 17) * 0.5 + ((i % 17) / 16) * 0.4995,
    };
  });
}

interface Asleep {
  root: HTMLElement;
  comet: HTMLElement | null;
  /** Everything the comet's place is written on. */
  lit: HTMLElement[];
  running: Animation[];
}
let asleep: Asleep | null = null;

const place = (el: HTMLElement) => {
  const r = el.getBoundingClientRect();
  el.style.setProperty("--ox", `${r.left}px`);
  el.style.setProperty("--oy", `${r.top}px`);
};

export const waiting = (): boolean => asleep !== null;

/** Turns what a page has not got yet into dust. */
export function sleep(root: HTMLElement): void {
  if (asleep) {
    if (asleep.root === root) return;
    wake(true);
  }
  const cards = [...root.querySelectorAll<HTMLElement>(".glass")].filter(
    (c) => c.querySelector(".sp-ink") && c.getBoundingClientRect().top < window.innerHeight,
  );
  const lit: HTMLElement[] = [];
  for (const card of cards) {
    const r = card.getBoundingClientRect();
    const inks = [...card.querySelectorAll<HTMLElement>(".sp-ink")].filter(
      (ink) => !ink.parentElement?.closest(".sp-ink"),
    );
    const dust = document.createElement("div");
    dust.className = "sp-dust";
    dust.setAttribute("aria-hidden", "true");
    const shapes = document.createElement("i");
    shapes.style.setProperty(
      "--m",
      mask(
        r,
        inks.flatMap((ink) => bones(ink, r)),
      ),
    );
    dust.append(shapes);
    card.append(dust);
    place(card);
    card.dataset.dusty = "";
    lit.push(card, shapes);
  }
  let comet: HTMLElement | null = null;
  let running: Animation[] = [];
  if (calm()) {
    // Nothing flies; the dust is simply lit from above.
    for (const el of lit) {
      el.style.setProperty("--mx", `${window.innerWidth / 2}px`);
      el.style.setProperty("--my", `${window.innerHeight / 3}px`);
    }
  } else {
    comet = document.createElement("div");
    comet.className = "sp-comet";
    comet.setAttribute("aria-hidden", "true");
    document.body.append(comet);
    const steps = orbit();
    const timing = { duration: LOOP_MS, iterations: Infinity, easing: "linear" };
    const light = steps.map((s) => ({ "--mx": `${s.x}px`, "--my": `${s.y}px`, offset: s.offset }));
    running = [
      comet.animate(
        steps.map((s) => ({
          transform: `translate(${s.x}px, ${s.y}px) rotate(${s.angle}rad)`,
          offset: s.offset,
        })),
        timing,
      ),
      ...lit.map((el) => el.animate(light, timing)),
    ];
  }
  asleep = { root, comet, lit, running };
}

/** Where the comet is now. */
function cometAt({ comet }: Asleep): [number, number] {
  if (!comet) return [window.innerWidth / 2, window.innerHeight / 3];
  const at = new DOMMatrix(getComputedStyle(comet).transform);
  return [clamp(at.e, 0, window.innerWidth), clamp(at.f, 0, window.innerHeight)];
}

/** Takes the dust away. */
function sweep(root: HTMLElement): void {
  root.querySelectorAll(".sp-dust").forEach((d) => d.remove());
  for (const el of root.querySelectorAll<HTMLElement>("[data-dusty], [data-opening]")) {
    delete el.dataset.dusty;
    delete el.dataset.opening;
    for (const name of ["--mx", "--my", "--ox", "--oy"]) el.style.removeProperty(name);
  }
  light();
}

const OPEN_MS = 1150;

/** The answer is here (the page already holds it). `now` skips the show: the owner went elsewhere. */
export function wake(now = false): void {
  if (!asleep) return;
  const was = asleep;
  asleep = null;
  const { root, comet, running } = was;
  const [x, y] = cometAt(was);
  for (const a of running) a.cancel();
  if (now || calm() || !root.isConnected || document.hidden) {
    comet?.remove();
    sweep(root);
    return;
  }
  const here = `translate(${x}px, ${y}px)`;
  if (comet) {
    comet.style.transform = here;
    comet.animate(
      [
        { transform: `${here} scale(1)`, opacity: 1 },
        { transform: `${here} scale(5)`, opacity: 0 },
      ],
      { duration: 620, easing: OUT, fill: "forwards" },
    ).onfinish = () => comet.remove();
  }
  const far =
    Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)) + 240;
  const opening: HTMLElement[] = [];
  for (const card of root.querySelectorAll<HTMLElement>(".glass")) {
    const r = card.getBoundingClientRect();
    if (r.top > window.innerHeight || r.bottom < 0) continue;
    card.style.setProperty("--fc", "var(--sp-champagne)");
    play(card, [{ "--fl": 0 }, { "--fl": 1, offset: 0.2 }, { "--fl": 0 }], {
      duration: 1100,
      delay: (reach(r, x, y) / far) * 800,
    });
    for (const el of card.querySelectorAll<HTMLElement>(".sp-ink, .sp-dust")) {
      if (el.parentElement?.closest(".sp-ink")) continue;
      place(el);
      el.style.setProperty("--mx", `${x}px`);
      el.style.setProperty("--my", `${y}px`);
      el.dataset.opening = "";
      opening.push(el);
    }
    // The dust that is left keeps the light it had.
    const shapes = card.querySelector<HTMLElement>(".sp-dust > i");
    shapes?.style.setProperty("--mx", `${x}px`);
    shapes?.style.setProperty("--my", `${y}px`);
    delete card.dataset.dusty;
  }
  light();
  grow(root, 180, false);
  const spread = opening.map((el) =>
    el.animate([{ "--rev": "0px" }, { "--rev": `${far}px` }], {
      duration: OPEN_MS,
      easing: "cubic-bezier(0.3, 0.2, 0.5, 1)",
      fill: "forwards",
    }),
  );
  void Promise.allSettled(spread.map((a) => a.finished)).then(() => {
    for (const a of spread) a.cancel();
    // Another wait may have begun meanwhile; its dust stays.
    if (asleep?.root !== root) sweep(root);
  });
}

/** No answer: the comet burns out and the shapes stay. */
export function burnOut(): void {
  if (!asleep) return;
  const { comet, lit, running } = asleep;
  for (const a of running.slice(1)) a.cancel();
  for (const el of lit) el.style.setProperty("--mx", "-900px");
  const at = comet && getComputedStyle(comet).transform;
  running[0]?.cancel();
  asleep.running = [];
  asleep.comet = null;
  if (!comet) return;
  comet.style.transform = at ?? "";
  const out = play(comet, [{ opacity: 1 }, { opacity: 0 }], { duration: 700, fill: "forwards" });
  if (out) out.onfinish = () => comet.remove();
  else comet.remove();
}
