import { readFileSync, writeFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { fromRoot } from "../support/paths";
import {
  applyInsets,
  ensureConfigured,
  expect,
  isTouch,
  type Insets,
  signIn,
  sql,
  test,
  wipeData,
  waitForSavedCache,
  waitForServiceWorker,
} from "./support/helpers";

interface Shortcut {
  icons: { src: string; sizes: string }[];
}
/** How large a PNG is, as a manifest says it. */
const size = (png: Buffer) => `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;

const OWNER = "(select id from auth.users where email = 'owner@stellar.local')";

/** Waits until the worker has cached every app route. */
async function waitForWarmShell(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const cache = await caches.open("stellar-pages-v1");
          const keys = (await cache.keys()).map((r) => new URL(r.url).pathname);
          return ["/", "/tasks", "/goals", "/routines", "/focus", "/settings"].every((p) =>
            keys.includes(p),
          );
        }),
      { timeout: 30_000 },
    )
    .toBe(true);
}

test.describe("PWA", () => {
  test.beforeAll(async ({ request }) => {
    await ensureConfigured(request);
  });
  test.beforeEach(async ({ context }) => {
    await wipeData();
    await signIn(context);
  });

  test("manifest, icons and iOS meta are in place", async ({ page, request }, info) => {
    const manifest = await (await request.get("/manifest.webmanifest")).json();
    expect(manifest).toMatchObject({
      name: "Stellar",
      short_name: "Stellar",
      display: "standalone",
      orientation: "any",
      background_color: "#070615",
      theme_color: "#070615",
    });
    expect(manifest.icons.some((i: { purpose: string }) => i.purpose === "maskable")).toBe(true);
    expect(manifest.shortcuts.map((s: { name: string }) => s.name)).toEqual([
      "New task",
      "Start focus",
    ]);
    for (const icon of [...manifest.icons, ...manifest.shortcuts.flatMap((s: Shortcut) => s.icons)])
      expect(size(await (await request.get(icon.src)).body()), icon.src).toBe(icon.sizes);

    await page.goto("/");
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
      "content",
      /viewport-fit=cover/,
    );
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#070615");
    await expect(
      page.locator('meta[name="apple-mobile-web-app-status-bar-style"]'),
    ).toHaveAttribute("content", "black-translucent");
    const home = page.locator('link[rel="apple-touch-icon"]');
    await expect(home).toHaveAttribute("sizes", "180x180");
    const kept = await request.get((await home.getAttribute("href"))!);
    expect(size(await kept.body())).toBe("180x180");
    // One for a light browser and one for a dark one.
    for (const [scheme, drawing] of [
      ["light", "day"],
      ["dark", "night"],
    ]) {
      const tab = page.locator(`link[rel="icon"][media="(prefers-color-scheme: ${scheme})"]`);
      await expect(tab).toHaveAttribute("href", new RegExp(`tab-${drawing}\\.png`));
      expect(size(await (await request.get((await tab.getAttribute("href"))!)).body())).toBe(
        await tab.getAttribute("sizes"),
      );
    }
    await expect(page.locator('link[rel="icon"]')).toHaveCount(2);
    // Without this one iOS shows no launch picture, only black and then white.
    await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute(
      "content",
      "yes",
    );
    const splash = page.locator('link[rel="apple-touch-startup-image"]');
    expect(await splash.count()).toBeGreaterThanOrEqual(12);
    const first = await splash.first().getAttribute("href");
    expect((await request.get(first!)).ok()).toBe(true);
    // How to keep it on the Home Screen is said in Safari on an iPhone, and once.
    const hint = page.locator('.sp-message[data-about="home-screen"]');
    if (isTouch(info.project.name)) {
      await page.addInitScript(() => {
        if (!sessionStorage.getItem("told")) localStorage.removeItem("sp-install-hint");
        sessionStorage.setItem("told", "1");
      });
      await page.reload();
      await expect(hint).toContainText("Keep Stellar as an app.", { timeout: 15_000 });
      await expect(hint).toContainText("Share, then Add to Home Screen.");
      await hint.getByRole("button", { name: "Put this away" }).click();
      await expect(hint).toHaveCount(0);
      await page.reload();
      await expect(page.getByTestId("today-card")).toBeVisible();
      await page.waitForTimeout(7000);
    }
    await expect(hint).toHaveCount(0);
  });

  test.describe("without the service worker", () => {
    // WebKit does not show a test the requests of a page that a service worker controls.
    test.use({ serviceWorkers: "block" });

    test("a server that stays away takes nothing from the device, launch after launch", async ({
      page,
    }) => {
      await sql(
        `insert into sp_tasks (user_id, name, due_date) values (${OWNER}, 'Cached task', sp__today(${OWNER}))`,
      );
      await page.goto("/tasks");
      await expect(page.getByTestId("today-tab")).toContainText("Cached task");
      await waitForSavedCache(page, ["sp_tasks", "sp_goals", "settings", "focus", "focus_stats"]);

      // The connection is fine; the database does not answer. Every refresh fails for good.
      let refused = 0;
      await page.route("**/rest/v1/**", (route) => {
        if (route.request().url().includes("/sp_tasks")) refused++;
        return route.abort();
      });
      for (let launch = 1; launch <= 2; launch++) {
        refused = 0;
        await page.reload();
        await expect(page.getByTestId("today-tab")).toContainText("Cached task");
        // The first try and its two repeats have failed, and the copy was saved again since.
        await expect.poll(() => refused, { timeout: 30_000 }).toBeGreaterThanOrEqual(3);
        await page.waitForTimeout(1500); // the throttle of the saved copy (persist.ts)
        await waitForSavedCache(page, ["sp_tasks", "sp_goals", "settings", "focus", "focus_stats"]);
      }
    });
  });

  test("opens offline from the service worker, queues changes, and replays them on reconnect", async ({
    page,
    context,
  }) => {
    await sql(
      `insert into sp_tasks (user_id, name, due_date) values (${OWNER}, 'Cached task', sp__today(${OWNER}))`,
    );
    await page.goto("/tasks");
    await expect(page.getByTestId("today-tab")).toContainText("Cached task");
    await waitForServiceWorker(page);
    await waitForWarmShell(page);
    // Everything the offline part shows must be in the cache saved on the device first.
    await waitForSavedCache(page, ["sp_tasks", "settings", "focus"]);

    await context.setOffline(true);
    await page.reload();
    // Shell and data both come from the device.
    await expect(page.getByRole("heading", { name: "Tasks", level: 1 })).toBeVisible();
    await expect(page.getByTestId("today-tab")).toContainText("Cached task");

    // Work offline: add, then complete.
    const name = page.getByLabel("Task name");
    await name.fill("Written offline");
    await name.press("Enter");
    await expect(page.getByTestId("today-tab")).toContainText("Written offline");
    await page.getByRole("checkbox", { name: "Complete “Cached task”" }).click();
    await expect(page.getByRole("list", { name: "Completed today" })).toContainText("Cached task");
    expect(
      (await sql(`select count(*)::int as n from sp_tasks where name = 'Written offline'`))[0]?.n,
    ).toBe(0);

    // A route never opened in this session still boots offline, and says so.
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
    await expect(
      page
        .getByText(/^No signal/)
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
    await page.goto("/focus");
    await expect(page.getByTestId("timer-clock")).toHaveText("25:00");
    // The timer works offline too.
    await page.getByRole("button", { name: "Start focus" }).click();
    await expect(page.getByTestId("focus")).toHaveAttribute("data-status", "running");
    await page.getByRole("button", { name: "Pause" }).click();
    await expect(page.getByTestId("focus")).toHaveAttribute("data-status", "paused");
    expect((await sql(`select status from sp_focus_state`))[0]?.status).toBe("idle");

    // Reconnect: the outbox replays in order.
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect
      .poll(
        async () =>
          (await sql(`select count(*)::int as n from sp_tasks where name = 'Written offline'`))[0]
            ?.n,
        { timeout: 15_000 },
      )
      .toBe(1);
    await expect
      .poll(
        async () =>
          (await sql(`select completed from sp_tasks where name = 'Cached task'`))[0]?.completed,
      )
      .toBe(true);
    await expect
      .poll(async () => (await sql(`select status from sp_focus_state`))[0]?.status)
      .toBe("paused");
    await expect(page.getByTestId("focus")).toHaveAttribute("data-status", "paused");
  });

  test("shown the way to a sign-in, the installed app goes there the next time it opens", async ({
    page,
    context,
  }, info) => {
    test.skip(/webkit/.test(info.project.name), "WebKit hides these requests from a test");
    await page.goto("/tasks");
    await waitForWarmShell(page);
    const told = () =>
      page.evaluate(async () =>
        Boolean(await (await caches.open("stellar-pages-v1")).match("/__elsewhere")),
      );
    expect(await told()).toBe(false);

    // The session ran out where only the way to a page can say so.
    await context.clearCookies();
    await context.route("**/api/**", (route) => route.abort());
    await page.goto("/tasks");
    await expect(page.getByTestId("today-tab")).toBeVisible();
    await expect.poll(told).toBe(true);
    await page.goto("/tasks");
    await expect(page).toHaveURL(/\/lock/);

    // Signed in again, it opens from the device as before.
    await context.unroute("**/api/**");
    await signIn(context);
    await page.goto("/tasks");
    await expect(page.getByTestId("today-tab")).toBeVisible();
    await expect.poll(told).toBe(false);
  });

  test("a new version waits, says so in every window, and comes when it is asked for", async ({
    page,
    context,
  }) => {
    test.slow();
    // The same worker under another name, put where the server serves it from, as a deployment would.
    const served = fromRoot("apps/web/.next/standalone/apps/web/public/sw.js");
    const original = readFileSync(served, "utf8");
    const offer = (at: Page) => at.locator('.sp-message[data-about="version"]');
    const waiting = (at: Page) =>
      at.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting));
    const mark = (at: Page) => at.evaluate(() => void Object.assign(window, { old: true }));
    const isOld = (at: Page) => at.evaluate(() => "old" in window).catch(() => true);
    try {
      await page.goto("/tasks");
      await waitForServiceWorker(page);
      await page.reload();
      await expect(page.getByTestId("today-tab")).toBeVisible();
      const beside = await context.newPage();
      await beside.goto("/tasks");
      await expect(beside.getByTestId("today-tab")).toBeVisible();
      for (const each of [page, beside]) await mark(each);

      writeFileSync(served, `${original}\n// another version`);
      // It looks when it comes back to the screen (and when the live updates do, and every 30 s).
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await expect(offer(page)).toContainText("A new version is ready.", { timeout: 30_000 });
      // Nothing happens before that, and what is written is not lost.
      await page.getByLabel("Task name").first().fill("Still the same page");
      await page.waitForTimeout(1500);
      expect(await waiting(page)).toBe(true);
      expect(await isOld(page)).toBe(true);
      await expect(offer(page)).toBeVisible();

      await offer(page).getByRole("button", { name: "Reload" }).click();
      await expect.poll(() => isOld(page), { timeout: 20_000 }).toBe(false);
      await expect(page.getByTestId("today-tab")).toBeVisible();
      await expect.poll(() => waiting(page)).toBe(false);
      // The other window goes on, and says the same.
      await expect(offer(beside)).toContainText("A new version is ready.", { timeout: 15_000 });
      expect(await isOld(beside)).toBe(true);
      await beside.close();
    } finally {
      writeFileSync(served, original);
    }
  });

  test("a first install never announces a new version", async ({ page }) => {
    await page.goto("/");
    await waitForServiceWorker(page);
    // A first install, in the order a browser can deliver it: the worker is found while
    // nothing controls the page, and it has taken control by the time "installed" is heard.
    await page.evaluate(async () => {
      const reg = (await navigator.serviceWorker.getRegistration()) as ServiceWorkerRegistration;
      let controlled = false;
      let installed: () => void = () => undefined;
      const real = navigator.serviceWorker.controller;
      Object.defineProperty(navigator.serviceWorker, "controller", {
        configurable: true,
        get: () => (controlled ? real : null),
      });
      Object.defineProperty(reg, "installing", {
        configurable: true,
        get: () => ({
          state: "installed",
          addEventListener: (_: string, cb: () => void) => (installed = cb),
        }),
      });
      reg.dispatchEvent(new Event("updatefound"));
      Object.defineProperty(reg, "waiting", {
        configurable: true,
        get: () => ({ postMessage: () => undefined }),
      });
      controlled = true;
      installed();
    });
    await page.waitForTimeout(500);
    await expect(page.getByText("A new version is ready.")).toHaveCount(0);
  });
});

interface Device {
  name: string;
  width: number;
  height: number;
  insets: Insets;
  top: number;
  bottom: number;
  side: number;
}

// The device matrix: every screen size the app is designed for. Insets are simulated with the test-only class.
const MATRIX: Device[] = [
  { name: "iphone-se", width: 375, height: 667, insets: "none", top: 0, bottom: 0, side: 0 },
  {
    name: "iphone-14-notch",
    width: 390,
    height: 844,
    insets: "notch",
    top: 47,
    bottom: 34,
    side: 0,
  },
  {
    name: "iphone-15-pro-island",
    width: 393,
    height: 852,
    insets: "island",
    top: 59,
    bottom: 34,
    side: 0,
  },
  {
    name: "iphone-pro-max",
    width: 430,
    height: 932,
    insets: "island",
    top: 59,
    bottom: 34,
    side: 0,
  },
  {
    name: "phone-landscape",
    width: 852,
    height: 393,
    insets: "landscape",
    top: 0,
    bottom: 21,
    side: 59,
  },
  { name: "ipad", width: 820, height: 1180, insets: "none", top: 0, bottom: 0, side: 0 },
  { name: "desktop-1280", width: 1280, height: 800, insets: "none", top: 0, bottom: 0, side: 0 },
  { name: "desktop-1920", width: 1920, height: 1080, insets: "none", top: 0, bottom: 0, side: 0 },
];
const PAGES = [
  ["/", "home"],
  ["/tasks", "tasks"],
  ["/goals", "goals"],
  ["/routines", "routines"],
  ["/focus", "focus"],
  ["/settings", "settings"],
] as const;

test("nothing on the way may keep a worker, which always has the same name", async ({
  request,
}) => {
  for (const file of [
    "/sw.js",
    "/universe-worker.js",
    "/lock-worker.js",
    "/opening-worker.js",
    "/demo/sw.js",
    "/demo/universe-worker.js",
  ]) {
    const res = await request.get(file);
    expect(res.status(), file).toBe(200);
    expect(res.headers()["cache-control"], file).toBe("no-store");
  }
});

test.describe("safe areas across the device matrix", () => {
  test.beforeAll(async ({ request }) => {
    await ensureConfigured(request);
    await wipeData();
    await sql(
      `insert into sp_tasks (user_id, name, due_date) select ${OWNER}, 'Task ' || g, sp__today(${OWNER}) - (g % 3) from generate_series(1, 6) g`,
    );
    await sql(
      `with l as (insert into sp_goal_lists (user_id, name, emoji) values (${OWNER}, 'Health', '💪'), (${OWNER}, 'Career', '💼') returning id) insert into sp_goals (user_id, list_id, name) select ${OWNER}, l.id, 'Goal' from l`,
    );
    await sql(
      `insert into sp_routines (user_id, name, start_date) values (${OWNER}, 'Meditate', sp__today(${OWNER}) - 5)`,
    );
  });

  for (const device of MATRIX) {
    test(`${device.name} ${device.width}×${device.height}`, async ({ browser, baseURL }, info) => {
      test.skip(
        info.project.name !== "desktop",
        "the matrix sets its own viewports; one project is enough",
      );
      const touch = device.width < 1024;
      const context = await browser.newContext({
        baseURL,
        viewport: { width: device.width, height: device.height },
        hasTouch: touch,
        isMobile: touch && device.width < 800,
        reducedMotion: "reduce",
      });
      await signIn(context);
      const page = await context.newPage();
      await applyInsets(page, device.insets);
      const { mkdirSync } = await import("node:fs");
      const { SHOTS_DIR } = await import("./support/helpers");
      mkdirSync(`${SHOTS_DIR}/matrix`, { recursive: true });

      for (const [path, label] of PAGES) {
        await page.goto(path);
        const title = page.getByRole("heading", { level: 1 });
        await expect(title).toBeVisible();
        await page.waitForTimeout(250);

        const m = await page.evaluate(() => {
          const cs = getComputedStyle(document.documentElement);
          const inset = (n: string) => parseFloat(cs.getPropertyValue(n)) || 0;
          const h1 = document.querySelector("h1")!.getBoundingClientRect();
          const nav = [...document.querySelectorAll('nav[aria-label="Main"]')]
            .map((n) => n.getBoundingClientRect())
            .find((r) => r.width > 0 && r.height > 0);
          const main = document.querySelector("main")!;
          // Controls inside a deliberate horizontal scroller (chip rows) may extend past the edge.
          const inScroller = (el: Element) => {
            for (let p = el.parentElement; p && p !== main; p = p.parentElement) {
              if (/(auto|scroll)/.test(getComputedStyle(p).overflowX)) return true;
            }
            return false;
          };
          const clipped = [...main.querySelectorAll("button, a, input, h1, h2")].filter((el) => {
            const r = el.getBoundingClientRect();
            return (
              r.width > 0 && (r.left < -0.5 || r.right > window.innerWidth + 0.5) && !inScroller(el)
            );
          }).length;
          return {
            top: inset("--sat"),
            bottom: inset("--sab"),
            left: inset("--sal"),
            right: inset("--sar"),
            h1Top: h1.top,
            h1Left: h1.left,
            nav: nav
              ? {
                  top: nav.top,
                  bottom: nav.bottom,
                  left: nav.left,
                  right: nav.right,
                  width: nav.width,
                }
              : null,
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
            mainPaddingBottom: parseFloat(getComputedStyle(main).paddingBottom),
            clipped,
            sky: (document.querySelector(".sp-sky") as HTMLElement)
              .getBoundingClientRect()
              .toJSON(),
          };
        });
        const where = `${device.name} ${path}`;
        expect(m.top, where).toBe(device.top);
        expect(m.bottom, where).toBe(device.bottom);
        expect(m.left, where).toBe(device.side);
        // No horizontal scrolling and nothing cut off at the sides.
        expect(m.overflowX, `${where} overflows horizontally`).toBeLessThanOrEqual(0);
        expect(m.clipped, `${where} has clipped controls`).toBe(0);
        // Headers start below the notch / Dynamic Island, with breathing room.
        expect(m.h1Top, where).toBeGreaterThanOrEqual(Math.max(16, device.top) + 8);
        // The background runs full-bleed under every inset.
        expect(m.sky, where).toMatchObject({
          x: 0,
          y: 0,
          width: device.width,
          height: device.height,
        });

        expect(m.nav, where).not.toBeNull();
        // (Held sideways a phone has the rail of a computer.)
        if (device.width < 900 && !(device.width >= 768 && device.height <= 480)) {
          // Floating tab bar: above the home indicator, inside the side insets, and content can scroll clear of it.
          expect(Math.round(device.height - m.nav!.bottom), where).toBe(
            Math.max(14, device.bottom),
          );
          expect(m.nav!.left, where).toBeGreaterThanOrEqual(Math.max(16, device.side) - 0.5);
          expect(m.nav!.right, where).toBeLessThanOrEqual(
            device.width - Math.max(16, device.side) + 0.5,
          );
          expect(m.mainPaddingBottom, where).toBeGreaterThanOrEqual(
            64 + Math.max(12, device.bottom),
          );
        } else {
          // Rail (from 900) or sidebar (from 1024): content starts to its right.
          expect(Math.round(m.nav!.width), where).toBe(
            (device.width >= 1024 ? 220 : 72) + device.side,
          );
          expect(m.h1Left, where).toBeGreaterThanOrEqual(m.nav!.right + 16);
        }
        await page.screenshot({ path: `${SHOTS_DIR}/matrix/${device.name}-${label}.png` });
      }
      await context.close();
    });
  }
});
