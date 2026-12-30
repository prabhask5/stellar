// The moments between things: the first evening on a device, waiting for data, no answer,
// another device, and the page that steps aside. What they look like is compared with the
// approved design in approved.spec.ts; here is when they come, that they go, and that nothing
// of them is ever in the way.
import type { Page } from "@playwright/test";
import {
  arrived,
  ensureConfigured,
  expect,
  goOffline,
  goOnline,
  realtimeDelivering,
  realtimeReady,
  signIn,
  sql,
  test,
  uniqueIp,
  waitForServiceWorker,
  wipeData,
} from "./support/helpers";

const OWNER = "(select id from auth.users where email = 'owner@stellar.local')";
const today = `sp__today(${OWNER})`;
const html = (page: Page) => page.locator("html");
/** What happens in the sky needs one: an explicit tier, or software WebGL gets a still one. */
const skyReady = async (page: Page) => {
  await expect(page.locator('.sp-universe[data-ready="true"]')).toBeAttached({ timeout: 30_000 });
  await expect(html(page)).toHaveAttribute("data-sky", "3d", { timeout: 15_000 });
};

/** Holds the answers of the database back until the returned function is called. */
async function hold(page: Page, method?: "GET"): Promise<() => void> {
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  await page.route("**/rest/v1/**", async (route) => {
    if (!method || route.request().method() === method) await gate;
    await route.continue().catch(() => {});
  });
  return open;
}

/** Nothing of the app is on this device, the first time the page is opened. */
const clearDevice = (page: Page) =>
  page.addInitScript(() => {
    if (sessionStorage.getItem("flown")) return;
    sessionStorage.setItem("flown", "1");
    indexedDB.deleteDatabase("stellar-cache");
  });

test.describe("the light", () => {
  test.beforeAll(async ({ request }) => {
    await ensureConfigured(request);
  });
  test.beforeEach(async ({ context }) => {
    await wipeData();
    await sql(`update sp_settings set quality_tier = 'minimal'`);
    await signIn(context);
  });

  test("on a device with nothing on it you fly home; a tap lands at once", async ({ page }) => {
    // `signIn` leaves something on the device, as if it had been here before. Here there is nothing.
    await clearDevice(page);
    await sql(
      `insert into sp_tasks (user_id, name, due_date) select ${OWNER}, 'Row ' || g, ${today} from generate_series(1, 30) g`,
    );
    // How much of the page is seen when the flight begins.
    await page.addInitScript(() => {
      new MutationObserver((_, watch) => {
        const app = document.querySelector(".sp-app");
        if (!app || !document.querySelector('[data-testid="homecoming"]')) return;
        watch.disconnect();
        document.documentElement.dataset.seen = getComputedStyle(app).opacity;
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto("/");
    const flight = page.getByTestId("homecoming");
    await expect(flight).toContainText("Bringing your universe home");
    await expect(html(page)).toHaveAttribute("data-seen", "0");
    await expect(flight).toContainText(/\d+ of \d+/, { timeout: 15_000 });
    await page.mouse.click(200, 200);
    await expect(flight).toHaveCount(0);
    await expect(html(page)).not.toHaveAttribute("data-away");
    await expect(page.getByTestId("today-card")).toContainText("Row 1");
    // Everything it said it brought is here: the other pages have nothing to load.
    await page
      .getByRole("navigation", { name: "Main" })
      .filter({ visible: true })
      .getByRole("link", { name: "Tasks" })
      .click();
    await expect(page.getByTestId("today-tab")).toContainText("Row 30");
    await page.goto("/");
    await expect(page.getByTestId("today-card")).toContainText("Row 1");
    await expect(flight).toHaveCount(0);
  });

  test("the flight home says how many there are before they come, and never more than that", async ({
    page,
  }) => {
    await clearDevice(page);
    await sql(
      `insert into sp_tasks (user_id, name, due_date) select ${OWNER}, 'Row ' || g, ${today} from generate_series(1, 30) g`,
    );
    const answer = await hold(page, "GET");
    await page.goto("/");
    const words = page.getByTestId("homecoming").locator("b");
    // Every table has said how many it has, and none of them is here.
    await expect(words).toHaveText(/^0 of (3\d|[4-9]\d|\d{3,})$/);
    const all = Number((await words.innerText()).split(" of ")[1]);
    const said = words.evaluate(
      (el) =>
        new Promise<string[]>((done) => {
          const seen: string[] = [];
          const look = () => {
            const now = document.querySelector('[data-testid="homecoming"]') && el.textContent;
            if (!now) return done(seen);
            if (now !== seen.at(-1)) seen.push(now);
            requestAnimationFrame(look);
          };
          look();
        }),
    );
    answer();
    const numbers = (await said).map((text) => text.split(" of ").map(Number));
    expect(numbers.at(-1)).toEqual([all, all]);
    for (const [here, of] of numbers) {
      expect(of).toBe(all);
      expect(here).toBeLessThanOrEqual(all);
    }
  });

  test("while a page waits it is dust in its own shape, and nobody hears invented rows", async ({
    page,
  }) => {
    await sql(`insert into sp_tasks (user_id, name, due_date) values (${OWNER}, 'Real', ${today})`);
    const answer = await hold(page);
    await page.goto("/tasks");
    const main = page.locator("main");
    await expect(main).toHaveAttribute("aria-busy", "true");
    await expect(page.locator(".sp-dust").first()).toBeAttached();
    await expect(page.locator(".sp-comet")).toHaveCount(1);
    await expect(page.getByRole("status").filter({ hasText: "Loading" })).toBeAttached();
    // The sample it is laid out with is seen by nobody.
    await expect(page.getByText("Call the dentist")).toBeHidden();
    await expect(page.getByRole("checkbox")).toHaveCount(0);

    answer();
    await expect(page.getByRole("checkbox", { name: "Complete “Real”" })).toBeVisible();
    await expect(main).not.toHaveAttribute("aria-busy");
    // Nothing of it stays behind.
    await expect(page.locator(".sp-dust, .sp-comet, [data-opening], [data-dusty]")).toHaveCount(0);
    await expect(page.getByText("Call the dentist")).toHaveCount(0);
  });

  test.describe("a server that does not answer", () => {
    // In WebKit, requests made under a service worker pass the routes of a test by.
    test.use({ serviceWorkers: "block" });

    test("without an answer a message says so, and it heals by itself", async ({ page }) => {
      let broken = true;
      await page.route("**/rest/v1/**", (route) =>
        broken ? route.fulfill({ status: 503, json: { message: "down" } }) : route.continue(),
      );
      await page.goto("/tasks");
      const card = page.locator('.sp-message[data-about="signal"]');
      await expect(card).toContainText("Your server isn’t answering.", { timeout: 30_000 });
      await expect(page.locator(".sp-comet")).toHaveCount(0);
      broken = false;
      await card.getByRole("button", { name: "Try now" }).click();
      await expect(card).toContainText("Back online.", { timeout: 15_000 });
      await expect(page.getByText("Nothing left in orbit today.")).toBeVisible();
    });

    test("a page opened with the message already there has shapes, and no comet", async ({
      page,
    }) => {
      await page.route("**/rest/v1/**", (route) =>
        route.fulfill({ status: 503, json: { message: "down" } }),
      );
      await page.goto("/tasks");
      await expect(page.locator('.sp-message[data-about="signal"]')).toBeVisible({
        timeout: 30_000,
      });
      await page.getByRole("link", { name: "Goals" }).filter({ visible: true }).click();
      await expect(page).toHaveURL(/\/goals$/);
      // The two come together, so with the shapes there, a comet would be there as well.
      await expect(page.locator("main .sp-dust").first()).toBeAttached();
      // Its rows are among them, although they were on their way in when the shapes were taken.
      await page.getByRole("link", { name: "Routines" }).filter({ visible: true }).click();
      await expect(page).toHaveURL(/\/routines$/);
      const day = page.getByTestId("day-panel").locator(".sp-dust > i");
      await expect(day).toBeAttached();
      const shapes = await day.evaluate(
        (el) => decodeURIComponent(el.style.getPropertyValue("--m")).split("<rect").length - 1,
      );
      expect(shapes).toBeGreaterThan(5);
      await expect(page.locator(".sp-comet")).toHaveCount(0);
    });
  });

  test("a tab that is opened while the page waits has its shapes as well", async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) >= 1200, "the lists are beside it there");
    await hold(page);
    await page.goto("/tasks");
    await expect(page.locator(".sp-dust").first()).toBeAttached();
    await page.getByRole("radio", { name: "Lists", exact: true }).click();
    const tiles = page.getByTestId("list-card");
    await expect(tiles.first()).toBeVisible();
    await expect(tiles.first().locator(".sp-dust")).toBeAttached();
    expect(await tiles.locator(".sp-dust").count()).toBe(await tiles.count());
  });

  test("a new page takes input at once, and the old one is only a picture", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("today-card")).toBeVisible();
    await arrived(page);
    const seen = await page.evaluate(async () => {
      const link = [...document.querySelectorAll<HTMLElement>('nav a[href="/tasks"]')].find(
        (a) => a.getClientRects().length > 0,
      )!;
      link.click();
      while (!document.querySelector(".sp-app main h1")?.textContent?.includes("Tasks"))
        await new Promise((r) => requestAnimationFrame(r));
      const ghost = document.querySelector<HTMLElement>(".sp-ghost");
      const field = document.querySelector<HTMLInputElement>(".sp-app main form input")!;
      field.focus();
      return {
        ghost: ghost && { hidden: ghost.getAttribute("aria-hidden"), inert: ghost.inert },
        focused: document.activeElement === field,
      };
    });
    expect(seen).toEqual({ ghost: { hidden: "true", inert: true }, focused: true });
    await expect(page.locator(".sp-ghost")).toHaveCount(0);
  });

  test("what another device does falls out of its star, once", async ({
    page,
    browser,
    baseURL,
  }, info) => {
    test.setTimeout(240_000);
    // Auto, as on a real device: where WebGL is drawn in software the sky holds still, and two
    // windows with live ones would leave the browser no time for what is measured here.
    await sql(`update sp_settings set quality_tier = 'auto'`);
    await sql(
      `insert into sp_tasks (user_id, name, due_date) values (${OWNER}, 'Theirs', ${today}), (${OWNER}, 'Mine', ${today})`,
    );
    const second = await browser.newContext({
      ...info.project.use,
      baseURL,
      // Two live skies drawn in software would starve each other; only the first is watched.
      reducedMotion: "reduce",
      extraHTTPHeaders: { "x-forwarded-for": uniqueIp() },
    });
    try {
      await signIn(second);
      const other = await second.newPage();
      const ready = [realtimeReady(page), realtimeReady(other)];
      await Promise.all([page.goto("/tasks"), other.goto("/tasks")]);
      await Promise.all(ready);
      await realtimeDelivering(page, other);
      const events = () =>
        page.evaluate(() =>
          (
            window as unknown as { __stellarUniverse: { events: () => string[] } }
          ).__stellarUniverse.events(),
        );
      const before = (await events()).filter((e) => e === "task_completed").length;
      await other.getByRole("checkbox", { name: "Complete “Theirs”" }).click();
      await expect(page.getByRole("list", { name: "Completed today" })).toContainText("Theirs", {
        timeout: 8000,
      });
      await expect
        .poll(async () => (await events()).filter((e) => e === "task_completed").length)
        .toBe(before + 1);
      // Every device is a star, and the ones that are here are lit.
      await expect(page.locator("[data-sync-status]")).toHaveAttribute(
        "aria-label",
        "In sync, 2 devices",
      );
    } finally {
      await second.close();
    }
  });

  test("offline, the timer does not wait for a chart that was never brought here", async ({
    page,
    context,
  }) => {
    // These two are never answered.
    await page.route(/\/rest\/v1\/(rpc\/sp_focus_stats|sp_focus_sessions)/, () => {});
    await page.goto("/focus");
    await waitForServiceWorker(page);
    await expect(page.locator("main")).toHaveAttribute("data-waiting", "true");
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await page.getByRole("button", { name: "Start focus" }).click();
    await expect(page.getByTestId("focus")).toHaveAttribute("data-status", "running");
    await context.setOffline(false);
  });

  test("offline, what waits is marked, and goes up when the way is open", async ({
    page,
    context,
  }) => {
    await sql(
      `insert into sp_tasks (user_id, name, due_date) values (${OWNER}, 'Later', ${today})`,
    );
    const live = realtimeReady(page);
    await page.goto("/tasks");
    await expect(page.getByTestId("today-tab")).toContainText("Later");
    // The parts that say so load when the browser is idle; a late "connected" would say online.
    await live;
    await goOffline(context, page);
    await expect(page.getByText("No signal.")).toBeVisible();
    await page.getByRole("checkbox", { name: "Complete “Later”" }).click();
    await expect(page.locator(".sp-wait")).toHaveCount(1);
    await goOnline(context, page);
    await expect(page.locator(".sp-message").filter({ hasText: "1 sent." })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.locator(".sp-wait")).toHaveCount(0);
    await expect
      .poll(async () => (await sql(`select completed from sp_tasks where name = 'Later'`))[0])
      .toEqual({ completed: true });
  });

  test("the page steps aside for a reached goal, and any touch brings it back", async ({
    page,
  }) => {
    await sql(
      `with l as (insert into sp_goal_lists (user_id, name, emoji) values (${OWNER}, 'Learn', '🧠') returning id)
       insert into sp_goals (user_id, list_id, name, type) select ${OWNER}, l.id, 'One thing', 'todo' from l`,
    );
    await page.goto("/goals");
    await skyReady(page);
    await page.getByRole("button", { name: /^Open Learn/ }).click();
    await page.getByRole("checkbox", { name: "Complete “One thing”" }).click();
    await expect(html(page)).toHaveAttribute("data-aside", "");
    await expect(page.locator(".sp-app")).toHaveCSS("opacity", "0");
    // The hand that has just reached the goal is not a wish to go back yet.
    await page.waitForTimeout(1000);
    await page.mouse.click(5, 300);
    await expect(html(page)).not.toHaveAttribute("data-aside");
    await expect(page.locator(".sp-app")).toHaveCSS("opacity", "1");
  });

  test("a running timer left alone has the screen to itself, until you stir", async ({ page }) => {
    await page.goto("/focus");
    await arrived(page);
    await page.getByRole("button", { name: "Start focus" }).click();
    await expect(html(page)).toHaveAttribute("data-cinema", "", { timeout: 15_000 });
    await expect(page.locator(".sp-fade").first()).toHaveCSS("opacity", "0");
    await expect(page.getByTestId("timer-clock")).toBeVisible();
    // The timer is used there without the page coming back.
    await page.getByRole("button", { name: "Pause" }).click();
    await page.getByRole("button", { name: "Resume" }).click();
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
    await page.keyboard.press("Space");
    await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
    await page.keyboard.press("Space");
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
    await expect(html(page)).toHaveAttribute("data-cinema", "");
    // Anything else ends it.
    await page.keyboard.press("Shift");
    await expect(html(page)).not.toHaveAttribute("data-cinema");
    await expect(page.locator(".sp-fade").first()).toHaveCSS("opacity", "1");
    // The owner can say no to both.
    await sql(`update sp_settings set sky_aside = false where user_id = ${OWNER}`);
    await page.reload();
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
    await page.waitForTimeout(6500);
    await expect(html(page)).not.toHaveAttribute("data-cinema");
  });

  test("less motion: none of it moves, and everything is there", async ({
    browser,
    baseURL,
  }, info) => {
    const context = await browser.newContext({
      ...info.project.use,
      baseURL,
      reducedMotion: "reduce",
    });
    try {
      await signIn(context);
      const page = await context.newPage();
      const answer = await hold(page);
      await page.goto("/tasks");
      await expect(page.locator(".sp-dust").first()).toBeAttached();
      await expect(page.locator(".sp-comet")).toHaveCount(0);
      answer();
      await expect(page.getByText("Nothing left in orbit today.")).toBeVisible();
      await page
        .getByRole("navigation", { name: "Main" })
        .filter({ visible: true })
        .getByRole("link", { name: "Goals" })
        .click();
      await expect(page.getByRole("heading", { name: "Goals", level: 1 })).toBeVisible();
      await expect(page.locator(".sp-ghost")).toHaveCount(0);
      const moving = await page.evaluate(
        () =>
          document
            .getAnimations()
            .filter(
              (a) => a.playState === "running" && a.effect?.getTiming().iterations === Infinity,
            ).length,
      );
      expect(moving, "loops that run").toBe(0);
    } finally {
      await context.close();
    }
  });
});
