// Turns a page into something that can be filmed frame by frame: its clock, its timers, its
// frames and every animation in it move only when the test says so. The same is done to the
// approved design and to the app, so the same moment can be photographed in both.
import type { Page } from "@playwright/test";

interface Film {
  /** Moves time on: timers fire in order, one frame is drawn, animations are put in their place. */
  step: (ms: number) => Promise<void>;
  /** Where the galaxy's middle and the stars of the devices are; both designs ask here. */
  sky: { place: () => { x: number; y: number }; go: (x: number, y: number, ms: number) => void };
}
declare global {
  interface Window {
    film: Film;
  }
}

/** Runs in the page before anything else does. */
function takeTime(start: number): void {
  let now = 0;
  let id = 1;
  interface Timer {
    run: (...args: unknown[]) => void;
    at: number;
    every?: number;
    args: unknown[];
  }
  const timers = new Map<number, Timer>();
  const frames = new Map<number, FrameRequestCallback>();
  const RealDate = Date;
  performance.now = () => now;
  window.Date = class extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length > 0) super(...(args as [number]));
      else super(start + now);
    }
    static override now() {
      return start + now;
    }
  } as DateConstructor;
  const set = (every: boolean) =>
    ((run: Timer["run"], ms = 0, ...args: unknown[]) => {
      const at = now + Math.max(0, ms);
      timers.set(id, { run, at, args, ...(every ? { every: Math.max(1, ms) } : {}) });
      return id++;
    }) as typeof window.setTimeout;
  window.setTimeout = set(false);
  window.setInterval = set(true) as unknown as typeof window.setInterval;
  window.clearTimeout = window.clearInterval = (t) => void timers.delete(Number(t));
  window.requestAnimationFrame = (f) => (frames.set(id, f), id++);
  window.cancelAnimationFrame = (f) => void frames.delete(f);
  window.requestIdleCallback = (f) =>
    window.setTimeout(() => f({ didTimeout: false, timeRemaining: () => 50 }), 1);
  window.cancelIdleCallback = (t) => window.clearTimeout(t);

  // An animation starts paused at the moment it was asked for.
  const born = new WeakMap<Animation, number>();
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (frames, options) {
    const a = animate.call(this, frames, options);
    a.pause();
    a.currentTime = 0;
    born.set(a, now);
    return a;
  };
  const sync = () => {
    for (const a of document.getAnimations()) {
      // Transitions and stylesheet animations are met here first.
      if (!born.has(a)) {
        born.set(a, now);
        a.pause();
      }
      const t = now - born.get(a)!;
      const end = a.effect!.getComputedTiming().endTime as number;
      if (end !== Infinity && t >= end) {
        if (a.playState !== "finished") a.finish();
      } else a.currentTime = t;
    }
  };

  // The way the sky moves, for both: from where it is to where a page wants it.
  const move = { x0: 0.62, y0: 0.3, x: 0.62, y: 0.3, at: 0, ms: 0 };
  const place = () => {
    const t = move.ms > 0 ? Math.min(1, (now - move.at) / move.ms) : 1;
    const k = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
    return { x: move.x0 + (move.x - move.x0) * k, y: move.y0 + (move.y - move.y0) * k };
  };

  window.film = {
    sky: {
      place,
      go: (x, y, ms) => {
        const from = place();
        Object.assign(move, { x0: from.x, y0: from.y, x, y, at: now, ms });
      },
    },
    step: async (ms) => {
      const end = now + ms;
      for (;;) {
        let next: [number, Timer] | null = null;
        for (const entry of timers)
          if (entry[1].at <= end && (!next || entry[1].at < next[1].at)) next = entry;
        if (!next) break;
        const [key, timer] = next;
        now = Math.max(now, timer.at);
        if (timer.every) timer.at += timer.every;
        else timers.delete(key);
        timer.run(...timer.args);
        await null;
        await null;
      }
      now = end;
      const due = [...frames.values()];
      frames.clear();
      for (const f of due) f(now);
      await null;
      sync();
    },
  };
}

/** Where the other devices' stars stand. */
const STARS = [
  [0.3, 0.12],
  [0.86, 0.2],
  [0.48, 0.08],
] as const;

/** The approved design's sky, without the drawing: it says where things are, and nothing more. */
function approvedSky(stars: readonly (readonly [number, number])[]): void {
  const ids = ["mac", "phone", "ext"];
  const sky = {
    cam: { move: null, yaw: 0, grab() {}, drag() {}, release() {}, zoomBy() {} },
    onframe: null as null | ((dt: number) => void),
    frame: (_: string, o: { x?: number; y?: number; ms?: number }) =>
      window.film.sky.go(((o.x ?? 0) + 1) / 2, (1 - (o.y ?? 0)) / 2, o.ms ?? 0),
    project: (p: unknown) => {
      if (Array.isArray(p)) return window.film.sky.place();
      const [x, y] = stars[ids.indexOf(p as string)]!;
      return { x, y };
    },
    where: (device: string) => device,
    start() {
      const tick = () => {
        sky.onframe?.(0.016);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
  };
  const nothing = () => undefined;
  const drawn = new Proxy(sky, {
    get: (o, k) => (k in o ? o[k as keyof typeof o] : nothing),
  });
  Object.defineProperty(window, "StellarSky", { value: { create: () => drawn }, writable: false });
}

/** The app's worker, without the drawing. */
function appSky(stars: readonly (readonly [number, number])[]): void {
  class Engine {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    private devices: { id: string }[] = [];
    private last = "";
    private say(data: unknown) {
      queueMicrotask(() => this.onmessage?.({ data }));
    }
    terminate() {}
    private tell = () => {
      const { x, y } = window.film.sky.place();
      const at = [x, y, ...this.devices.flatMap((_, i) => stars[i % stars.length]!)];
      if (at.join() !== this.last) {
        this.last = at.join();
        this.say({ type: "place", at: new Float32Array(at) });
      }
      requestAnimationFrame(this.tell);
    };
    postMessage(m: {
      type: string;
      page?: { shiftX: number; shiftY: number; ms: number };
      devices?: { id: string }[];
    }) {
      if (m.type === "check") this.say({ type: "supported", ok: true });
      if (m.devices) {
        this.devices = m.devices;
        this.say({ type: "stars", ids: m.devices.map((d) => d.id) });
      }
      if (m.page) {
        const { shiftX, shiftY, ms } = m.page;
        window.film.sky.go((shiftX + 1) / 2, (1 - shiftY) / 2, m.type === "init" ? 0 : ms);
      }
      if (m.type !== "init") return;
      this.say({ type: "ready", tier: "high", still: false, hdr: true, firstFrameMs: 1 });
      requestAnimationFrame(this.tell);
    }
  }
  Object.defineProperty(window, "Worker", { value: Engine });
}

/** Call before the page is opened. */
export async function makeFilmable(page: Page, which: "app" | "approved", at: number) {
  await page.addInitScript(takeTime, at);
  await page.addInitScript(which === "app" ? appSky : approvedSky, STARS);
}

/** Moves a page's time on in frames of 40 ms, as it would be seen. */
export async function run(page: Page, ms: number, frame = 40): Promise<void> {
  await page.evaluate(
    async ({ ms, frame }) => {
      for (let t = 0; t < ms - 0.5; t += frame) await window.film.step(Math.min(frame, ms - t));
    },
    { ms, frame },
  );
}

/**
 * Lets what the network brought in reach the screen. By default no time passes for the page;
 * a page that is still starting needs some (`ms` for every look).
 */
export async function settle(page: Page, until: () => Promise<boolean>, ms = 0): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (await until()) return;
    await page.waitForTimeout(25);
    await page.evaluate((ms) => window.film.step(ms), ms);
  }
  throw new Error("the page did not get there");
}

/**
 * How far two pictures of the same size are apart, per channel, 0…255: on average, and in the
 * square of 40 pixels where they differ most, since one missing thing is lost in an average.
 */
export function difference(
  page: Page,
  a: Buffer,
  b: Buffer,
): Promise<{ all: number; worst: number; at: string }> {
  return page.evaluate(
    async ([a, b]) => {
      const pixels = async (data: string) => {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
        const ctx = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, image.width, image.height);
      };
      const [x, y] = [await pixels(a!), await pixels(b!)];
      const { width, height } = x;
      if (width !== y.width || height !== y.height) return { all: 255, worst: 255, at: "size" };
      const SIDE = 40;
      const across = Math.ceil(width / SIDE);
      const squares = new Float64Array(across * Math.ceil(height / SIDE));
      let sum = 0;
      for (let i = 0; i < x.data.length; i++) {
        const d = Math.abs(x.data[i]! - y.data[i]!);
        if (!d) continue;
        sum += d;
        const pixel = i >> 2;
        const row = Math.floor(Math.floor(pixel / width) / SIDE);
        squares[row * across + Math.floor((pixel % width) / SIDE)]! += d;
      }
      const most = squares.reduce((m, v, i) => (v > squares[m]! ? i : m), 0);
      return {
        all: sum / (width * height * 3),
        worst: squares[most]! / (SIDE * SIDE * 3),
        at: `${(most % across) * SIDE},${Math.floor(most / across) * SIDE}`,
      };
    },
    [a.toString("base64"), b.toString("base64")],
  );
}
