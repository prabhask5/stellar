import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { type BrowserContext, chromium, type Page } from "@playwright/test";
import {
  clearLockout,
  ensureConfigured,
  expect,
  PASSCODE,
  SHOTS_DIR,
  sql,
  test,
  uniqueIp,
  wipeData,
} from "./support/helpers";
import { fromRoot } from "../support/paths";

const OWNER = "(select id from auth.users where email = 'owner@stellar.local')";
const EXTENSION = fromRoot("apps/extension/.output/chrome-mv3");
// *.localhost resolves to this machine, which gives us a "site" to block that is really reachable.
const SITE = "blocked.localhost";
const PORT = process.env.E2E_PORT ?? "3100";

async function launch(
  baseURL: string,
): Promise<{ context: BrowserContext; id: string; dir: string }> {
  const dir = mkdtempSync(path.join(tmpdir(), "stellar-ext-"));
  const context = await chromium.launchPersistentContext(dir, {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
    viewport: { width: 1280, height: 800 },
    extraHTTPHeaders: { "x-forwarded-for": uniqueIp() },
    baseURL,
  });
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker", { timeout: 20_000 }));
  return { context, id: new URL(worker.url()).host, dir };
}

async function connect(popup: Page, appUrl: string): Promise<void> {
  await popup.getByLabel("Address").fill(`  ${appUrl.replace("http://", "")}/focus  `);
  await popup.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(popup.getByRole("status").filter({ hasText: "Found your planner" })).toBeVisible();
  // The last digit sends it.
  for (const digit of PASSCODE)
    await popup.getByRole("button", { name: digit, exact: true }).click();
  await expect(popup.getByTestId("timer-clock")).toHaveText("25:00", { timeout: 20_000 });
}

// The pages evaluated below are extension pages, where the `chrome` API exists.
interface ExtensionApi {
  runtime: { sendMessage: (message: object) => Promise<unknown> };
  declarativeNetRequest: { getDynamicRules: () => Promise<unknown[]> };
  action: {
    getBadgeText: (details: object) => Promise<string>;
    getTitle: (details: object) => Promise<string>;
  };
  storage: {
    local: {
      get: (keys: string | null) => Promise<Record<string, unknown>>;
      set: (values: Record<string, unknown>) => Promise<void>;
    };
  };
}
declare const chrome: ExtensionApi;

const state = async () =>
  (
    await sql<{ status: string; phase: string }>(
      `select status, phase from sp_focus_state where user_id = ${OWNER}`,
    )
  )[0]!;
const rules = (popup: Page) =>
  popup.evaluate(() => chrome.declarativeNetRequest.getDynamicRules().then((r) => r.length));
/** What the toolbar icon says (its picture is checked in tests/unit/extension). */
const toolbar = (popup: Page) => popup.evaluate(() => chrome.action.getTitle({}));

test.describe("browser extension", () => {
  test.beforeEach(({ browserName }, info) => {
    test.skip(
      browserName !== "chromium" || info.project.name !== "desktop",
      "the extension is exercised once, in desktop Chromium",
    );
  });
  // Locally the suite can run without the extension built; CI always builds it, so a
  // missing build fails there instead of skipping.
  test.skip(
    !process.env.CI && !existsSync(path.join(EXTENSION, "manifest.json")),
    "build the extension first: pnpm build",
  );

  test.beforeAll(async ({ request }) => {
    await ensureConfigured(request);
  });
  test.beforeEach(async () => {
    await wipeData();
    clearLockout();
    await sql(`delete from sp_devices where kind = 'extension'`);
    await sql(`
      insert into sp_blocked_sites (user_id, list, pattern)
      select ${OWNER}, 'focus', s from unnest(array['${SITE}', 'youtube.com', 'example.org']) s`);
  });

  test("connects with URL and passcode, mirrors the timer, and hard-blocks sites during focus", async ({
    baseURL,
  }) => {
    const { context, id, dir } = await launch(baseURL!);
    try {
      const popup = await context.newPage();
      await popup.setViewportSize({ width: 360, height: 600 });
      await popup.goto(`chrome-extension://${id}/popup.html`);
      await expect(popup.getByRole("heading", { name: "Find your planner" })).toBeVisible();

      // A wrong passcode is refused with the server's generic message.
      await popup.getByLabel("Address").fill(baseURL!);
      await popup.getByRole("button", { name: "Connect", exact: true }).click();
      for (const digit of "000000")
        await popup.getByRole("button", { name: digit, exact: true }).click();
      await expect(popup.getByRole("alert").filter({ hasText: "Not that one." })).toBeVisible();
      await popup.getByRole("button", { name: "Use a different address" }).click();

      await connect(popup, baseURL!);
      await expect(popup.getByRole("status").filter({ hasText: "Synced" })).toBeVisible();
      await expect(popup.getByText("3 sites, blocked while you focus")).toBeVisible();
      expect(
        (await sql(`select kind from sp_devices where kind = 'extension' and revoked_at is null`))
          .length,
      ).toBe(1);
      expect(await rules(popup)).toBe(0);
      expect(await toolbar(popup)).toBe("Stellar Focus: ready");

      // A tab already open on a site that is about to be blocked.
      const open = await context.newPage();
      await open.goto(`http://${SITE}:${PORT}/api/health`);
      await expect(open.locator("body")).toContainText('"status":"ok"');

      // Start from the popup: every device follows, and blocking begins.
      await popup.getByRole("button", { name: "Start focus" }).click();
      await expect(popup.getByTestId("timer-clock")).toHaveText(/^24:5\d$/);
      await expect(popup.getByText("3 sites, blocked now")).toBeVisible();
      await expect.poll(async () => (await state()).status).toBe("running");
      await expect.poll(() => rules(popup)).toBe(3);
      expect(await toolbar(popup)).toBe("Stellar Focus: focusing, 25 minutes left");
      // No number is put over the icon.
      expect(await popup.evaluate(() => chrome.action.getBadgeText({}))).toBe("");
      await popup.screenshot({ path: `${SHOTS_DIR}/desktop/extension-popup.png` });

      // The already-open tab was redirected to the block page, which counts down live.
      await expect(open).toHaveURL(
        new RegExp(
          `^chrome-extension://${id}/blocked\\.html\\?site=${SITE.replace(".", "\\.")}#http://${SITE.replace(".", "\\.")}:${PORT}/api/health$`,
        ),
      );
      await expect(open.getByRole("heading", { name: "This orbit is closed." })).toBeVisible();
      await expect(open.getByText(`${SITE} is blocked until your focus phase ends.`)).toBeVisible();
      await expect(open.getByText("Focus · Round 1 of 4")).toBeVisible();
      const first = await open.getByTestId("timer-clock").innerText();
      await expect(open.getByTestId("timer-clock")).not.toHaveText(first, { timeout: 3000 });
      await expect(open.getByText("Synced with your planner")).toBeVisible();
      await open.screenshot({ path: `${SHOTS_DIR}/desktop/extension-blocked.png` });
      // No bypass is offered.
      await expect(open.getByRole("link")).toHaveCount(0);
      await expect(open.getByRole("button")).toHaveCount(0);

      // New navigations are redirected before they reach the network, subdomains included.
      const fresh = await context.newPage();
      await fresh.goto("https://www.youtube.com/watch?v=abc&t=10").catch(() => undefined);
      await expect(fresh).toHaveURL(
        /blocked\.html\?site=youtube\.com#https:\/\/www\.youtube\.com\/watch\?v=abc&t=10$/,
      );
      await expect(
        fresh.getByText("youtube.com is blocked until your focus phase ends."),
      ).toBeVisible();
      // A site that is not listed loads normally.
      await fresh.goto(`${baseURL}/api/health`);
      await expect(fresh.locator("body")).toContainText('"status":"ok"');

      // Pausing (here from "another device": the database) keeps the block on.
      await sql(
        `select sp__timer_apply(${OWNER}, 'pause', (select version from sp_focus_state where user_id = ${OWNER}), now())`,
      );
      await expect(open.getByText("paused", { exact: true })).toBeVisible({ timeout: 8000 });
      await expect(popup.getByRole("button", { name: "Resume" })).toBeVisible();
      expect(await rules(popup)).toBe(3);
      await fresh.goto(`http://${SITE}:${PORT}/api/health`).catch(() => undefined);
      await expect(fresh).toHaveURL(/blocked\.html/);

      // Removing a list's site on another device updates the rules live.
      await sql(`delete from sp_blocked_sites where pattern = 'example.org'`);
      await expect.poll(() => rules(popup), { timeout: 8000 }).toBe(2);

      // Switching a list off (it is kept, with its sites) stops its sites being blocked at
      // once; switching it on again blocks them again.
      const switched = (on: boolean) =>
        sql(`update sp_focus_settings set focus_list_on = ${on} where user_id = ${OWNER}`);
      await switched(false);
      await expect.poll(() => rules(popup), { timeout: 8000 }).toBe(0);
      await fresh.goto(`http://${SITE}:${PORT}/api/health`).catch(() => undefined);
      await expect(fresh.locator("body")).toContainText('"status":"ok"');
      expect((await sql(`select count(*)::int as n from sp_blocked_sites`))[0]?.n).toBe(2);
      await expect(popup.getByText("2 sites, switched off")).toBeVisible();
      await switched(true);
      await expect.poll(() => rules(popup), { timeout: 8000 }).toBe(2);
      await fresh.goto(`http://${SITE}:${PORT}/api/health`).catch(() => undefined);
      await expect(fresh).toHaveURL(/blocked\.html/);

      // Leaving the focus phase lifts the block everywhere and offers the original address.
      await popup.getByRole("button", { name: "Skip phase" }).click();
      await expect.poll(async () => (await state()).phase).toBe("short_break");
      await expect.poll(() => rules(popup)).toBe(0);
      await open.bringToFront();
      await expect(open.getByRole("heading", { name: "Open again." })).toBeVisible();
      await expect(open.getByText("Focus done")).toBeVisible();
      await expect(open.getByRole("link", { name: SITE })).toHaveAttribute(
        "href",
        `http://${SITE}:${PORT}/api/health`,
      );
      // Nothing has to be pressed: the page that was wanted opens by itself.
      await expect(open.locator("body")).toContainText('"status":"ok"', { timeout: 15_000 });
      await popup.bringToFront();
      expect(await toolbar(popup)).toBe("Stellar Focus: ready");

      // A break is shown in lilac, and never blocks.
      await popup.getByRole("button", { name: "Start short break" }).click();
      await expect.poll(() => toolbar(popup)).toBe("Stellar Focus: on a break, 5 minutes left");
      await expect(popup.getByText("Everything is open")).toBeVisible();
      await expect(popup.getByText("2 sites, open for now")).toBeVisible();
      expect(await rules(popup)).toBe(0);

      // Disconnect clears the session and any rules.
      await popup.getByRole("button", { name: "End session" }).click();
      await popup.getByRole("button", { name: "Settings" }).click();
      await expect(popup.getByText(baseURL!)).toBeVisible();
      await popup.getByRole("button", { name: "Disconnect" }).click();
      await expect(popup.getByRole("heading", { name: "Find your planner" })).toBeVisible();
      expect(
        await popup.evaluate(() =>
          chrome.storage.local.get(null).then((all) => Object.keys(all).length),
        ),
      ).toBe(0);
    } finally {
      await context.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the nuclear list is blocked with no timer, through breaks and signed out, until it is taken off", async ({
    baseURL,
  }) => {
    const { context, id, dir } = await launch(baseURL!);
    try {
      const popup = await context.newPage();
      await popup.setViewportSize({ width: 360, height: 600 });
      await popup.goto(`chrome-extension://${id}/popup.html`);
      await connect(popup, baseURL!);
      await expect(popup.getByRole("region", { name: "Nuclear block list" })).toContainText(
        "No sites yet",
      );
      expect(await rules(popup)).toBe(0);

      // A tab that is open already goes as soon as its site is put on the list, on any device.
      const tab = await context.newPage();
      await tab.goto(`http://${SITE}:${PORT}/api/health`);
      await expect(tab.locator("body")).toContainText('"status":"ok"');
      await sql(
        `insert into sp_blocked_sites (user_id, list, pattern) values (${OWNER}, 'nuclear', '${SITE}')`,
      );
      await expect(tab).toHaveURL(/blocked\.html/, { timeout: 8000 });
      await expect(tab.getByRole("heading", { name: "This orbit stays closed." })).toBeVisible();
      await expect(tab.getByText(`${SITE} is on your Nuclear block list.`)).toBeVisible();
      await expect(tab.getByTestId("timer-clock")).toHaveCount(0);
      await expect(tab.getByRole("link")).toHaveCount(0);
      await expect(tab.getByRole("button")).toHaveCount(0);
      expect(await rules(popup)).toBe(1);
      await expect(popup.getByText("1 site, blocked all the time")).toBeVisible();
      await tab.screenshot({ path: `${SHOTS_DIR}/desktop/extension-nuclear.png` });

      // It is on the focus list as well: a phase that ends does not open it.
      await popup.getByRole("button", { name: "Start focus" }).click();
      await expect.poll(() => rules(popup)).toBe(3);
      await expect(tab.getByRole("heading", { name: "This orbit stays closed." })).toBeVisible();
      await popup.getByRole("button", { name: "Skip phase" }).click();
      await expect.poll(() => rules(popup)).toBe(1);
      await popup.getByRole("button", { name: "Start short break" }).click();
      await expect(popup.getByText("Focus sites are open")).toBeVisible();
      expect(await rules(popup)).toBe(1);
      await expect(tab.getByRole("heading", { name: "This orbit stays closed." })).toBeVisible();

      // It says which site of the nuclear list it is, also where the focus list sent it here by a wider one.
      const other = await context.newPage();
      await other.goto(
        `chrome-extension://${id}/blocked.html?site=localhost#http://${SITE}:${PORT}/`,
      );
      await expect(other.getByText(`${SITE} is on your Nuclear block list.`)).toBeVisible();
      await other.close();

      // Switched off it opens by itself; switched on again it is closed again.
      const switched = (on: boolean) =>
        sql(`update sp_focus_settings set nuclear_list_on = ${on} where user_id = ${OWNER}`);
      await tab.bringToFront();
      await switched(false);
      await expect(tab.getByRole("heading", { name: "Open again." })).toBeVisible({
        timeout: 8000,
      });
      await expect(tab.locator("body")).toContainText('"status":"ok"', { timeout: 15_000 });
      await switched(true);
      await expect(tab).toHaveURL(/blocked\.html/, { timeout: 8000 });

      // The planner is where a site is taken off again: its own address is never closed.
      const host = new URL(baseURL!).hostname;
      await popup.evaluate(async (name) => {
        const all = await chrome.storage.local.get(null);
        const connection = all["sp.connection"] as { appUrl: string };
        await chrome.storage.local.set({
          "sp.connection": {
            ...connection,
            appUrl: connection.appUrl.replace(name, "planner.localhost"),
          },
        });
      }, host);
      await sql(
        `insert into sp_blocked_sites (user_id, list, pattern) values (${OWNER}, 'nuclear', 'planner.localhost')`,
      );
      await expect.poll(() => rules(popup), { timeout: 8000 }).toBe(3);
      const planner = await context.newPage();
      await planner.goto(`http://planner.localhost:${PORT}/api/health`);
      await expect(planner.locator("body")).toContainText('"status":"ok"');
      await sql(`delete from sp_blocked_sites where pattern = 'planner.localhost'`);
      await expect.poll(() => rules(popup), { timeout: 8000 }).toBe(1);

      // Signed out from another device, the timer is gone and the nuclear list is not.
      await sql(
        `delete from auth.sessions where id = (select auth_session_id from sp_devices where kind = 'extension' and revoked_at is null)`,
      );
      await popup.evaluate(async () => {
        const all = (await chrome.storage.local.get(null)) as Record<string, string>;
        const session = JSON.parse(all["sp.auth"]!) as { expires_at: number };
        session.expires_at = 1;
        await chrome.storage.local.set({ "sp.auth": JSON.stringify(session) });
      });
      // The browser stops a background when it likes; the next one has only what is stored.
      const cdp = await context.newCDPSession(popup);
      await cdp.send("ServiceWorker.enable");
      await cdp.send("ServiceWorker.stopAllWorkers");
      await popup.close();
      const later = await context.newPage();
      await expect(async () => {
        await later.goto(`chrome-extension://${id}/popup.html`);
        await expect(later.getByRole("heading", { name: "Enter your passcode" })).toBeVisible({
          timeout: 4000,
        });
      }).toPass({ timeout: 30_000 });
      expect(await rules(later)).toBe(1);

      // Disconnecting this browser opens everything.
      const kept = await later.evaluate(() => chrome.storage.local.get("sp.snapshot"));
      await later.getByRole("button", { name: "Disconnect this browser" }).click();
      await expect.poll(() => rules(later)).toBe(0);
      // Also where a sync that was under way writes down afterwards what it had been told.
      await later.evaluate(async (snapshot) => {
        await chrome.storage.local.set(snapshot);
        await chrome.runtime.sendMessage({ type: "resync" });
      }, kept);
      expect(await rules(later)).toBe(0);
      expect(await later.evaluate(() => chrome.storage.local.get("sp.snapshot"))).toEqual({});
    } finally {
      await context.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("keeps blocking offline until the cached phase end, then lifts by itself", async ({
    baseURL,
  }) => {
    const { context, id, dir } = await launch(baseURL!);
    try {
      const popup = await context.newPage();
      await popup.goto(`chrome-extension://${id}/popup.html`);
      await connect(popup, baseURL!);
      // A focus phase with five seconds left.
      await sql(
        `select sp__timer_apply(${OWNER}, 'start', (select version from sp_focus_state where user_id = ${OWNER}), now() - interval '24 minutes 55 seconds')`,
      );
      await expect.poll(() => rules(popup), { timeout: 8000 }).toBe(3);

      await context.setOffline(true);
      const tab = await context.newPage();
      await tab.goto("https://www.youtube.com/").catch(() => undefined);
      await expect(tab).toHaveURL(/blocked\.html\?site=youtube\.com/);
      // With no network at all, the alarm set for phase_ends_at removes the rules.
      await expect.poll(() => rules(popup), { timeout: 15_000 }).toBe(0);
      await expect(tab.getByRole("heading", { name: "Open again." })).toBeVisible();
      await context.setOffline(false);
    } finally {
      await context.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
