/**
 * What a scene of the demo works with. It uses the app the way its owner does: it goes to a
 * page, finds a control by its name, and taps it. What cannot be reached by hand (another
 * device, a lost connection, a slow server) it sets where the app itself keeps it.
 */
import type { FocusState } from "@stellar/db";
import { skyPlace } from "@stellar/universe/state";
import {
  type Collections,
  type CollectionTable,
  type FocusCache,
  getRows,
  keys,
  queryClient,
  setRows,
  upsertRow,
} from "@/lib/client/cache";
import { change, type World } from "@/lib/client/demo-server";
import { loadLight } from "@/lib/client/light";
import { type SyncState, useSync } from "@/lib/client/sync-store";
import type { Overlay } from "./overlays";

/** Another scene was chosen meanwhile. */
export class Stopped extends Error {}

/** Something on the page: a selector, or a control by its exact name (or a pattern for it). */
export type What = string | RegExp | { css: string };

const PATIENCE_MS = 9000;
const CONTROLS =
  "button, a[href], input, textarea, select, [role=button], [role=checkbox], [role=switch], [role=radio], [role=option], [role=gridcell]";

/** Its text as it is read out: without what is only a picture. */
function read(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (node instanceof Element && node.getAttribute("aria-hidden") === "true") return "";
  return [...node.childNodes].map(read).join("");
}
function nameOf(el: Element): string {
  const input = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
  const text =
    el.getAttribute("aria-label") ??
    (input ? (el.labels?.[0] ? read(el.labels[0]) : el.placeholder) : read(el));
  return text.replace(/\s+/g, " ").trim();
}

const shown = (el: Element): el is HTMLElement =>
  el instanceof HTMLElement &&
  el.getClientRects().length > 0 &&
  !el.closest("[inert], [data-demo-tools]");

function look(what: What): HTMLElement | null {
  // The sheet on top first, then what is under it.
  const layers = [...document.querySelectorAll('[role="dialog"]')].reverse();
  for (const layer of [...layers, document.body]) {
    const all =
      typeof what === "object" && "css" in what
        ? [...layer.querySelectorAll(what.css)]
        : [...layer.querySelectorAll(CONTROLS)].filter((el) =>
            typeof what === "string" ? nameOf(el) === what : what.test(nameOf(el)),
          );
    const el = all.find(shown);
    if (el) return el;
  }
  return null;
}

/** One moment of a finger or a mouse, as the browser would tell of it. */
function press(
  target: Element,
  kind: "down" | "move" | "up",
  id: number,
  at: { clientX: number; clientY: number },
): void {
  const touch = window.matchMedia("(pointer: coarse)").matches;
  const all = { bubbles: true, cancelable: true, composed: true, view: window };
  const button = kind === "move" ? -1 : 0;
  target.dispatchEvent(
    new PointerEvent(`pointer${kind}`, {
      ...all,
      ...at,
      pointerId: id,
      pointerType: touch ? "touch" : "mouse",
      isPrimary: id === 71,
      button,
      buttons: kind === "up" ? 0 : 1,
    }),
  );
  if (!touch) {
    const buttons = kind === "up" ? 0 : 1;
    target.dispatchEvent(new MouseEvent(`mouse${kind}`, { ...all, ...at, button: 0, buttons }));
    return;
  }
  // Two fingers are for the galaxy, which goes by pointers.
  if (id !== 71 || typeof Touch !== "function") return;
  const type = { down: "touchstart", move: "touchmove", up: "touchend" }[kind];
  try {
    const one = new Touch({ identifier: id, target, ...at });
    const now = kind === "up" ? [] : [one];
    target.dispatchEvent(
      new TouchEvent(type, { ...all, touches: now, targetTouches: now, changedTouches: [one] }),
    );
  } catch {
    // A desktop WebKit has the names and cannot make one. The pointer says enough.
  }
}

export type Hands = ReturnType<typeof makeHands>;

/** Where a finger is, for whoever only watches. */
function finger(x: number, y: number) {
  const el = document.createElement("i");
  el.setAttribute("data-demo-tools", "");
  el.className = "sp-finger";
  const at = (px: number, py: number) => (el.style.translate = `${px}px ${py}px`);
  at(x, y);
  document.body.append(el);
  const lift = () => {
    el.dataset.lifted = "";
    setTimeout(() => el.remove(), 320);
  };
  return { at, lift };
}

interface Drag {
  /** Held in place before it moves. */
  hold?: number;
  ms?: number;
  /** A second finger that does the opposite, and how far both begin from the middle. */
  pinch?: number;
}

export function makeHands(
  signal: AbortSignal,
  show: (overlay: Overlay | null) => void,
  film: () => boolean,
) {
  const alive = () => {
    if (signal.aborted) throw new Stopped();
  };
  const wait = (ms: number) =>
    new Promise<void>((resolve, reject) => {
      const stop = () => (clearTimeout(t), reject(new Stopped()));
      if (signal.aborted) return stop();
      const t = setTimeout(() => {
        signal.removeEventListener("abort", stop);
        resolve();
      }, ms);
      signal.addEventListener("abort", stop, { once: true });
    });
  const until = async (ready: () => boolean, ms = PATIENCE_MS): Promise<boolean> => {
    const end = Date.now() + ms;
    while (!ready()) {
      if (Date.now() > end) return false;
      await wait(40);
    }
    alive();
    return true;
  };
  const find = async (what: What): Promise<HTMLElement> => {
    let el: HTMLElement | null = null;
    if (!(await until(() => (el = look(what)) !== null)))
      throw new Error(
        `Not on this page: ${JSON.stringify(what instanceof RegExp ? String(what) : what)}`,
      );
    return el!;
  };
  /** In the middle of the screen, unless some of it can be seen where it is. */
  const bring = async (what: What): Promise<HTMLElement> => {
    const el = await find(what);
    const r = el.getBoundingClientRect();
    if (r.bottom < 100 || r.top > window.innerHeight - 100) {
      el.scrollIntoView({ block: "center", behavior: "instant" });
      await wait(120);
    }
    return el;
  };
  const focusCache = () => queryClient.getQueryData<FocusCache>(keys.focus)!;

  const hands = {
    signal,
    wait,
    until,
    find,
    bring,
    show,

    async tap(what: What, quick = false): Promise<void> {
      const el = await bring(what);
      if ((el as HTMLButtonElement).disabled)
        await until(() => !(el as HTMLButtonElement).disabled, 4000);
      if (film()) {
        const r = el.getBoundingClientRect();
        const dot = finger(r.left + Math.min(r.width / 2, 120), r.top + r.height / 2);
        await wait(quick ? 30 : 280).finally(dot.lift);
      }
      el.click();
      await wait(60);
    },
    /** Takes hold of something and moves it, with a finger or, on a computer, the mouse. */
    async drag(what: What, dx: number, dy: number, how: Drag = {}): Promise<void> {
      const el = await bring(what);
      const { hold = 0, ms = 700, pinch = 0 } = how;
      const r = el.getBoundingClientRect();
      // About the middle of the way it goes, as long as that is on the thing itself.
      const within = (at: number, from: number, to: number) =>
        Math.max(
          from + Math.min(18, (to - from) / 2),
          Math.min(to - Math.min(18, (to - from) / 2), at),
        );
      const x = within(
        (r.left + r.right - dx) / 2,
        Math.max(0, r.left),
        Math.min(innerWidth, r.right),
      );
      const y = r.height > innerHeight / 2 ? innerHeight * 0.35 : r.top + r.height / 2;
      // What is really there, under the demo's own layers.
      const under = document.elementsFromPoint(x, y).find((e) => !e.closest("[data-demo-tools]"));
      const target = under ?? el;
      const hands = [{ id: 71, dot: finger(x, y), sign: 1 }];
      if (pinch) hands.push({ id: 72, dot: finger(x, y), sign: -1 });
      const to = (t: number, sign: number) => ({
        clientX: x + sign * (dx * t + pinch),
        clientY: y + sign * dy * t,
      });
      const fire = (kind: "down" | "move" | "up", t: number) => {
        for (const { id, dot, sign } of hands) {
          const at = to(t, sign);
          dot.at(at.clientX, at.clientY);
          press(target, kind, id, at);
        }
      };
      fire("down", 0);
      try {
        await wait(Math.max(hold, 120));
        const began = performance.now();
        for (let t = 0; t < 1;) {
          await wait(14);
          t = Math.min(1, (performance.now() - began) / ms);
          fire("move", t * t * (3 - 2 * t));
        }
        await wait(160);
      } finally {
        fire("up", 1);
        for (const { dot } of hands) dot.lift();
      }
      await wait(60);
    },
    async type(what: What, text: string): Promise<void> {
      const el = (await bring(what)) as HTMLInputElement | HTMLTextAreaElement;
      el.focus({ preventScroll: true });
      const proto = Object.getPrototypeOf(el) as object;
      const set = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
      // Letter by letter for whoever watches; a key is pasted.
      const steps = film() && !text.startsWith("eyJ") ? [...text].map((_, i) => i + 1) : [];
      for (const end of steps.length ? steps : [text.length]) {
        set.call(el, text.slice(0, end));
        el.dispatchEvent(new Event("input", { bubbles: true }));
        if (steps.length) await wait(26);
      }
      await wait(60);
    },
    /** Digit by digit, as a finger would. */
    async pin(digits: string, send = "Unlock"): Promise<void> {
      for (const digit of digits) {
        await hands.tap(digit, true);
        await wait(90);
      }
      if (send) await hands.tap(send);
    },
    async key(key: string): Promise<void> {
      const at = document.activeElement ?? document.body;
      at.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      await wait(60);
    },

    /** The galaxy is there, to fly into. Without one the scene goes on after a moment. */
    async sky(): Promise<void> {
      await loadLight().catch(() => {});
      await until(() => skyPlace().drawn, 6000);
      await wait(500);
    },
    world: (how: Partial<World>) => change(how),
    sync: (how: Partial<SyncState>) => useSync.setState(how),
    rows: getRows,
    edit<T extends CollectionTable>(table: T, how: (rows: Collections[T][]) => Collections[T][]) {
      setRows(table, how);
    },

    /** The timer, `left` seconds before the end of its phase. */
    timer(state: Partial<FocusState> & { left?: number }): void {
      const { left = 24 * 60, ...rest } = state;
      const cache = focusCache();
      const total = 25 * 60_000;
      const now = Date.now();
      queryClient.setQueryData<FocusCache>(keys.focus, {
        ...cache,
        state: {
          ...cache.state,
          status: "running",
          phase: "focus",
          phase_started_at: new Date(now + left * 1000 - total).toISOString(),
          phase_ends_at: new Date(now + left * 1000).toISOString(),
          phase_total_ms: total,
          paused_remaining_ms: null,
          session_id: "demo",
          version: Number(cache.state.version) + 1,
          ...rest,
        },
      });
    },

    /** A change that was made on the iPhone, or in the extension with `star` 2. */
    async afar<T extends CollectionTable>(
      table: T,
      pick: (row: Collections[T]) => boolean,
      patch: Partial<Collections[T]>,
      star = 1,
    ): Promise<void> {
      const before = getRows(table).find(pick);
      if (!before) throw new Error(`Nothing in ${table} to change.`);
      await arrive(table, before as Record<string, unknown>, { ...before, ...patch }, star);
    },
    /** A row that was made there. */
    async made<T extends CollectionTable>(table: T, like: Partial<Collections[T]>): Promise<void> {
      const row = { ...getRows(table)[0], ...like, id: crypto.randomUUID() };
      await arrive(table, null, row as Record<string, unknown>, 1);
    },
  };

  async function arrive<T extends CollectionTable>(
    table: T,
    before: Record<string, unknown> | null,
    after: Record<string, unknown>,
    star: number,
  ): Promise<void> {
    const { fromAfar } = await loadLight();
    alive();
    const row = { ...after, changed_by: `demo-${star}`, updated_at: new Date().toISOString() };
    const apply = () => upsertRow(table, row as unknown as Collections[T]);
    if (!fromAfar(table, before, row, apply)) apply();
  }
  return hands;
}
