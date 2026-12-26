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
import { here } from "@/lib/client/demo";
import { change, remake, seed, type World } from "@/lib/client/demo-server";
import { addDays } from "@stellar/shared";
import { currentToday } from "@/lib/client/data/core";
import { loadLight } from "@/lib/client/light";
import { useToasts } from "@/lib/client/toast";
import { useUi } from "@/lib/client/ui-store";
import type { ExtensionProps } from "./extension";
import { type SyncState, useSync } from "@/lib/client/sync-store";
import { type Ghost, glide, scrollerOf } from "./ghost";
import type { Overlay } from "./overlays";

/** Another scene was chosen meanwhile. */
export class Stopped extends Error {}

const TOOLS = "[data-demo-tools]";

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
  el instanceof HTMLElement && el.getClientRects().length > 0 && !el.closest(`[inert], ${TOOLS}`);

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

/** The router of the page the controls are on. */
let navigate: (path: string) => void = () => {};
export const goesBy = (router: (path: string) => void): void => void (navigate = router);

/** Something that is to happen in the frame a page comes in (`next` below). */
let onPage: (() => void) | null = null;
const nextPage = (what: () => void): void => void (onPage = what);
export function pageCame(): void {
  const what = onPage;
  onPage = null;
  what?.();
}

function isFixed(el: Element): boolean {
  for (let at: Element | null = el; at && at !== document.body; at = at.parentElement)
    if (getComputedStyle(at).position === "fixed") return true;
  return false;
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

/** A finger that is there for one gesture. */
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

/** Somebody watches: everything is done by a hand that can be seen, at the pace of one. */
export interface Watched {
  ghost: Ghost;
  /** 1 is how it is watched. The tests are in a hurry. */
  speed: number;
  /** Settles when the film is not paused. */
  gate: () => Promise<void>;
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
  watched?: Watched,
) {
  const alive = () => {
    if (signal.aborted) throw new Stopped();
  };
  const wait = async (ms: number) => {
    await rest(watched ? ms / watched.speed : ms);
    if (!watched) return;
    await watched.gate();
    alive();
  };
  const rest = (ms: number) =>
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
      await rest(40);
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
    if (watched) {
      const middle = r.top + Math.min(r.height, innerHeight) / 2;
      if (middle > innerHeight * 0.17 && middle < innerHeight * 0.8) return el;
      const scroller = scrollerOf(el);
      // What stays where it is (the tab bar) does not come nearer by scrolling.
      if (scroller === document.scrollingElement && isFixed(el)) return el;
      const was = scroller.scrollTop;
      await glide(scroller, was + middle - innerHeight * 0.45, signal);
      alive();
      if (Math.abs(scroller.scrollTop - was) > 3) await wait(260);
      return el;
    }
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
      if (watched) {
        const r = el.getBoundingClientRect();
        const x = r.left + Math.min(r.width / 2, 120);
        const y = r.top + r.height / 2;
        await watched.ghost.to(x, y, signal, quick);
        alive();
        const under = document.elementsFromPoint(x, y).find((e) => !e.closest(TOOLS));
        const target = under && el.contains(under) ? under : el;
        const at = { clientX: x, clientY: y };
        watched.ghost.down();
        press(target, "down", 71, at);
        try {
          await rest((quick ? 50 : 110) / watched.speed);
        } finally {
          press(target, "up", 71, at);
          watched.ghost.up();
        }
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
      const under = document.elementsFromPoint(x, y).find((e) => !e.closest(TOOLS));
      const target = under ?? el;
      if (watched) {
        await watched.ghost.to(x + pinch, y, signal);
        alive();
        watched.ghost.down();
      }
      const dot = watched ? { at: watched.ghost.at, lift: watched.ghost.up } : finger(x, y);
      const hands = [{ id: 71, dot, sign: 1 }];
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
          await rest(14);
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
      const steps = watched && !text.startsWith("eyJ") ? [...text].map((_, i) => i + 1) : [];
      for (const end of steps.length ? steps : [text.length]) {
        set.call(el, text.slice(0, end));
        el.dispatchEvent(new Event("input", { bubbles: true }));
        if (steps.length) await wait(/[ ,.]/.test(text[end - 1]!) ? 95 : 52);
      }
      await wait(60);
    },
    /** Digit by digit, as a finger would. */
    async pin(digits: string): Promise<void> {
      for (const digit of digits) {
        await hands.tap(digit, true);
        await wait(watched ? 130 : 90);
      }
    },
    /** Back to the top of the page. */
    async top(): Promise<void> {
      if (watched) await glide(document.scrollingElement!, 0, signal);
      else window.scrollTo({ top: 0, behavior: "instant" });
      alive();
    },
    /** Out of what is on top: a sheet by its Close, a picker or a question by Escape. */
    async closeTop(): Promise<void> {
      const all = () => document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
      const many = all().length;
      const last = [...all()].at(-1);
      const close = last?.querySelector<HTMLElement>('[aria-label="Close"]');
      if (close && shown(close)) await hands.tap("Close");
      else
        (last ?? document.body).dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );
      await until(() => all().length < many, 2500);
      await wait(300);
    },
    /** A tap on the page itself, where there is nothing to press. */
    async touchPage(): Promise<void> {
      const at = { clientX: innerWidth / 2, clientY: innerHeight * 0.12 };
      await watched?.ghost.to(at.clientX, at.clientY, signal);
      watched?.ghost.down();
      press(document.body, "down", 71, at);
      await wait(110);
      press(document.body, "up", 71, at);
      watched?.ghost.up();
    },
    async hover(what: What): Promise<void> {
      const el = await bring(what);
      const r = el.getBoundingClientRect();
      await watched?.ghost.to(r.left + Math.min(90, r.width / 2), r.top + r.height / 2, signal);
      el.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
    },
    /** The other mouse button. */
    async menu(what: What): Promise<void> {
      const el = await bring(what);
      const r = el.getBoundingClientRect();
      const at = { clientX: r.left + r.width / 3, clientY: r.top + r.height / 2 };
      await watched?.ghost.to(at.clientX, at.clientY, signal);
      el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, ...at }));
      await wait(400);
    },
    /** Two fingers on the galaxy, or a wheel. */
    async zoom(): Promise<void> {
      const sky = { css: "[data-universe-stage]" };
      if (window.matchMedia("(pointer: coarse)").matches) {
        await hands.drag(sky, 55, 40, { pinch: 55, ms: 1100 });
        await wait(900);
        await hands.drag(sky, -70, -30, { pinch: 125, ms: 1200 });
        return;
      }
      await hands.hover(sky);
      const stage = await find(sky);
      for (let i = 0; i < 40; i++) {
        const deltaY = i < 24 ? -28 : 40;
        stage.dispatchEvent(new WheelEvent("wheel", { deltaY, bubbles: true, cancelable: true }));
        await rest(24);
      }
    },
    /** A day of the month of routines, `offset` days from today. */
    async day(offset: number): Promise<void> {
      const day = new Date(`${addDays(currentToday(), offset)}T12:00:00Z`).getUTCDate();
      const cells = [...document.querySelectorAll<HTMLElement>('[role="gridcell"][aria-label]')];
      const cell =
        cells.find((c) => new RegExp(`\\b${day}\\b`).test(c.getAttribute("aria-label")!)) ??
        cells[0]!;
      cell.dataset.wanted = "";
      await hands.tap({ css: "[data-wanted]" }).finally(() => delete cell.dataset.wanted);
      await wait(500);
    },
    /** An address of the app, typed in. */
    async visit(path: string): Promise<void> {
      navigate(here(path));
      await until(() => window.location.pathname === here(path));
      await wait(500);
    },
    /** The page once more from the start, as when it is opened. */
    async again(): Promise<void> {
      useUi.setState((s) => ({ take: s.take + 1 }));
      await wait(300);
    },
    /** Something that cannot be drawn comes into the app itself. */
    async breakApp(): Promise<void> {
      const bad = {};
      Object.defineProperty(bad, "sky_neighbours", {
        enumerable: true,
        get() {
          throw new Error("Made for the demo.");
        },
      });
      queryClient.getQueryCache().find({ queryKey: keys.settings })?.setState({ data: bad });
      await find("Reload");
    },
    /** A file is chosen to be imported. */
    async file(): Promise<void> {
      const input = (await bring({ css: "#data" })).querySelector<HTMLInputElement>(
        'input[type="file"]',
      )!;
      const files = new DataTransfer();
      const text = JSON.stringify({ format: "stellar-planner-export" });
      files.items.add(new File([text], "stellar-planner.json", { type: "application/json" }));
      input.files = files.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
      await find("Cancel");
    },
    /** The extension's window over the page. */
    async popup(how: Omit<ExtensionProps, "page">): Promise<void> {
      show({ kind: "extension", page: "popup", ...how });
      await wait(900);
    },
    /** A control in there, by its name or a selector: tapped, or written into. */
    async inside(what: string, text?: string): Promise<void> {
      const frame = () =>
        document.querySelector<HTMLIFrameElement>('[data-testid="demo-extension"] iframe');
      const look = () => {
        const page = frame()?.contentDocument;
        if (!page) return undefined;
        if (/^[[#.]|^input/.test(what)) return page.querySelector<HTMLElement>(what);
        return [...page.querySelectorAll<HTMLElement>("button")].find((b) => nameOf(b) === what);
      };
      await until(() => Boolean(look()));
      const el = look();
      const [outer, r] = [frame()?.getBoundingClientRect(), el?.getBoundingClientRect()];
      if (!el || !outer || !r) throw new Error(`Not in the extension: ${what}`);
      if (watched) {
        const scale = outer.width / (frame()!.offsetWidth || outer.width);
        const x = outer.left + (r.left + r.width / 2) * scale;
        const y = outer.top + (r.top + r.height / 2) * scale;
        await watched.ghost.to(x, y, signal, what.length === 1);
        alive();
        watched.ghost.down();
        await rest(90 / watched.speed);
        watched.ghost.up();
      }
      if (text === undefined) el.click();
      else {
        const field = el as HTMLInputElement;
        const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!;
        for (let end = watched ? 1 : text.length; end <= text.length; end++) {
          set.call(field, text.slice(0, end));
          field.dispatchEvent(
            new (field.ownerDocument.defaultView as typeof window).Event("input", {
              bubbles: true,
            }),
          );
          if (watched) await wait(52);
        }
      }
      await wait(watched ? 120 : 400);
    },
    /** Takes every message away. */
    quiet: () => {
      for (const { id } of useToasts.getState().toasts) useToasts.getState().dismiss(id);
    },
    refresh: (queryKey: readonly unknown[]) => void queryClient.invalidateQueries({ queryKey }),
    /** Devices from years ago as well, or not; and tokens, or none. */
    devices: (old: boolean) => (remake({ oldDevices: old }), hands.refresh(keys.devices)),
    tokens: (some: boolean) => (remake({ tokens: some }), hands.refresh(keys.apiTokens)),
    /** Something without a row was changed on another device. */
    async elsewhere(star: number, id: string): Promise<void> {
      const { elsewhere } = await loadLight();
      elsewhere(`demo-${star}`, id);
    },
    async key(key: string): Promise<void> {
      const at = document.activeElement ?? document.body;
      at.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      await wait(60);
    },

    /** Through all of what is showing, down and up again: a page, or the sheet on top. */
    async read(): Promise<void> {
      const sheet = [...document.querySelectorAll('[role="dialog"]')].at(-1);
      const scroller = sheet
        ? [sheet, ...sheet.querySelectorAll("*")].find(
            (el) =>
              el.scrollHeight > el.clientHeight + 40 &&
              /auto|scroll/.test(getComputedStyle(el).overflowY) &&
              // Not the wheel of a time, which would be set by it.
              !el.closest('[data-testid="time-wheel"]'),
          )
        : document.scrollingElement;
      const way = scroller ? scroller.scrollHeight - scroller.clientHeight : 0;
      if (!scroller || way < 40) return;
      const step = scroller.clientHeight * 0.62;
      for (let to = scroller.scrollTop + step; ; to += step) {
        await glide(scroller, to, signal, 1100 / (watched?.speed ?? 1));
        await wait(620);
        if (to >= way) break;
      }
      await glide(scroller, 0, signal, 900 / (watched?.speed ?? 1));
      await wait(300);
    },
    /** To another page, by the app's own navigation. */
    async go(page: "" | "tasks" | "goals" | "routines" | "focus" | "settings"): Promise<void> {
      const path = here(`/${page}`);
      if (page === "settings" && window.innerWidth < 768) {
        // On a phone the way there is on Home.
        if (window.location.pathname !== here("/")) await hands.go("");
        await hands.tap({ css: `a[href="${path}"]` });
      } else await hands.tap({ css: `nav[aria-label="Main"] a[href="${path}"]` });
      await until(() => window.location.pathname === path);
      await wait(900);
    },
    /** Done in the very frame in which the next page comes. */
    next: nextPage,
    /** What pages need is taken away again: on its way, or not to be had. */
    unload(tables: "coming" | "lost"): void {
      change({ tables });
      seed();
    },
    /** What the page shows when it is there: once more from the start, as when it opens. */
    async arrive(): Promise<void> {
      const { arrive: enter } = await loadLight();
      const app = document.querySelector<HTMLElement>(".sp-app");
      if (app) enter(app, 1);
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
