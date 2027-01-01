/**
 * The hand of a journey. It uses the app the way its owner does: it goes to a page, finds a
 * control by its name, and taps it, where it can be seen. What cannot be reached by hand (another
 * device, a lost connection, a slow server) is set where the app itself keeps it.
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
import { currentToday, sayKept } from "@/lib/client/data/core";
import { outOfSight } from "@/lib/client/realtime";
import { isBusy, markElsewhere } from "@/lib/client/steady";
import { loadLight } from "@/lib/client/light";
import { isWide } from "./wide";
import type { Browser } from "./extension";
import { type SyncState, useSync } from "@/lib/client/sync-store";
import { isRushed, real } from "./clock";
import { type Ghost, glide, quick, scrollerOf } from "./ghost";
import { goTo } from "./stand";
import { boardDown, boardTall, boardUp, keyDown } from "./keyboard";
import { isTool } from "./tool";

/** It was stopped, or taken elsewhere, in the middle of something. */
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
  el instanceof HTMLElement &&
  el.getClientRects().length > 0 &&
  !el.closest("[inert]") &&
  (!el.closest(TOOLS) || el.closest(".demo-browser") !== null);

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

/** The second finger of a pinch. */
function finger(x: number, y: number) {
  const el = document.createElement("i");
  isTool(el);
  el.className = "sp-hand";
  el.dataset.kind = "finger";
  el.dataset.seen = "";
  const at = (px: number, py: number) => (el.style.translate = `${px}px ${py}px`);
  at(x, y);
  document.body.append(el);
  const lift = () => {
    delete el.dataset.seen;
    setTimeout(() => el.remove(), 420);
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

/** What a hand sets going outside the app. */
export interface Stage {
  /** The browser around the page, with the extension in it. */
  browser: (how: Browser | null) => void;
}

export function makeHands(signal: AbortSignal, ghost: Ghost, stage: Stage) {
  const alive = () => {
    if (signal.aborted) throw new Stopped();
  };
  const rest = (ms: number) =>
    new Promise<void>((resolve, reject) => {
      if (signal.aborted) return reject(new Stopped());
      const stop = () => (clearTimeout(t), reject(new Stopped()));
      const t = setTimeout(() => {
        signal.removeEventListener("abort", stop);
        resolve();
      }, ms);
      signal.addEventListener("abort", stop, { once: true });
    });
  /** Waits, as long as a person would. */
  const wait = (ms: number) => rest(ms * quick());
  const comes = async (ready: () => boolean, ms = PATIENCE_MS): Promise<boolean> => {
    // (On a jump the clock runs, and what is waited for is really worked out.)
    const time = () => (isRushed() ? real.now() : performance.now());
    let left = ms;
    while (!ready()) {
      if (left < 0) return false;
      const from = time();
      await rest(40);
      // (However long it was: while the journey stands still nothing could come.)
      left -= Math.min(time() - from, 400);
    }
    alive();
    return true;
  };
  const find = async (what: What): Promise<HTMLElement> => {
    let el: HTMLElement | null = null;
    if (!(await comes(() => (el = look(what)) !== null)))
      throw new Error(
        `Not on this page: ${JSON.stringify(what instanceof RegExp ? String(what) : what)}`,
      );
    return el!;
  };
  /** It has come to rest: nobody presses what is still on its way. */
  const stands = async (el: Element) => {
    if (isRushed()) return;
    let was = el.getBoundingClientRect();
    for (let i = 0; i < 60; i++) {
      await rest(34);
      const now = el.getBoundingClientRect();
      if (Math.abs(now.top - was.top) < 0.5 && Math.abs(now.left - was.left) < 0.5) return;
      was = now;
    }
  };
  /** In the middle of the screen, unless it can be reached where it is. */
  const bring = async (what: What): Promise<HTMLElement> => {
    let el = await find(what);
    // A keyboard that goes takes what stood over it along.
    await comes(() => !document.querySelector(".demo-board[data-down]"), 1500);
    await stands(el);
    // (What was there first may be another one by now.)
    if (!el.isConnected) el = await find(what);
    const r = el.getBoundingClientRect();
    const middle = r.top + Math.min(r.height, innerHeight) / 2;
    const free = innerHeight - boardTall();
    if (middle > free * 0.2 && middle < free * 0.8) return el;
    // Further down, too, when nothing lies over it: the page need not move for it.
    const there = document
      .elementsFromPoint(r.left + r.width / 2, middle)
      .find((e) => !e.closest(TOOLS));
    if (middle > free / 2 && middle < free - 24 && el.contains(there ?? null)) return el;
    const scroller = scrollerOf(el);
    // What stays where it is (the tab bar) does not come nearer by scrolling.
    if (scroller === document.scrollingElement && isFixed(el)) return el;
    const was = scroller.scrollTop;
    await glide(scroller, was + middle - free * 0.45, signal);
    alive();
    if (Math.abs(scroller.scrollTop - was) > 3) await wait(260);
    return el;
  };
  const focusCache = () => queryClient.getQueryData<FocusCache>(keys.focus)!;

  const hands = {
    signal,
    wait,
    /** Whether it comes to that, in time. */
    comes,
    /** Waits for something that has to come. */
    async until(ready: () => boolean, ms?: number): Promise<void> {
      if (!(await comes(ready, ms))) throw new Error(`It did not come: ${String(ready)}`);
    },
    find,
    bring,
    browser: stage.browser,
    /** Something about the extension is otherwise from now on: it is offline, say. */
    extension: (change: Record<string, unknown>) => window.stellarExtension?.store(change),
    /** On a jump: what is only looked at need not be shown. */
    isPassing: isRushed,

    async tap(what: What, brisk = false): Promise<void> {
      const el = await bring(what);
      if ((el as HTMLButtonElement).disabled)
        await comes(() => !(el as HTMLButtonElement).disabled, 4000);
      if (!isRushed()) {
        const r = el.getBoundingClientRect();
        const x = r.left + Math.min(r.width / 2, 120);
        const y = r.top + Math.min(r.height / 2, 60);
        await ghost.to(x, y, signal, brisk);
        alive();
        const under = document.elementsFromPoint(x, y).find((e) => !e.closest(TOOLS));
        const target = under && el.contains(under) ? under : el;
        const at = { clientX: x, clientY: y };
        ghost.down();
        press(target, "down", 71, at);
        try {
          await rest((brisk ? 50 : 110) * quick());
        } finally {
          press(target, "up", 71, at);
          ghost.up();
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
      await ghost.to(x + pinch, y, signal);
      alive();
      ghost.down();
      const dot = { at: ghost.at, lift: ghost.up };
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
        // (A held finger is one after a real while, however fast the journey plays.)
        await (hold > 0 && !isRushed() ? rest(hold) : wait(120));
        const began = performance.now();
        for (let t = 0; t < 1;) {
          await rest(14);
          t = Math.min(1, (performance.now() - began) / Math.max(1, ms * quick()));
          fire("move", t * t * (3 - 2 * t));
        }
        await wait(160);
      } finally {
        fire("up", 1);
        for (const { dot } of hands) dot.lift();
      }
      await wait(60);
    },
    /** Writes into a field, letter by letter, in the place of what is in it. */
    async type(what: What, text: string, after = false): Promise<void> {
      let el = (await bring(what)) as HTMLInputElement | HTMLTextAreaElement;
      if (document.activeElement !== el) {
        await hands.tap(what);
        el.focus({ preventScroll: true });
        if (await boardUp()) {
          await wait(360);
          el = (await bring(what)) as typeof el;
        }
      }
      const proto = Object.getPrototypeOf(el) as object;
      // (Past React, which would otherwise think that it had put the words there itself.)
      const set = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
      const fill = (words: string) => {
        set.call(el, words);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.scrollTop = el.scrollHeight;
      };
      const was = after ? el.value : "";
      // A key is not typed by anybody: it is put in at once.
      if (isRushed() || text.startsWith("eyJ")) fill(was + text);
      else {
        if (!after && el.value) {
          fill("");
          await wait(200);
        }
        for (let end = 1; end <= text.length; end++) {
          fill(was + text.slice(0, end));
          keyDown(text[end - 1]!);
          await wait(/[ ,.]/.test(text[end - 1]!) ? 95 : 58);
        }
      }
      await wait(260);
    },
    /** Sets a choice or a day: what the phone shows for it is the phone's own. */
    async put(css: string, value: string): Promise<void> {
      const el = (await find({ css })) as HTMLInputElement | HTMLSelectElement;
      const proto = Object.getPrototypeOf(el) as object;
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
      for (const type of ["input", "change"]) el.dispatchEvent(new Event(type, { bubbles: true }));
      await wait(60);
    },
    /** Out of the field, which is when it is looked at. */
    async leave(): Promise<void> {
      (document.activeElement as HTMLElement | null)?.blur();
      boardDown();
      await wait(420);
    },
    /** Digit by digit, as a finger would. */
    async passcode(digits: string): Promise<void> {
      await comes(() => {
        const pad = document.querySelector('[data-testid="keypad"]');
        return pad !== null && !pad.querySelector('[aria-disabled="true"]');
      });
      for (const digit of digits) {
        await hands.tap(digit, true);
        await wait(70);
      }
    },
    /** Back to the top of the page. */
    async top(): Promise<void> {
      await glide(document.scrollingElement!, 0, signal);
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
      await comes(() => all().length < many, 2500);
      await wait(300);
    },
    /** A tap on the page itself, where there is nothing to press. */
    async touchPage(): Promise<void> {
      const at = { clientX: innerWidth / 2, clientY: innerHeight * 0.12 };
      await ghost.to(at.clientX, at.clientY, signal);
      ghost.down();
      press(document.body, "down", 71, at);
      await wait(110);
      press(document.body, "up", 71, at);
      ghost.up();
    },
    async hover(what: What): Promise<void> {
      const el = await bring(what);
      const r = el.getBoundingClientRect();
      await ghost.to(r.left + Math.min(90, r.width / 2), r.top + r.height / 2, signal);
      el.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
    },
    /** The other mouse button. */
    async menu(what: What): Promise<void> {
      const el = await bring(what);
      const r = el.getBoundingClientRect();
      const at = { clientX: r.left + r.width / 3, clientY: r.top + r.height / 2 };
      await ghost.to(at.clientX, at.clientY, signal);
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
    /** The month that is on show. */
    month: currentToday().slice(0, 7),
    /** A day of the month of routines, `offset` days from today. */
    async day(offset: number): Promise<void> {
      const date = addDays(currentToday(), offset);
      const shown = hands.month;
      const wanted = date.slice(0, 7);
      if (shown !== wanted) await hands.tap(wanted > shown ? "Next month" : "Previous month");
      hands.month = wanted;
      const day = new Date(`${date}T12:00:00Z`).getUTCDate();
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
      goTo(here(path));
      await comes(() => window.location.pathname === here(path));
      await wait(500);
    },
    /** Something that cannot be drawn comes into the app itself. Gives what mends it. */
    async breakApp(): Promise<() => void> {
      const query = queryClient.getQueryCache().find({ queryKey: keys.settings });
      const good = query?.state.data;
      const bad = {};
      Object.defineProperty(bad, "sky_neighbours", {
        enumerable: true,
        get() {
          throw new Error("Made for the demo.");
        },
      });
      try {
        query?.setState({ data: bad });
      } catch {
        // Whoever listens to it breaks at once, and the app with the next picture it makes.
      }
      await find("Reload");
      return () => query?.setState({ data: good });
    },
    /** A file is chosen to be imported. */
    async file(format: string): Promise<void> {
      const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
      const files = new DataTransfer();
      const text = JSON.stringify({ format });
      files.items.add(new File([text], "stellar-2026-12-01.json", { type: "application/json" }));
      input.files = files.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    },
    /** A control in there, by its name or a selector: tapped, or written into. */
    async inside(what: string, text?: string): Promise<void> {
      const frame = () => document.querySelector<HTMLIFrameElement>(".demo-browser iframe");
      const look = () => {
        const page = frame()?.contentDocument;
        if (!page) return undefined;
        if (/^[[#.]|^input/.test(what)) return page.querySelector<HTMLElement>(what);
        return [...page.querySelectorAll<HTMLElement>("button")].find((b) => nameOf(b) === what);
      };
      await comes(() => Boolean(look()));
      const el = look();
      const [outer, r] = [frame()?.getBoundingClientRect(), el?.getBoundingClientRect()];
      if (!el || !outer || !r) throw new Error(`Not in the extension: ${what}`);
      if (!isRushed()) {
        const x = outer.left + r.left + r.width / 2;
        const y = outer.top + r.top + r.height / 2;
        await ghost.to(x, y, signal, what.length === 1);
        alive();
        ghost.down();
        await rest(90 * quick());
        ghost.up();
      }
      if (text === undefined) el.click();
      else {
        const field = el as HTMLInputElement;
        const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!;
        for (let end = isRushed() ? text.length : 1; end <= text.length; end++) {
          set.call(field, text.slice(0, end));
          field.dispatchEvent(
            new (field.ownerDocument.defaultView as typeof window).Event("input", {
              bubbles: true,
            }),
          );
          await wait(52);
        }
      }
      await wait(120);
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
        await glide(scroller, to, signal, 1100);
        await wait(620);
        if (to >= way) break;
      }
      await glide(scroller, 0, signal, 900);
      await wait(300);
    },
    /** Down the page, by so much. */
    async down(by: number): Promise<void> {
      await glide(document.scrollingElement!, window.scrollY + by, signal);
      alive();
      await wait(300);
    },
    /** One of the app's own messages, as it says it when that happens. */
    say(what: "both" | "refused"): void {
      sayKept(what, "A task");
    },
    /** To another page, by the app's own navigation. */
    async go(page: "" | "tasks" | "goals" | "routines" | "focus" | "settings"): Promise<void> {
      const path = here(`/${page}`);
      if (page === "settings" && !isWide()) {
        // On a phone the way there is on Home.
        if (window.location.pathname !== here("/")) await hands.go("");
        await hands.tap({ css: `a[href="${path}"]` });
      } else await hands.tap({ css: `nav[aria-label="Main"] a[href="${path}"]` });
      await comes(() => window.location.pathname === path);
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
      await comes(() => skyPlace().drawn, 6000);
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
    const apply = () => {
      markElsewhere();
      upsertRow(table, row as unknown as Collections[T]);
      if (table === "sp_tasks" && isBusy())
        setTimeout(() => outOfSight(`task:${String(after.id)}`), 80);
    };
    if (!fromAfar(table, before, row, apply)) apply();
  }
  return hands;
}
