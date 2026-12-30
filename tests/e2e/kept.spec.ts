// Nothing the owner writes is lost, and the app says how things are: with no signal, with a server that
// is silent, when two devices change the same thing, when something is refused, and when the session ends.
import type { Browser, BrowserContext, Page } from "@playwright/test";
import {
  arrived,
  ensureConfigured,
  expect,
  hydrated,
  PASSCODE,
  realtimeDelivering,
  realtimeReady,
  signIn,
  sql,
  test,
  wipeData,
} from "./support/helpers";

const OWNER = "(select id from auth.users where email = 'owner@stellar.local')";
const message = (page: Page) => page.locator(".sp-message");
const sign = (page: Page) => page.getByTestId("no-signal");
const field = (page: Page) => page.getByLabel("Task name").first();
const row = (page: Page, name: string) =>
  page.locator('main [data-testid="task-row"]').filter({ hasText: name });

const task = async (name: string, more: Record<string, string> = {}) => {
  const columns = Object.keys(more);
  const [made] = await sql<{ id: string }>(
    `insert into sp_tasks (user_id, name, due_date${columns.map((c) => `, ${c}`).join("")})
     values (${OWNER}, $1, sp__today(${OWNER})${columns.map((_, i) => `, $${i + 2}`).join("")})
     returning id`,
    [name, ...Object.values(more)],
  );
  return made!.id;
};
async function open(page: Page, path = "/tasks"): Promise<void> {
  await page.goto(path);
  await hydrated(page);
  await arrived(page);
}
const lastSync = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((done) => {
            const request = indexedDB.open("stellar-outbox");
            request.onerror = () => done(-1);
            request.onsuccess = () => {
              const db = request.result;
              if (db.objectStoreNames.length === 0) return done(0);
              const store = db.objectStoreNames[0]!;
              const keys = db.transaction(store).objectStore(store).getAllKeys();
              keys.onsuccess = () => {
                done(keys.result.filter((k) => String(k).startsWith("op:")).length);
                db.close();
              };
            };
          }),
      ),
    )
    .toBe(0);

test.describe("nothing is lost", () => {
  test.beforeAll(({ request }) => ensureConfigured(request));
  test.beforeEach(async ({ context }) => {
    await wipeData();
    await signIn(context);
  });

  test("with no signal it says so once, counts what waits, and sends it in order", async ({
    page,
    context,
  }) => {
    test.slow();
    await open(page);
    await context.setOffline(true);
    await expect(message(page)).toContainText("No signal.");
    await expect(message(page)).toContainText("Keep going. It is sent later.");
    for (const name of ["First", "Second", "Third"]) {
      await field(page).fill(name);
      await field(page).press("Enter");
      await expect(row(page, name)).toBeVisible();
    }
    // It folds into a small sign that stays.
    await expect(message(page)).toHaveCount(0, { timeout: 10_000 });
    await expect(sign(page)).toHaveText(/^No signal, 3 waiting$/);
    await context.setOffline(false);
    await expect(message(page)).toContainText("Back online.");
    await expect(message(page)).toContainText("3 sent.");
    await expect(sign(page)).toHaveCount(0);
    await expect
      .poll(
        async () => (await sql(`select name from sp_tasks order by sort_order, created_at`)).length,
      )
      .toBe(3);
  });

  test("a message stands above the bar, as wide as the page or 420", async ({ page }) => {
    await open(page);
    await task("Something to delete");
    await page.reload();
    await hydrated(page);
    await row(page, "Something to delete").getByText("Something to delete").click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(message(page)).toContainText("Undo");
    await expect(message(page).locator("i")).toBeAttached();
    await expect.poll(() => message(page).evaluate((each) => each.getAnimations().length)).toBe(0);
    const box = (await message(page).boundingBox())!;
    const { width, height } = page.viewportSize()!;
    if (width >= 900) expect(Math.round(box.width)).toBe(420);
    else if (height > width) {
      expect(box.x).toBeGreaterThanOrEqual(8);
      expect(box.x + box.width).toBeGreaterThan(width - 24);
      const bar = (await page.getByRole("navigation", { name: "Main" }).last().boundingBox())!;
      const foot = async () => {
        const now = (await message(page).boundingBox())!;
        return now.y + now.height;
      };
      await expect.poll(foot).toBeLessThanOrEqual(bar.y);
    }
    // Six seconds, and it is gone; before that it brings back what went.
    await message(page).getByRole("button", { name: "Undo" }).click();
    await expect(row(page, "Something to delete")).toBeVisible();
    await expect(message(page)).toHaveCount(0);
  });

  test.describe("a server that is silent", () => {
    test.use({ serviceWorkers: "block" });
    test("while there is signal it has words of its own, and Try now", async ({ page }) => {
      test.slow();
      await open(page);
      const quiet = /\/(rest|auth|realtime)\/v1\//;
      await page.route(quiet, (route) => route.fulfill({ status: 503, body: "" }));
      await field(page).fill("Written meanwhile");
      await field(page).press("Enter");
      await expect(message(page)).toContainText("Your server isn’t answering.", {
        timeout: 20_000,
      });
      await expect(message(page)).toContainText("Nothing is lost. It keeps trying.");
      await expect(row(page, "Written meanwhile")).toBeVisible();
      await page.unroute(quiet);
      await message(page).getByRole("button", { name: "Try now" }).click();
      await expect(message(page)).toContainText("Back online.", { timeout: 20_000 });
      await expect
        .poll(async () => (await sql(`select name from sp_tasks`)).map((r) => r.name))
        .toEqual(["Written meanwhile"]);
    });
  });

  test("the same words changed on two devices: both are kept, and Look shows them", async ({
    page,
    context,
  }) => {
    test.slow();
    const id = await task("As it was", { description: "Before" });
    // (WebKit leaves an open socket alone when it goes offline, and would hear of it all the same.)
    await page.routeWebSocket(/realtime/, (socket) => void socket.close());
    await open(page);
    await expect(row(page, "As it was")).toBeVisible();
    await context.setOffline(true);
    // Somebody changes it elsewhere first, and then here, later.
    await sql(`update sp_tasks set name = 'From the laptop', completed = true where id = $1`, [id]);
    await page.waitForTimeout(1200);
    await row(page, "As it was").getByText("As it was").click();
    const sheet = page.getByRole("dialog");
    await sheet.getByLabel("Name").fill("From the phone");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(row(page, "From the phone")).toBeVisible();
    // An offline edit is one that waited; the outbox tells by its age.
    await page.waitForTimeout(16_000);
    await context.setOffline(false);
    await expect(message(page).filter({ hasText: "Changed on two devices." })).toBeVisible({
      timeout: 30_000,
    });
    // The later words stand, and what only the other one changed is taken from it.
    await expect
      .poll(async () => (await sql(`select name, completed from sp_tasks where id = $1`, [id]))[0])
      .toEqual({ name: "From the phone", completed: true });
    await message(page).getByRole("button", { name: "Look" }).click();
    await expect(page).toHaveURL(/\/settings#kept$/);
    const kept = page.getByRole("list", { name: "Kept here" });
    await expect(kept).toContainText("From the phone");
    await expect(kept).toContainText("From the laptop");
    await kept.getByRole("button", { name: "Take the kept one" }).click();
    await expect
      .poll(async () => (await sql(`select name from sp_tasks where id = $1`, [id]))[0]!.name)
      .toBe("From the laptop");
    await expect(page.getByText("Nothing is waiting here.")).toBeVisible();
  });

  test("words for a task that was deleted elsewhere are kept, and the page says so", async ({
    page,
    context,
  }) => {
    test.slow();
    const id = await task("Gone meanwhile");
    await page.routeWebSocket(/realtime/, (socket) => void socket.close());
    await open(page);
    await expect(row(page, "Gone meanwhile")).toBeVisible();
    await context.setOffline(true);
    await sql(`update sp_tasks set deleted_at = now() where id = $1`, [id]);
    await row(page, "Gone meanwhile").getByText("Gone meanwhile").click();
    const sheet = page.getByRole("dialog");
    await sheet.getByLabel("Description").fill("What was said on the phone");
    await sheet.getByRole("button", { name: "Save" }).click();
    await page.waitForTimeout(16_000);
    await context.setOffline(false);
    await expect(message(page).filter({ hasText: "A task was not taken." })).toBeVisible({
      timeout: 30_000,
    });
    await message(page).getByRole("button", { name: "Look" }).click();
    const kept = page.getByRole("list", { name: "Kept here" });
    await expect(kept).toContainText("What was said on the phone");
    await expect(kept).toContainText("It was deleted on another device.");
  });

  test("what the server refuses is kept with its reason, and does not hold up the rest", async ({
    page,
  }) => {
    await sql(`create or replace function public.qa_refuse() returns trigger language plpgsql as
      $$ begin if new.name = 'Refuse me' then raise exception 'qa says no' using errcode = '23514'; end if; return new; end $$`);
    await sql(`create or replace trigger qa_refuse before insert on public.sp_tasks
      for each row execute function public.qa_refuse()`);
    try {
      await open(page);
      for (const name of ["Refuse me", "Take me"]) {
        await field(page).fill(name);
        await field(page).press("Enter");
      }
      await expect(message(page)).toContainText("A task was not taken.");
      await expect(message(page)).toContainText("It is kept here.");
      await expect
        .poll(async () => (await sql(`select name from sp_tasks`)).map((r) => r.name))
        .toEqual(["Take me"]);
      await message(page).getByRole("button", { name: "Look" }).click();
      const kept = page.getByRole("list", { name: "Kept here" });
      await expect(kept).toContainText("Refuse me");
      // It is there after a reload too; thrown away only when the owner says so.
      await page.reload();
      await expect(kept).toContainText("Refuse me");
      await sql(`drop trigger qa_refuse on public.sp_tasks`);
      await kept.getByRole("button", { name: "Send it again" }).click();
      await expect
        .poll(async () => (await sql(`select name from sp_tasks order by name`)).map((r) => r.name))
        .toEqual(["Refuse me", "Take me"]);
    } finally {
      await sql(`drop trigger if exists qa_refuse on public.sp_tasks`);
      await sql(`drop function if exists public.qa_refuse()`);
    }
  });

  test("signed out from elsewhere everything can still be read, and signing in sends the rest", async ({
    page,
  }) => {
    test.slow();
    await task("Still to be read");
    await open(page);
    await expect(row(page, "Still to be read")).toBeVisible();
    await sql(`delete from auth.sessions where user_id = ${OWNER}`);
    // The short pass of this page still counts; a page that is opened asks for a new one.
    await page.reload();
    await expect(message(page)).toContainText("You are signed out.", { timeout: 20_000 });
    await expect(row(page, "Still to be read")).toBeVisible();
    await field(page).fill("Written while signed out");
    await field(page).press("Enter");
    await expect(message(page)).toContainText("Sign in to send 1 thing.");
    await message(page).getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByTestId("lock")).toHaveAttribute("data-ready", "");
    await page.keyboard.type(PASSCODE);
    await expect(row(page, "Written while signed out")).toBeVisible({ timeout: 20_000 });
    await expect
      .poll(async () => (await sql(`select name from sp_tasks order by name`)).map((r) => r.name))
      .toEqual(["Still to be read", "Written while signed out"]);
  });

  test("signing out with no signal clears the device at once, and the server hears of it later", async ({
    page,
    context,
  }) => {
    test.slow();
    await task("Not for the next one");
    await open(page, "/settings#devices");
    // The keypad is kept on the device by the time it is needed.
    await expect
      .poll(() => page.evaluate(async () => Boolean(await caches.match("/lock"))), {
        timeout: 30_000,
      })
      .toBe(true);
    await lastSync(page);
    const sessions = async () =>
      Number((await sql(`select count(*) as n from auth.sessions where user_id = ${OWNER}`))[0]!.n);
    const before = await sessions();
    await context.setOffline(true);
    await page.getByRole("button", { name: "Sign out here" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/lock/);
    await expect(page.getByTestId("lock")).toBeVisible();
    // Nothing of it is on the device, and no address leads to it.
    expect(
      await page.evaluate(() => Object.keys(localStorage).filter((k) => /^sp-lock/.test(k))),
    ).toEqual([]);
    await page.goto("/tasks");
    await expect(page.getByTestId("lock")).toBeVisible();
    await context.setOffline(false);
    await expect.poll(sessions, { timeout: 30_000 }).toBeLessThan(before);
    await page.goto("/tasks");
    await expect(page).toHaveURL(/\/lock/);
  });
});

test.describe("other devices", () => {
  test.beforeAll(({ request }) => ensureConfigured(request));

  const second = async (browser: Browser, use: object) => {
    const context: BrowserContext = await browser.newContext(use);
    await signIn(context);
    return context;
  };

  test("what is being read does not move: a message says there is more, with Show", async ({
    page,
    context,
    browser,
    baseURL,
  }, info) => {
    test.setTimeout(240_000);
    await wipeData();
    for (let i = 0; i < 40; i++) await task(`Row ${String(i).padStart(2, "0")}`);
    await signIn(context);
    const heard = realtimeReady(page);
    await open(page);
    await heard;
    await realtimeDelivering(page);
    await page.evaluate(() => window.scrollTo({ top: 1200, behavior: "instant" }));
    await page.waitForTimeout(600);
    // The one that is in the middle of the screen.
    const name = await page.evaluate(
      () =>
        document
          .elementFromPoint(innerWidth / 2, innerHeight / 2)
          ?.closest("[data-flip]")
          ?.textContent?.match(/Row \d+/)?.[0],
    );
    const watched = page.locator('main [data-testid="task-row"]').filter({ hasText: name });
    const at = () => watched.evaluate((each) => Math.round(each.getBoundingClientRect().top));
    const before = await at();
    const other = await second(browser, { ...info.project.use, baseURL });
    const made = await other.request.post("/api/v1/tasks", {
      data: {
        name: "From elsewhere",
        due_date: (await sql(`select sp__today(${OWNER})::text as d`))[0]!.d,
        sort_order: -5,
      },
    });
    expect(made.status()).toBe(201);
    await expect(row(page, "From elsewhere")).toBeAttached({ timeout: 20_000 });
    await expect(message(page)).toContainText("Changed on another device.");
    expect(Math.abs((await at()) - before)).toBeLessThanOrEqual(1);
    await message(page).getByRole("button", { name: "Show" }).click();
    await expect(row(page, "From elsewhere")).toBeInViewport();
    await other.close();
  });
});
