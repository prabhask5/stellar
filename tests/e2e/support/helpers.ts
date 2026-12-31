import { atRest, findProblems } from "./invariants";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import {
  type APIRequestContext,
  type BrowserContext,
  expect,
  type Page,
  test as base,
  type WebSocket,
} from "@playwright/test";
import pg from "pg";

/** Dev-only values for the local stack (dev/supabase/dev.env). */
function devEnv(): Record<string, string> {
  // E2E_STACK_ENV points the suite at another local stack (the official bundle, see dev/README.md).
  const file = process.env.E2E_STACK_ENV
    ? path.resolve(process.env.E2E_STACK_ENV)
    : path.resolve(import.meta.dirname, "../../../dev/supabase/dev.env");
  const out: Record<string, string> = {};
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (m?.[1]) out[m[1]] = m[2] ?? "";
  }
  return out;
}

export const ENV = devEnv();
export const SUPABASE_URL = ENV.SUPABASE_URL ?? "http://127.0.0.1:54321";
export const ANON_KEY = ENV.SUPABASE_ANON_KEY ?? "";
export const SERVICE_KEY = ENV.SUPABASE_SERVICE_ROLE_KEY ?? "";
export const DATABASE_URL = ENV.DATABASE_URL ?? "";
export const PASSCODE = "246810";
/** The app's data directory (see playwright.config.ts). Relative values resolve against tests/e2e. */
export const DATA_DIR = path.resolve(
  import.meta.dirname,
  "..",
  process.env.E2E_DATA_DIR ?? ".tmp/data",
);
export const SHOTS_DIR = path.resolve(import.meta.dirname, "../.tmp/shots");
export const DEVICE = { name: "Playwright", kind: "web" } as const;

export async function sql<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  client.on("error", () => {});
  await client.connect();
  try {
    return (await client.query<T>(text, params as never[])).rows;
  } finally {
    await client.end();
  }
}

/** Back to a brand-new, unconfigured instance: no config, no owner, no data. */
export async function resetInstance(): Promise<void> {
  for (const f of ["config.json", "lockout.json"]) rmSync(path.join(DATA_DIR, f), { force: true });
  await sql("delete from auth.users where email = 'owner@stellar.local'");
}

export function clearLockout(): void {
  rmSync(path.join(DATA_DIR, "lockout.json"), { force: true });
}

/** Removes the owner's content but keeps the account, settings and session. */
export async function wipeData(): Promise<void> {
  await sql(`
    do $$
    declare uid uuid := (select id from auth.users where email = 'owner@stellar.local');
    begin
      if uid is null then return; end if;
      delete from public.sp_tasks where user_id = uid;
      delete from public.sp_task_lists where user_id = uid;
      delete from public.sp_goals where user_id = uid;
      delete from public.sp_goal_lists where user_id = uid;
      delete from public.sp_routines where user_id = uid;
      delete from public.sp_blocked_sites where user_id = uid;
      delete from public.sp_focus_sessions where user_id = uid;
      delete from public.sp_quotes where user_id = uid;
      delete from public.sp_events where user_id = uid;
      delete from public.sp_tombstones where user_id = uid;
      delete from public.sp_push_subscriptions where user_id = uid;
      update public.sp_focus_state set status = 'idle', phase = 'focus', round = 1, phase_started_at = null,
        phase_ends_at = null, paused_remaining_ms = null, phase_total_ms = null, session_id = null,
        last_completed_at = null, last_completed_phase = null, notified_phase_end_at = null, version = 0 where user_id = uid;
      update public.sp_focus_settings set focus_min = 25, short_break_min = 5, long_break_min = 15,
        rounds_before_long = 4, auto_start_breaks = false, auto_start_focus = false, focus_list_on = true,
        nuclear_list_on = true
        where user_id = uid;
      update public.sp_settings set timezone = 'UTC', week_start = 1, birthdate = null, lifespan_years = 85,
        quality_tier = 'auto', show_completed = false, lock_after_minutes = null,
        sky_neighbours = true, sky_remote = true, sky_aside = true where user_id = uid;
    end $$;`);
}

export async function ownerId(): Promise<string> {
  const rows = await sql<{ id: string }>(
    "select id from auth.users where email = 'owner@stellar.local'",
  );
  if (!rows[0]) throw new Error("Owner does not exist yet");
  return rows[0].id;
}

/** Performs the whole setup through the HTTP API (the wizard itself is covered by its own spec). */
export async function ensureConfigured(request: APIRequestContext): Promise<void> {
  const health = await (await request.get("/api/health")).json();
  if (health.configured) return;
  const connect = await request.post("/api/setup/connect", {
    data: {
      url: SUPABASE_URL,
      anonKey: ANON_KEY,
      serviceRoleKey: SERVICE_KEY,
      databaseUrl: DATABASE_URL,
    },
  });
  expect((await connect.json()).saved, "connect").toBe(true);
  const migrate = await request.post("/api/setup/migrate");
  expect(await migrate.text(), "migrate").toContain('"type":"result","ok":true');
  const passcode = await request.post("/api/setup/passcode", {
    data: { passcode: PASSCODE, confirm: PASSCODE, device: DEVICE },
  });
  expect(passcode.ok(), `passcode: ${await passcode.text()}`).toBe(true);
}

/** Signs a browser context in with the passcode, so pages open already unlocked. */
export async function signIn(context: BrowserContext): Promise<void> {
  clearLockout();
  const res = await context.request.post("/api/v1/auth/passcode", {
    data: { passcode: PASSCODE, device: DEVICE },
  });
  expect(res.ok(), `sign in: ${await res.text()}`).toBe(true);
  await notNew(context);
}

/**
 * The app has been on this device before: it does not open like the first time in this tab, and does
 * not fly home. Both have tests of their own.
 */
export async function notNew(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    try {
      sessionStorage.setItem("sp-opened", "1");
      // How to keep it on the Home Screen was said before, too (pwa.spec.ts).
      localStorage.setItem("sp-install-hint", "1");
      // Asked for before the app asks: what is stored here is read in the order it was asked for.
      const open = indexedDB.open("stellar-cache");
      open.onupgradeneeded = () => {
        open.result
          .createObjectStore("query")
          .put(
            { timestamp: Date.now(), buster: "", clientState: { mutations: [], queries: [] } },
            "client",
          );
      };
      open.onsuccess = () => open.result.close();
    } catch {
      // A page with no storage of its own.
    }
  });
}
export type Insets = "island" | "notch" | "installed" | "landscape" | "none";

export function insetsFor(projectName: string): Insets {
  if (projectName.includes("landscape")) return "landscape";
  return projectName.includes("iphone-15-pro") ? "island" : "none";
}

/** Simulates device safe areas with the test-only `sp-insets-*` classes. */
export async function applyInsets(page: Page, insets: Insets): Promise<void> {
  if (insets === "none") return;
  await page.addInitScript((cls) => {
    // React owns <html>'s attributes during hydration, so keep the class in place.
    const add = () => {
      const el = document.documentElement;
      if (el && !el.classList.contains(cls)) el.classList.add(cls);
    };
    const watch = () => {
      add();
      new MutationObserver(add).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class"],
      });
    };
    if (document.documentElement) watch();
    else document.addEventListener("readystatechange", watch, { once: true });
  }, `sp-insets-${insets}`);
}

/** The page has finished arriving: nothing on it is still on its way to its place. */
export async function arrived(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      !document.documentElement.hasAttribute("data-first") &&
      !document.querySelector("[data-waiting], .sp-ghost") &&
      [...document.querySelectorAll("main .glass, main [data-arrive]")].every((el) =>
        el.getAnimations().every((a) => a.playState !== "running"),
      ),
  );
}

let ipCounter = 0;
/** A distinct client address, so per-IP rate limits never couple unrelated tests. */
export function uniqueIp(): string {
  ipCounter += 1;
  const n = (process.pid * 131 + ipCounter) % 65_000;
  return `10.${Math.floor(Math.random() * 250) + 1}.${Math.floor(n / 250) + 1}.${(n % 250) + 1}`;
}

export const test = base.extend<{ shot: (name: string) => Promise<void> }>({
  extraHTTPHeaders: async ({}, use) => {
    await use({ "x-forwarded-for": uniqueIp() });
  },
  page: async ({ page }, use, testInfo) => {
    await applyInsets(page, insetsFor(testInfo.project.name));
    await use(page);
    // Whatever the test was about, the screen it ended on must be sound (see invariants.ts).
    // Only for tests that passed: a failing test is already reported, on a half-finished screen.
    if (testInfo.status === "passed" && !page.isClosed() && process.env.INVARIANTS !== "0") {
      await atRest(page).catch(() => {});
      const look = () => page.evaluate(findProblems).catch(() => [] as string[]);
      await expect
        .poll(look, { message: "UX invariants on the screen this test ended on", timeout: 4000 })
        .toEqual([]);
    }
  },
  shot: async ({ page }, use, testInfo) => {
    await use(async (name: string) => {
      const dir = path.join(SHOTS_DIR, testInfo.project.name);
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: path.join(dir, `${name}.png`), animations: "disabled" });
    });
  },
});

export { atRest, expect };

/**
 * Waits until the page is interactive: its client code has run, so global key handlers
 * (⌘K, shortcuts) exist. A key pressed straight after `goto` can arrive before that, which
 * no person can do. The attribute is set by a client effect once the app has started.
 */
export async function hydrated(page: Page): Promise<void> {
  await page.locator('html[data-touch-feel="on"]').waitFor();
}

const realtimeSockets = new WeakMap<Page, WebSocket>();

/**
 * Resolves once the page's Realtime channel has joined and the server has confirmed its
 * database feed ("Subscribed to PostgreSQL"). Call it before navigating.
 */
export function realtimeReady(page: Page, timeout = 20_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Realtime did not confirm the database feed in time.")),
      timeout,
    );
    page.on("websocket", (ws) => {
      if (!ws.url().includes("/realtime/")) return;
      realtimeSockets.set(page, ws);
      ws.on("framereceived", (frame) => {
        if (String(frame.payload).includes("Subscribed to PostgreSQL")) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
  });
}

/**
 * Resolves when the page next receives a database change for `table` over Realtime: the
 * echo of something the test just did, or another device's change. Call it before the
 * action (after `realtimeReady`), await it after.
 */
export function realtimeChange(page: Page, table: string, timeout = 20_000): Promise<void> {
  const ws = realtimeSockets.get(page);
  if (!ws) throw new Error("Call realtimeReady(page) before navigating.");
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`No Realtime change for ${table} arrived in time.`)),
      timeout,
    );
    ws.on("framereceived", (frame) => {
      const text = String(frame.payload);
      if (text.includes("postgres_changes") && text.includes(`"${table}"`)) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
}

/**
 * Proves that database changes are reaching these pages and will keep doing so, for a test
 * that is about to time one. Use after `realtimeReady`, and allow the test a few minutes.
 *
 * The Realtime server counts database changes for the whole instance in 5-second buckets
 * and averages them over a minute; above 100 a second it broadcasts none until the burst
 * has left that minute. Tests share one server, and creating or deleting a large data set
 * (the screens sweep's seed, a reset of the instance) is such a burst. A timed assertion
 * soon after would be measuring the limiter, which also only trips at its next tick, so
 * a change or two can still get through first.
 *
 * So this repeats a write that changes nothing on screen until every page has received it
 * every second for longer than one tick.
 */
export async function realtimeDelivering(...pages: Page[]): Promise<void> {
  const seen = pages.map(() => false);
  pages.forEach((page, i) => {
    const ws = realtimeSockets.get(page);
    if (!ws) throw new Error("Call realtimeReady(page) before navigating.");
    const listen = (socket: WebSocket) =>
      socket.on("framereceived", (frame) => {
        if (String(frame.payload).includes('"sp_focus_settings"')) seen[i] = true;
      });
    listen(ws);
    // The app connects again when a connection is lost, and goes on from there.
    page.on("websocket", (socket) => {
      if (socket.url().includes("/realtime/")) listen(socket);
    });
  });
  const TICK_SECONDS = 5;
  let inARow = 0;
  await expect
    .poll(
      async () => {
        seen.fill(false);
        await sql(
          "update public.sp_focus_settings set updated_at = now() where user_id = (select id from auth.users where email = 'owner@stellar.local')",
        );
        await new Promise((r) => setTimeout(r, 1000));
        inARow = seen.every(Boolean) ? inARow + 1 : 0;
        return inARow;
      },
      { timeout: 150_000, intervals: [0] },
    )
    .toBeGreaterThan(TICK_SECONDS + 1);
}

/** Waits until the service worker is active and controls the page: the app is installed. */
export async function waitForServiceWorker(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const reg = await navigator.serviceWorker.getRegistration();
          return Boolean(reg?.active) && Boolean(navigator.serviceWorker.controller);
        }),
      { timeout: 30_000 },
    )
    .toBe(true);
}

/**
 * Cuts the network the way a device loses it: after the app has been installed. Offline
 * use rests on the service worker having cached the app's code, so a test that goes
 * offline a moment after the first paint of a brand-new browser profile would be testing
 * a half-downloaded app (lazily loaded code fails to arrive), not offline behaviour.
 */
export async function goOffline(context: BrowserContext, page: Page): Promise<void> {
  await waitForServiceWorker(page);
  // Nothing still downloading that the cut would abort half-way.
  await page.waitForLoadState("networkidle");
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
}

export async function goOnline(context: BrowserContext, page: Page): Promise<void> {
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
}

/** An iPhone project of either engine (touch input, iOS user agent). */
export const isTouch = (projectName: string) => projectName.includes("iphone");
/** A project that gets the phone layout (tab bar, sheets). Landscape is 852px wide: the rail layout. */
export const isPhone = (projectName: string) =>
  isTouch(projectName) && !projectName.includes("landscape");
/** Below 1024px the task lists are a segment of the Tasks page; from there up they are a column. */
export const listsInTab = (projectName: string) => isTouch(projectName);
/** Date and emoji pickers open in a sheet (with Save) on every iPhone project, sideways included. */
export const pickersInSheet = (projectName: string) => isTouch(projectName);
export const isWebKit = (projectName: string) => projectName.startsWith("webkit");

/** Enters a passcode the way the device would: keypad taps on touch, typing with a keyboard. */
export async function enterPasscode(
  page: Page,
  passcode: string,
  projectName: string,
): Promise<void> {
  // The pad listens for keys once it has hydrated; typing earlier would go nowhere.
  await page.locator('[data-testid="keypad"]').last().waitFor();
  await page.locator('[data-testid="lock"]:not([data-ready])').waitFor({ state: "detached" });
  if (isTouch(projectName)) {
    for (const digit of passcode)
      await page.getByRole("button", { name: digit, exact: true }).tap();
  } else {
    await page.keyboard.type(passcode, { delay: 15 });
  }
}

/**
 * A touch swipe. Chromium gets genuine touch input through the DevTools protocol
 * (touchstart → touchmove… → touchend). WebKit and Firefox have no touch-drag
 * automation, so they get the pointer-event sequence a finger produces, dispatched
 * on the element under the start point.
 */
export async function swipe(
  page: Page,
  from: { x: number; y: number },
  dx: number,
  dy = 0,
  steps = 10,
  opts: { hold?: number; stepDelay?: number } = {},
): Promise<void> {
  const stepDelay = opts.stepDelay ?? 16;
  if (page.context().browser()?.browserType().name() === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    const point = (x: number, y: number) => [{ x: Math.round(x), y: Math.round(y), id: 1 }];
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: point(from.x, from.y),
    });
    if (opts.hold) await page.waitForTimeout(opts.hold);
    for (let i = 1; i <= steps; i++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: point(from.x + (dx * i) / steps, from.y + (dy * i) / steps),
      });
      await page.waitForTimeout(stepDelay);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
    return;
  }
  const fire = (type: string, x: number, y: number) =>
    page.evaluate(
      ([t, px, py, sx, sy]) => {
        const w = window as unknown as { __spSwipeTarget?: Element | null };
        if (t === "pointerdown") w.__spSwipeTarget = document.elementFromPoint(sx, sy);
        const target = w.__spSwipeTarget ?? document.body;
        const init = {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: 7,
          pointerType: "touch",
          isPrimary: true,
          clientX: px,
          clientY: py,
          screenX: px,
          screenY: py,
          button: t === "pointermove" ? -1 : 0,
          buttons: t === "pointerup" ? 0 : 1,
          width: 24,
          height: 24,
          pressure: t === "pointerup" ? 0 : 0.5,
        };
        const touchInit = () => {
          const touch = new Touch({ identifier: 7, target, clientX: px, clientY: py });
          const list = t === "pointerup" ? [] : [touch];
          return {
            bubbles: true,
            cancelable: true,
            composed: true,
            touches: list,
            targetTouches: list,
            changedTouches: [touch],
          };
        };
        const touchType = {
          pointerdown: "touchstart",
          pointermove: "touchmove",
          pointerup: "touchend",
        }[t] as string;
        target.dispatchEvent(new PointerEvent(t, init));
        try {
          if (typeof Touch === "function")
            target.dispatchEvent(new TouchEvent(touchType, touchInit()));
        } catch {
          // Desktop WebKit builds expose Touch but cannot construct it; pointer events carry the gesture.
        }
        if (t === "pointerup") w.__spSwipeTarget = null;
      },
      [type, x, y, from.x, from.y] as const,
    );
  await fire("pointerdown", from.x, from.y);
  if (opts.hold) await page.waitForTimeout(opts.hold);
  for (let i = 1; i <= steps; i++) {
    await fire("pointermove", from.x + (dx * i) / steps, from.y + (dy * i) / steps);
    await page.waitForTimeout(stepDelay);
  }
  await fire("pointerup", from.x + dx, from.y + dy);
}

/**
 * Waits until the query cache saved on the device (IndexedDB) holds these collections.
 * The app writes it a moment after the data arrives; going offline before that would test
 * a device that has never held the data.
 */
export async function waitForSavedCache(page: Page, collections: string[]): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(async (wanted) => {
          // Opening a database that does not exist yet would create it without its store.
          if (!(await indexedDB.databases()).some((d) => d.name === "stellar-cache")) return wanted;
          const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const open = indexedDB.open("stellar-cache");
            open.onsuccess = () => resolve(open.result);
            open.onerror = () => reject(open.error);
          });
          try {
            if (!db.objectStoreNames.contains("query")) return wanted;
            const saved = await new Promise<
              { clientState?: { queries?: { queryKey: unknown[] }[] } } | undefined
            >((resolve, reject) => {
              const get = db.transaction("query").objectStore("query").get("client");
              get.onsuccess = () => resolve(get.result);
              get.onerror = () => reject(get.error);
            });
            const have = new Set(
              (saved?.clientState?.queries ?? []).map((q) => String(q.queryKey[0])),
            );
            return wanted.filter((name) => !have.has(name));
          } finally {
            db.close();
          }
        }, collections),
      { message: "collections not yet saved on the device", timeout: 20_000 },
    )
    .toEqual([]);
}

/**
 * A second press this soon after the first, and on the same spot of the screen, is not heard by what has
 * only just come there (lib/client/twice.ts). Where a test presses two things that a page has scrolled to
 * the same spot, it leaves the time between them that a hand needs.
 */
export const asAHand = (page: Page) => page.waitForTimeout(450);
