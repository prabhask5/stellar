// The lock of the app: on the device, by the device, with or without a network.
import type { BrowserContext, Page } from "@playwright/test";
import {
  clearLockout,
  ensureConfigured,
  expect,
  hydrated,
  isTouch,
  PASSCODE,
  sql,
  test,
  waitForSavedCache,
  wipeData,
} from "./support/helpers";

const OWNER = "(select id from auth.users where email = 'owner@stellar.local')";
const SECRET = "Behind the lock 4c1d";

test.describe("the lock", () => {
  test.beforeAll(({ request }) => ensureConfigured(request));
  test.beforeEach(async () => {
    clearLockout();
    await wipeData();
    await sql(
      `insert into sp_tasks (user_id, name, due_date) values (${OWNER}, '${SECRET}', sp__today(${OWNER}))`,
    );
  });

  const lock = (page: Page) => page.getByTestId("app-lock");
  const dots = (page: Page) => lock(page).getByRole("status");
  const said = (page: Page) => lock(page).getByRole("alert");
  const task = (page: Page) => page.getByText(SECRET).first();
  const kept = (page: Page) =>
    page.evaluate(() => JSON.parse(localStorage.getItem("sp-lock") ?? "null"));

  /** Signs in on the page of the passcode, as the owner does: the device then has its own check. */
  async function signInHere(page: Page): Promise<void> {
    await page.goto("/lock?next=%2Ftasks");
    await expect(page.getByTestId("lock")).toHaveAttribute("data-ready", "");
    await page.keyboard.type(PASSCODE);
    await expect(task(page)).toBeVisible();
    await hydrated(page);
  }
  /** How soon it asks. It is a setting of the planner's, and the device hears of it. */
  async function asksAfter(page: Page, minutes: number | null): Promise<void> {
    await sql(`update sp_settings set lock_after_minutes = $1 where user_id = ${OWNER}`, [minutes]);
    await expect.poll(async () => (await kept(page)).after, { timeout: 40_000 }).toBe(minutes);
  }
  /** As if the app was last on the screen so many minutes ago. */
  const lastSeen = (page: Page, minutes: number) =>
    page.evaluate(
      (ago) => localStorage.setItem("sp-lock-seen", String(Date.now() - ago * 60_000)),
      minutes,
    );
  /** The same for a page that opens: the ones that are open go on saying that they are seen. */
  const seenOnNextLoad = (page: Page, minutes: number) =>
    page.addInitScript((ago) => {
      if (sessionStorage.getItem("opened-late")) return;
      sessionStorage.setItem("opened-late", "1");
      localStorage.setItem("sp-lock-seen", String(Date.now() - ago * 60_000));
    }, minutes);
  async function openAfter(
    context: BrowserContext,
    minutes: number,
    path = "/tasks",
  ): Promise<Page> {
    const page = await context.newPage();
    await seenOnNextLoad(page, minutes);
    await page.goto(path);
    return page;
  }
  /** The app goes out of sight, or comes back. */
  const visibility = (page: Page, state: "hidden" | "visible") =>
    page.evaluate((to) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => to });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);

  test("it is off until it is switched on, and then asks after the time that was chosen", async ({
    page,
    context,
  }) => {
    test.slow();
    await signInHere(page);
    const never = await openAfter(context, 60 * 24 * 30);
    await expect(task(never)).toBeVisible();
    await never.close();

    await page.goto("/settings#passcode");
    await page.getByLabel("Ask for it when you come back after").selectOption("5");
    await expect.poll(async () => (await kept(page)).after).toBe(5);
    // Out of sight everywhere: a window that is in front says every 15 seconds that it is seen.
    await visibility(page, "hidden");
    const soon = await openAfter(context, 4);
    await expect(task(soon)).toBeVisible();
    await soon.close();

    const later = await openAfter(context, 6);
    await expect(dots(later)).toHaveAccessibleName("0 of 6 digits");
    // What is behind it can be neither seen nor reached.
    await expect(task(later)).toBeHidden();
    if (!isTouch(test.info().project.name)) {
      await later.keyboard.press("Tab");
      expect(
        await later.evaluate(() => document.activeElement?.closest("[data-testid=app-lock]")),
      ).not.toBeNull();
    }
    await later.keyboard.type(PASSCODE);
    await expect(task(later)).toBeVisible();
    await expect(lock(later)).toHaveCount(0);
    await later.close();

    // At once means at once.
    await page.reload();
    await asksAfter(page, 0);
    const atOnce = await context.newPage();
    await atOnce.goto("/tasks");
    await expect(dots(atOnce)).toBeVisible();
    await atOnce.close();
  });

  test("it opens with no signal, and asks nobody", async ({ page, context }) => {
    await signInHere(page);
    await asksAfter(page, 1);
    await expect
      .poll(
        () =>
          page.evaluate(
            async () => (await navigator.serviceWorker.getRegistration())?.active?.state,
          ),
        { timeout: 20_000 },
      )
      .toBe("activated");
    await waitForSavedCache(page, ["sp_tasks", "settings"]);
    await seenOnNextLoad(page, 30);
    await context.setOffline(true);
    await page.reload();
    await expect(dots(page)).toBeVisible();
    await page.keyboard.type("000000");
    await expect(said(page)).toHaveText("Not that one.");
    await page.keyboard.type(PASSCODE);
    await expect(task(page)).toBeVisible();
    await context.setOffline(false);
  });

  test("back within the time the app is open; after it, it is locked, and words begun are there again", async ({
    page,
  }) => {
    await signInHere(page);
    await asksAfter(page, 5);
    const field = page.getByLabel("Task name").first();
    await field.fill("Begun, and private");
    await visibility(page, "hidden");
    await visibility(page, "visible");
    await expect(lock(page)).toHaveCount(0);

    await visibility(page, "hidden");
    await lastSeen(page, 6);
    await visibility(page, "visible");
    await expect(dots(page)).toBeVisible();
    await expect(field).toBeHidden();
    await page.keyboard.type(PASSCODE);
    await expect(lock(page)).toHaveCount(0);
    await expect(field).toHaveValue("Begun, and private");
  });

  test("five wrong passcodes make the device wait, and it goes on waiting when it is opened again", async ({
    page,
    context,
  }) => {
    test.slow();
    await signInHere(page);
    await asksAfter(page, 0);
    const locked = await context.newPage();
    await locked.goto("/tasks");
    await expect(dots(locked)).toBeVisible();
    for (let i = 0; i < 4; i++) {
      await locked.keyboard.type("000000");
      await expect.poll(async () => (await kept(locked)).fails).toBe(i + 1);
      await expect(said(locked)).toHaveText("Not that one.");
      await expect(dots(locked)).toHaveAccessibleName("0 of 6 digits");
    }
    await locked.keyboard.type("000000");
    await expect(said(locked)).toHaveText(/^Too many tries\. Again in (30|29) seconds\.$/);
    // The right one is not taken meanwhile.
    await locked.keyboard.type(PASSCODE);
    await expect(dots(locked)).toHaveAccessibleName("0 of 6 digits");
    await locked.close();

    const again = await context.newPage();
    await again.goto("/tasks");
    await expect(said(again)).toHaveText(/^Too many tries\. Again in \d+ seconds\.$/);
    // When the wait is over the passcode opens it, and the count begins anew.
    await again.evaluate(() => {
      const state = JSON.parse(localStorage.getItem("sp-lock")!);
      localStorage.setItem("sp-lock", JSON.stringify({ ...state, until: 0 }));
    });
    await again.reload();
    await expect(dots(again)).toBeVisible();
    await again.keyboard.type(PASSCODE);
    await expect(task(again)).toBeVisible();
    expect(await kept(again)).toMatchObject({ fails: 0, until: 0 });
  });

  test.describe("with a server that is slow to answer", () => {
    // (What goes through a service worker is not the page's to hold back.)
    test.use({ serviceWorkers: "block" });
    test("what an earlier page has kept of the settings does not switch it off", async ({
      page,
      context,
    }) => {
      await signInHere(page);
      await waitForSavedCache(page, ["settings"]);
      // The device knows better than its cache, in which the lock is off.
      await page.evaluate(() => {
        const lock = JSON.parse(localStorage.getItem("sp-lock")!) as object;
        localStorage.setItem("sp-lock", JSON.stringify({ ...lock, after: 0 }));
      });
      await page.close();
      const next = await context.newPage();
      await next.route(/sp_bootstrap/, () => {});
      await next.goto("/tasks");
      await expect(dots(next)).toBeVisible();
      await next.waitForTimeout(1500);
      expect((await kept(next)).after).toBe(0);
    });
  });

  test("a passcode that was changed elsewhere is learned at the next lock", async ({
    page,
    context,
    playwright,
    baseURL,
  }) => {
    test.slow();
    await signInHere(page);
    const other = "2718281";
    const elsewhere = await playwright.request.newContext({ baseURL });
    await elsewhere.post("/api/v1/auth/passcode", {
      data: { passcode: PASSCODE, device: { name: "Elsewhere", kind: "web" } },
    });
    const change = (current_passcode: string, new_passcode: string) =>
      elsewhere.post("/api/v1/auth/passcode/change", { data: { current_passcode, new_passcode } });
    await asksAfter(page, 0);
    expect((await change(PASSCODE, other)).status()).toBe(200);
    try {
      const locked = await context.newPage();
      await locked.goto("/tasks");
      await expect.poll(async () => (await kept(locked)).stale, { timeout: 20_000 }).toBe(true);
      await locked.close();
      const next = await context.newPage();
      await next.goto("/tasks");
      await expect(dots(next)).toHaveAccessibleName("0 of 7 digits");
      await next.keyboard.type(other);
      await expect(task(next)).toBeVisible();
      expect(await kept(next)).toMatchObject({ stale: false, fails: 0, length: 7 });
    } finally {
      clearLockout();
      expect((await change(other, PASSCODE)).status()).toBe(200);
      await elsewhere.dispose();
    }
  });
});
