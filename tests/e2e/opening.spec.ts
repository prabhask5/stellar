// What is seen before the app is: how it opens, what there is to look at while the whole of it takes
// long to come, and where there is no page at all.
import type { Page } from "@playwright/test";
import { ensureConfigured, expect, signIn, test, wipeData } from "./support/helpers";

const opening = (page: Page) => page.locator(".sp-opening");
const way = (page: Page) => page.locator(".sp-way");
/** As if this tab had never opened the app. */
const anew = (page: Page) =>
  page.addInitScript(() => {
    if (window.name === "opened") return;
    window.name = "opened";
    sessionStorage.removeItem("sp-opened");
  });
const home = (page: Page) => page.getByTestId("today-card");

test.beforeAll(({ request }) => ensureConfigured(request));
test.beforeEach(async ({ context }) => {
  await wipeData();
  await signIn(context);
});

test("the opening plays over a page that is ready, a key or a touch ends it, and by itself it ends in time", async ({
  page,
  context,
}) => {
  await anew(page);
  await page.goto("/");
  await expect(opening(page)).toBeVisible();
  // The page under it is there as early as without it, and takes the keyboard.
  await expect(home(page)).toBeAttached();
  await page.keyboard.press("a");
  await expect(opening(page)).toHaveCount(0);

  const second = await context.newPage();
  await anew(second);
  await second.goto("/");
  await expect(opening(second)).toBeVisible();
  await second.mouse.click(200, 300);
  await expect(opening(second)).toHaveCount(0);

  const third = await context.newPage();
  await anew(third);
  await third.goto("/");
  await expect(opening(third)).toBeVisible();
  // Out of the middle of the whole window, over the side bar of a computer as well.
  const { width, height } = third.viewportSize()!;
  for (const whole of [opening(third), opening(third).locator("canvas")])
    expect(await whole.boundingBox()).toEqual({ x: 0, y: 0, width, height });
  await expect(opening(third)).toHaveCount(0, { timeout: 8000 });
  await expect(home(third)).toBeVisible();
});

test("only what is started opens: not what is loaded again or come back to, and not with less motion", async ({
  page,
  browser,
  baseURL,
}) => {
  await anew(page);
  await page.goto("/");
  await expect(opening(page)).toBeVisible();
  await expect(opening(page)).toHaveCount(0, { timeout: 8000 });
  for (const again of [() => page.reload(), () => page.goto("/tasks"), () => page.goBack()]) {
    await again();
    await expect(page.getByRole("navigation", { name: "Main" }).first()).toBeAttached();
    await expect(opening(page)).toHaveCount(0);
  }
  const calm = await browser.newContext({ baseURL, reducedMotion: "reduce" });
  await signIn(calm);
  const still = await calm.newPage();
  await anew(still);
  await still.goto("/");
  await expect(home(still)).toBeVisible();
  await expect(opening(still)).toHaveCount(0);
  await calm.close();
});

test.describe("while the whole app is on its way", () => {
  test.use({ serviceWorkers: "block" });
  test("there are planets and a comet to look at, and no longer than that", async ({ page }) => {
    await page.addInitScript(() => {
      new MutationObserver(() => {
        const at = document.querySelector<HTMLElement>(".sp-way");
        if (at?.checkVisibility({ opacityProperty: true })) Object.assign(window, { waited: true });
      }).observe(document, { childList: true, subtree: true, attributes: true });
    });
    let isHeld = true;
    await page.route(/\/_next\/static\/.*\.js/, async (route) => {
      while (isHeld) await new Promise((done) => setTimeout(done, 100));
      await route.continue().catch(() => {});
    });
    await page.goto("/tasks", { waitUntil: "commit" });
    await expect(way(page)).toBeVisible();
    isHeld = false;
    await expect(page.getByTestId("today-tab")).toBeVisible({ timeout: 20_000 });
    await expect(way(page)).toHaveCount(0);
  });
});

test("an address of nothing says so, and leads home", async ({ page }) => {
  for (const wrong of ["/nowhere", "/tasks/a/b", "/demo/nowhere"]) {
    await page.goto(wrong);
    await expect(page.getByRole("heading", { level: 1 }), wrong).toBeVisible();
    await expect(page.getByTestId("picture-lost")).toBeVisible();
    await expect(page.getByRole("link", { name: "Go home" })).toBeVisible();
  }
  await page.goto("/nowhere");
  await page.getByRole("link", { name: "Go home" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(home(page)).toBeVisible();
});

test("an address of the API that is none is answered in its own words", async ({ request }) => {
  for (const path of ["/api/nothing", "/api/v1/nothing", "/api/v1/tasks/a/b/c"]) {
    const answer = await request.get(path);
    expect(answer.status(), path).toBe(404);
    expect(await answer.json(), path).toMatchObject({ error: { code: "not_found" } });
  }
  expect((await request.post("/api/v1/nothing", { data: {} })).status()).toBe(404);
});
