/**
 * The universe on the main thread: one canvas, and everything the engine needs to know
 * forwarded as messages (size, page, quality, focus, events with their screen origins,
 * pointer input, visibility, reduced motion).
 *
 * The engine runs in a worker on the canvas's OffscreenCanvas wherever a worker can draw
 * WebGL2. Where it cannot, the same engine is loaded here and fed the same messages.
 * Capabilities are detected by trying them, never by reading the user agent.
 */
import { type CosmicEvent, onCosmic } from "./bus.ts";
import type { EngineInfo, FromEngine, HostSignals, ProbeResult, ToEngine } from "./protocol.ts";
import { type PageView, scrollShare } from "./modes.ts";
import type { DeviceStar } from "./renderer/devices.ts";
import type { Engine } from "./renderer/engine.ts";
import type { QualitySetting, QualityTier } from "./renderer/quality.ts";
import { onStageInput, type StageInput } from "./state.ts";

export type EnginePath = "worker" | "inline";

export interface UniverseHostOptions {
  container: HTMLElement;
  /**
   * Where the worker script (this package's `worker.ts`, bundled by the app) is served.
   * The engine is in there, whichever thread runs it.
   */
  workerUrl: string;
  page: PageView;
  setting: QualitySetting;
  focusing: boolean;
  devices: readonly DeviceStar[];
  surroundings: boolean;
  /** Where the galaxy's centre and the device stars are now (see `place` in the protocol). */
  onPlace?: (at: Float32Array, ids: readonly string[]) => void;
  /** The first galaxy frame is on the canvas. */
  onReady: (info: EngineInfo & { path: EnginePath }) => void;
  onQuality?: (tier: QualityTier, still: boolean) => void;
  /** Whether the sky blurs what is behind the glass, so that the browser need not. */
  onFrost?: (on: boolean) => void;
  /** No WebGL2 here at all: the CSS starfield stays. */
  onFailed: () => void;
}

export interface UniverseHost {
  setPage: (page: PageView) => void;
  setQuality: (setting: QualitySetting) => void;
  setFocusing: (focusing: boolean) => void;
  /** The sky stands still, or goes on (see `held` in state.ts). */
  hold: (how: false | "still" | "unseen") => void;
  setDevices: (devices: readonly DeviceStar[]) => void;
  setSurroundings: (on: boolean) => void;
  /** Where the interface's glass is (see `frost.ts`), in pixels of the viewport. */
  setPanes: (panes: Float32Array) => void;
  /** What the engine is doing right now. Resolves null when there is no engine. */
  probe: () => Promise<(ProbeResult & { path: EnginePath }) | null>;
  destroy: () => void;
}

/** How long a worker that answers gets to present its first frame before the main thread takes over. */
const WORKER_FIRST_FRAME_MS = 6000;
const CAP_KEY = "sp-tier-cap";
const CAP_DAYS = 7;

/** What Auto learned on this device (a lower tier, or that it cannot move), kept for a week. */
function readCap(): { cap?: QualityTier; capStill?: boolean } {
  try {
    const raw = localStorage.getItem(CAP_KEY);
    if (!raw) return {};
    const cap = JSON.parse(raw) as { tier: QualityTier; still?: boolean; at: number };
    if (Date.now() - cap.at > CAP_DAYS * 86_400_000) {
      localStorage.removeItem(CAP_KEY);
      return {};
    }
    return {
      cap: cap.tier === "balanced" || cap.tier === "low" ? cap.tier : undefined,
      capStill: cap.still === true,
    };
  } catch {
    return {};
  }
}

function saveCap(tier: QualityTier, still: boolean): void {
  try {
    localStorage.setItem(CAP_KEY, JSON.stringify({ tier, still, at: Date.now() }));
  } catch {
    // ignored
  }
}

async function readSignals(): Promise<HostSignals> {
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
    getBattery?: () => Promise<{ level: number; charging: boolean }>;
  };
  let battery: HostSignals["battery"];
  try {
    const b = await nav.getBattery?.();
    if (b) battery = { level: b.level, charging: b.charging };
  } catch {
    battery = undefined;
  }
  return {
    reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    saveData: nav.connection?.saveData === true,
    deviceMemory: nav.deviceMemory,
    hardwareConcurrency: nav.hardwareConcurrency,
    battery,
    phone:
      window.matchMedia("(pointer: coarse)").matches &&
      Math.min(window.screen.width, window.screen.height) < 768,
    ...readCap(),
  };
}

function makeCanvas(container: HTMLElement): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.className = "sp-universe__canvas";
  canvas.setAttribute("aria-hidden", "true");
  container.replaceChildren(canvas);
  return canvas;
}

/**
 * Starts the worker and asks whether it can draw. Resolves null when it says that it cannot. No
 * answer is not a no: the graphics chip is busy (it can be for many seconds, with the page
 * before this one), and to ask it for the same from the main thread would stop the whole app
 * until it is free. The starfield stays, and the galaxy comes when there is an answer.
 */
function startWorker(url: string, onStart: (worker: Worker) => void): Promise<Worker | null> {
  return new Promise((resolve) => {
    if (
      typeof Worker === "undefined" ||
      typeof OffscreenCanvas === "undefined" ||
      !("transferControlToOffscreen" in HTMLCanvasElement.prototype)
    ) {
      resolve(null);
      return;
    }
    let worker: Worker;
    try {
      worker = new Worker(url);
    } catch {
      resolve(null);
      return;
    }
    onStart(worker);
    const give = (ok: boolean) => {
      worker.onmessage = null;
      worker.onerror = null;
      if (!ok) worker.terminate();
      resolve(ok ? worker : null);
    };
    worker.onmessage = (e: MessageEvent<{ type: string; ok?: boolean }>) => {
      if (e.data.type === "supported") give(e.data.ok === true);
    };
    worker.onerror = () => give(false);
    worker.postMessage({ type: "check" });
  });
}

type EngineClass = typeof Engine;

/** The engine for the main thread: the worker's own file, run in the page. */
function loadEngine(url: string): Promise<EngineClass> {
  const page = globalThis as { StellarEngine?: EngineClass };
  return new Promise((resolve, reject) => {
    if (page.StellarEngine) return resolve(page.StellarEngine);
    const script = document.createElement("script");
    script.src = url;
    script.onload = () =>
      page.StellarEngine ? resolve(page.StellarEngine) : reject(new Error("no engine"));
    script.onerror = () => reject(new Error("the engine could not be loaded"));
    document.head.append(script);
  });
}

export function createUniverseHost(options: UniverseHostOptions): UniverseHost {
  const { container } = options;
  let page = options.page;
  let setting = options.setting;
  let focusing = options.focusing;
  let devices = options.devices;
  let surroundings = options.surroundings;
  let starIds: readonly string[] = [];
  let destroyed = false;
  let path: EnginePath = "worker";
  let send: ((message: ToEngine) => void) | null = null;
  let stop = () => {};
  let drawn = false;
  let watchdog: ReturnType<typeof setTimeout> | null = null;
  let nextProbe = 1;
  let panes: Float32Array | null = null;
  const probes = new Map<number, (result: ProbeResult | null) => void>();

  const size = () => ({
    width: Math.max(1, container.clientWidth || window.innerWidth),
    height: Math.max(1, container.clientHeight || window.innerHeight),
    dpr: window.devicePixelRatio || 1,
  });

  // Asked for now, so the answer is there by the time the worker is.
  const signalsRead = readSignals();

  const onMessage = (message: FromEngine) => {
    if (destroyed) return;
    if (message.type === "ready") {
      drawn = true;
      options.onReady({ ...message, path });
    } else if (message.type === "place") options.onPlace?.(message.at, starIds);
    else if (message.type === "stars") starIds = message.ids;
    else if (message.type === "quality") options.onQuality?.(message.tier, message.still);
    else if (message.type === "frost") options.onFrost?.(message.on);
    else if (message.type === "suggest") saveCap(message.tier, message.still === true);
    else if (message.type === "probe") {
      const { type: _type, id, ...result } = message;
      probes.get(id)?.(result);
      probes.delete(id);
    } else if (message.type === "failed") {
      // The worker had the canvas and could not use it after all: start over without one.
      if (path === "worker") {
        console.warn(
          "[universe] the worker could not draw; using the main thread:",
          message.reason,
        );
        stop();
        void startInline();
      } else fail(message.reason);
    }
  };

  const fail = (reason: unknown) => {
    // The sky is optional, but why it is missing should not be a mystery.
    console.warn("[universe] no galaxy here; the static sky stays:", String(reason));
    stop();
    send = null;
    options.onFrost?.(false);
    container.replaceChildren();
    for (const resolve of probes.values()) resolve(null);
    probes.clear();
    if (!destroyed) options.onFailed();
  };

  const init = async (
    canvas: OffscreenCanvas | HTMLCanvasElement,
    deliver: (message: ToEngine, transfer?: Transferable[]) => void,
  ) => {
    const signals = await signalsRead;
    if (destroyed) return;
    deliver(
      {
        type: "init",
        canvas,
        ...size(),
        setting,
        signals,
        page,
        focusing,
        devices,
        surroundings,
        visible: !document.hidden,
      },
      canvas instanceof HTMLCanvasElement ? undefined : [canvas],
    );
    send = deliver;
    if (panes) deliver({ type: "panes", panes, y: window.scrollY });
  };

  const startInline = async () => {
    path = "inline";
    try {
      const Engine = await loadEngine(options.workerUrl);
      if (destroyed) return;
      const canvas = makeCanvas(container);
      const engine = new Engine(canvas, onMessage);
      stop = () => engine.dispose();
      await init(canvas, (message) => {
        try {
          engine.handle(message);
        } catch (error) {
          fail(error);
        }
      });
    } catch (error) {
      fail(error);
    }
  };

  const start = async () => {
    const worker = await startWorker(options.workerUrl, (w) => (stop = () => w.terminate()));
    if (destroyed) {
      worker?.terminate();
      return;
    }
    if (!worker) {
      await startInline();
      return;
    }
    path = "worker";
    let answered: (() => void) | null = null;
    worker.onmessage = (e: MessageEvent<FromEngine | { type: "supported" }>) => {
      if (e.data.type === "supported") answered?.();
      else onMessage(e.data);
    };
    worker.onerror = () => onMessage({ type: "failed", reason: "worker" });
    stop = () => worker.terminate();
    let offscreen: OffscreenCanvas;
    try {
      offscreen = makeCanvas(container).transferControlToOffscreen();
    } catch {
      stop();
      await startInline();
      return;
    }
    await init(offscreen, (message, transfer) => worker.postMessage(message, transfer ?? []));
    // A worker can say it is able to draw and then never present a frame (no animation
    // frames reach it). The page is not left without a galaxy for that. One that does not even
    // answer waits for the graphics chip, and the page keeps out of that.
    const watch = (answers: boolean) => {
      watchdog = setTimeout(() => {
        if (destroyed || drawn || path !== "worker") return;
        if (document.hidden) return watch(false);
        if (!answers) {
          answered = () => {
            answered = null;
            watch(true);
          };
          worker.postMessage({ type: "check" });
          return;
        }
        console.warn("[universe] the worker drew nothing in time; using the main thread");
        stop();
        send = null;
        void startInline();
      }, WORKER_FIRST_FRAME_MS);
    };
    watch(false);
  };

  // ── forwarding ────────────────────────────────────────────────────────────
  const onResize = () => send?.({ type: "resize", ...size() });
  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(onResize);
  observer?.observe(container);
  window.addEventListener("resize", onResize);

  // The galaxy rises with the page. One message a frame at most, and none where it does not.
  let scrollFrame = 0;
  const onScroll = () => {
    if (scrollFrame || !(scrollShare(page) || panes)) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      send?.({
        type: "scroll",
        by: window.scrollY / Math.max(1, window.innerHeight),
        y: window.scrollY,
      });
    });
  };
  window.addEventListener("scroll", onScroll, { passive: true });

  const onVisible = () => send?.({ type: "visible", visible: !document.hidden });
  document.addEventListener("visibilitychange", onVisible);
  // A page restored from the back/forward cache comes back without a visibility change.
  window.addEventListener("pageshow", onVisible);
  // Leaving for good: give the GL context and the worker back now, not whenever the
  // browser gets round to collecting them. (A page kept for back/forward stays as it is.)
  const onLeave = (e: PageTransitionEvent) => {
    if (e.persisted) return;
    send?.({ type: "dispose" });
    stop();
    send = null;
  };
  window.addEventListener("pagehide", onLeave);

  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const sendQuality = () =>
    void readSignals().then((signals) => send?.({ type: "quality", setting, signals }));
  motion.addEventListener("change", sendQuality);

  const offCosmic = onCosmic((event: CosmicEvent) => {
    if (!send || document.hidden) return;
    const origin = "origin" in event ? event.origin : undefined;
    if (!origin) {
      send({ type: "event", event });
      return;
    }
    // The engine has no DOM: it gets the control's place as a share of the viewport.
    send({
      type: "event",
      event,
      u: origin.x / Math.max(1, window.innerWidth),
      v: origin.y / Math.max(1, window.innerHeight),
    });
  });

  onStageInput((input: StageInput) => send?.({ type: "input", input }));

  void start();

  return {
    setPage(next) {
      if ((Object.keys(next) as (keyof PageView)[]).every((k) => k === "ms" || next[k] === page[k]))
        return;
      page = next;
      send?.({ type: "page", page });
    },
    setQuality(next) {
      if (next === setting) return;
      setting = next;
      sendQuality();
    },
    setFocusing(next) {
      if (next === focusing) return;
      focusing = next;
      send?.({ type: "focus", active: focusing });
    },
    hold(how) {
      send?.({ type: "hold", how });
    },
    setDevices(next) {
      devices = next;
      send?.({ type: "devices", devices });
    },
    setSurroundings(next) {
      if (next === surroundings) return;
      surroundings = next;
      send?.({ type: "surroundings", on: surroundings });
    },
    setPanes(next) {
      panes = next;
      send?.({ type: "panes", panes, y: window.scrollY });
    },
    probe() {
      if (!send) return Promise.resolve(null);
      const id = nextProbe++;
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          probes.delete(id);
          resolve(null);
        }, 3000);
        probes.set(id, (result) => {
          clearTimeout(timer);
          resolve(result ? { ...result, path } : null);
        });
        send?.({ type: "probe", id });
      });
    },
    destroy() {
      destroyed = true;
      if (watchdog) clearTimeout(watchdog);
      observer?.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(scrollFrame);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onVisible);
      window.removeEventListener("pagehide", onLeave);
      motion.removeEventListener("change", sendQuality);
      offCosmic();
      onStageInput(null);
      send?.({ type: "dispose" });
      stop();
      send = null;
      container.replaceChildren();
    },
  };
}
