// The app as people really use it: pressing twice, changing one's mind half way, with no signal and with
// the keyboard alone. Each of these was wrong once.
import type { BrowserContext, Page } from "@playwright/test";
import {
  arrived,
  ensureConfigured,
  expect,
  goOffline,
  goOnline,
  hydrated,
  isTouch,
  isWebKit,
  signIn,
  sql,
  test,
  wipeData,
} from "./support/helpers";

const OWNER = "(select id from auth.users where email = 'owner@stellar.local')";
const one = async (text: string, values: unknown[] = []) =>
  (await sql<{ id: string }>(`${text} returning id`, values))[0]!.id;
const taskList = (name: string) =>
  one(`insert into sp_task_lists (user_id, name) values (${OWNER}, $1)`, [name]);
const goalList = (name: string) =>
  one(`insert into sp_goal_lists (user_id, name) values (${OWNER}, $1)`, [name]);
const taskIn = (list: string, name: string) =>
  one(`insert into sp_tasks (user_id, name, list_id) values (${OWNER}, $1, $2)`, [name, list]);
const goalIn = (list: string, name: string) =>
  one(
    `insert into sp_goals (user_id, name, list_id, type, total_amount)
     values (${OWNER}, $1, $2, 'progress', 10)`,
    [name, list],
  );
async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await hydrated(page);
  await arrived(page);
}
const dialog = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });

test.beforeAll(({ request }) => ensureConfigured(request));
test.beforeEach(async ({ context }) => {
  await wipeData();
  await signIn(context);
});

test.describe("pressed twice", () => {
  test("Delete is asked about, however quickly it was pressed again", async ({ page }) => {
    await one(
      `insert into sp_routines (user_id, name, start_date) values (${OWNER}, 'Meditate', '2026-01-01')`,
    );
    await open(page, "/routines");
    await page.getByRole("button", { name: /^Manage routines/ }).click();
    await page.getByRole("button", { name: "Edit Meditate" }).click();
    const remove = page.getByRole("button", { name: "Delete", exact: true });
    await expect(remove).toBeVisible();
    // It has come to rest.
    await page.waitForTimeout(700);
    const box = (await remove.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.click(x, y);
    await page.waitForTimeout(250);
    await page.mouse.click(x, y);
    await expect(page.getByTestId("asking")).toBeVisible();
    await page.waitForTimeout(600);
    await expect(page.getByTestId("asking")).toBeVisible();
    expect(await sql("select 1 from sp_routines")).toHaveLength(1);
  });

  test("Save closes its own sheet, and not the list under it", async ({ page }) => {
    const list = await goalList("Health");
    await goalIn(list, "Run");
    await open(page, "/goals");
    await page.getByRole("button", { name: /^Open Health/ }).click();
    await page.getByRole("button", { name: /^Edit “?Run/ }).click();
    const save = page.getByRole("button", { name: "Save", exact: true });
    await expect(save).toBeVisible();
    await page.waitForTimeout(600);
    await save.scrollIntoViewIfNeeded();
    const box = (await save.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.click(x, y);
    await page.waitForTimeout(90);
    await page.mouse.click(x, y);
    await page.waitForTimeout(700);
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await expect(dialog(page, "Health")).toBeVisible();
  });
});

test.describe("with the keyboard, and the right button", () => {
  test.beforeEach(({}, info) => {
    test.skip(isTouch(info.project.name), "a phone has neither");
  });

  test("the menu of a row works inside a list, and its keys are its own", async ({ page }) => {
    const list = await taskList("Groceries");
    await taskIn(list, "Milk");
    await taskIn(list, "Bread");
    await open(page, `/tasks?list=${list}`);
    const sheet = dialog(page, "Groceries");
    await sheet.getByText("Milk").click({ button: "right" });
    await expect(page.getByRole("menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(sheet).toBeVisible();
    await sheet.getByText("Milk").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(sheet.getByText("Milk")).toHaveCount(0);
    await expect(sheet).toBeVisible();
    // And with the arrows alone.
    await sheet.getByText("Bread").click({ button: "right" });
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await expect(sheet.getByText("Bread")).toHaveCount(0);
  });

  test("a menu makes room for the command bar, and a carried card for the next page", async ({
    page,
  }, info) => {
    test.skip(isTouch(info.project.name), "a phone has neither");
    await taskList("Groceries");
    await one(
      `insert into sp_tasks (user_id, name, due_date) values (${OWNER}, 'Pay the club', sp__today(${OWNER}))`,
    );
    await open(page, "/tasks");
    const row = page.getByText("Pay the club");
    await row.click({ button: "right" });
    await expect(page.getByRole("menu")).toBeVisible();
    await page.keyboard.press("/");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(row).toBeVisible();

    await page.getByRole("button", { name: "Reorder Groceries" }).focus();
    await page.keyboard.press("Space");
    await expect(page.locator("html[data-carries]")).toHaveCount(1);
    await page.keyboard.press("3");
    await expect(page).toHaveURL(/goals/);
    await expect(page.locator("html[data-carries]")).toHaveCount(0);
  });

  test("a number is typed over the old one, and Enter leaves the focus on it", async ({ page }) => {
    const list = await goalList("Health");
    await goalIn(list, "Run");
    await open(page, `/goals?list=${list}`);
    const number = page.getByRole("button", { name: /^Run: \d+ of 10/ });
    await number.click();
    await page.keyboard.type("7");
    await page.keyboard.press("Enter");
    await expect(number).toHaveAccessibleName(/^Run: 7 of 10/);
    await expect(number).toBeFocused();
  });

  test("full screen has the keyboard: Space starts, and Tab stays in it", async ({
    page,
  }, info) => {
    test.skip(isTouch(info.project.name), "a phone has no keyboard");
    await open(page, "/focus");
    await page.getByRole("button", { name: "Fullscreen" }).click();
    const full = page.getByTestId("focus-fullscreen");
    await expect(full).toBeFocused();
    await page.keyboard.press("Space");
    await expect(full.getByRole("button", { name: "Pause" })).toBeVisible();
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab");
      expect(await full.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }
  });

  test("a sheet over a sheet takes what is typed, and gives the focus back", async ({ page }) => {
    const list = await goalList("Health");
    await goalIn(list, "Run");
    await open(page, "/goals");
    const tile = page.getByRole("button", { name: /^Open Health/ });
    await tile.focus();
    await page.keyboard.press("Enter");
    await expect(dialog(page, "Health")).toBeVisible();
    await page.getByRole("button", { name: "New goal" }).click();
    await expect(dialog(page, "New goal").getByLabel("Name")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog(page, "New goal")).toHaveCount(0);
    // Twice in a row, as fast as it goes: one for each.
    await page.getByRole("button", { name: "New goal" }).click();
    await expect(dialog(page, "New goal")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await tile.focus();
    await page.keyboard.press("Enter");
    await expect(dialog(page, "Health")).toBeVisible();
    // Escape ends the number that is being written, and not the list it is in.
    await page.getByRole("button", { name: /^Run: 0 of 10/ }).click();
    await page.keyboard.type("7");
    await page.keyboard.press("Escape");
    await expect(dialog(page, "Health")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog(page, "Health")).toHaveCount(0);
    await expect(tile).toBeFocused();
  });
});

test.describe("with no signal", () => {
  test.beforeEach(({}, info) => {
    test.skip(isWebKit(info.project.name), "Playwright's WebKit opens no page without a network");
  });

  /** Without the net and without a reload of its own: the page comes from the service worker. */
  const away = async (context: BrowserContext, page: Page) => {
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await hydrated(page);
    await arrived(page);
    await goOffline(context, page);
  };

  test("what was done right before a reload is there after it, and counts once", async ({
    page,
    context,
  }) => {
    const list = await goalList("Health");
    const goal = await goalIn(list, "Run");
    await open(page, `/goals?list=${list}`);
    await away(context, page);
    await page.getByRole("button", { name: "Increase Run" }).click();
    await expect(page.getByRole("button", { name: /^Run: 1 of 10/ })).toBeVisible();
    await page.waitForTimeout(150);
    await page.reload();
    await hydrated(page);
    await expect(page.getByRole("button", { name: /^Run: 1 of 10/ })).toBeVisible();
    await page.getByRole("button", { name: "Increase Run" }).click();
    await expect(page.getByRole("button", { name: /^Run: 2 of 10/ })).toBeVisible();
    await goOnline(context, page);
    await expect
      .poll(
        async () =>
          (await sql("select current_amount::int as n from sp_goals where id = $1", [goal]))[0],
      )
      .toEqual({ n: 2 });
  });

  test("another tab sees it at once", async ({ page, context }) => {
    await open(page, "/tasks");
    await away(context, page);
    const other = await context.newPage();
    await other.goto("/tasks");
    await hydrated(other);
    await page.getByLabel("Task name").first().fill("Written in the first tab");
    await page.keyboard.press("Enter");
    await expect(other.getByText("Written in the first tab").first()).toBeVisible();
    await other.close();
  });

  test("a task for a list that was deleted meanwhile is kept, and the page says so", async ({
    page,
    context,
  }) => {
    const list = await taskList("Groceries");
    await taskIn(list, "Milk");
    await open(page, `/tasks?list=${list}`);
    await away(context, page);
    const field = dialog(page, "Groceries").getByLabel("Task name");
    await field.fill("Written too late");
    await page.keyboard.press("Enter");
    await sql("update sp_task_lists set deleted_at = now() where id = $1", [list]);
    await goOnline(context, page);
    await page.goto("/settings#kept");
    await expect(page.getByText("Written too late")).toBeVisible();
    await expect(page.getByText("The list it belongs to was deleted.")).toBeVisible();
  });
});

test("the demo's way to start the timer stays in the demo", async ({ page }) => {
  await page.goto("/demo/focus?start=1");
  await hydrated(page);
  await expect(page.getByRole("button", { name: "Pause" }).first()).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/demo/focus");
});
