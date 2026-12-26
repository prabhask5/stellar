// The scenes of demo mode (apps/web/components/demo/scenes.ts) are how the owner looks at every
// screen, state and animation of the app. Each is played here: it must find what it needs on
// the page, break nothing, and ask for nothing outside /demo.
import { expect as baseExpect, type Page } from "@playwright/test";
import { ensureConfigured, expect, test } from "./support/helpers";
import { findProblems } from "./support/invariants";

/** These end with the page replaced by React's last resort, controls and all. */
const TAKES_THE_PAGE = new Set(["broken-app"]);
/** Said on purpose. */
const EXPECTED: Record<string, RegExp> = {
  "broken-page": /./,
  "broken-app": /./,
  "not-found": /404/,
};

const GROUPS = [
  "Opening the app",
  "Lock",
  "Setup",
  "Waiting for data",
  "Pages",
  "What you do",
  "By hand",
  "Your other devices",
  "Focus",
  "Sheets and pickers",
  "Nothing there",
  "Connection",
  "Messages",
  "Settings",
  "Extension",
  "When something breaks",
];

/** Opens the list of scenes, unless it is open. */
async function openList(page: Page) {
  const tools = page.getByTestId("demo-banner");
  // By selector: under a sheet the controls are out of the accessibility tree, and still work.
  const list = tools.locator("button[aria-expanded]");
  if ((await list.getAttribute("aria-expanded")) === "false") await list.click();
  return tools;
}

/** The two the owner looks at: it is the longest of the suites. */
const ON = ["desktop", "webkit-iphone-15-pro"];

test.describe("demo scenes", () => {
  test.beforeEach(({}, info) => {
    test.skip(!ON.includes(info.project.name), "played on a computer and on an iPhone");
  });
  test.beforeAll(async ({ request }) => {
    await ensureConfigured(request);
  });
  test.beforeEach(async ({ context, baseURL }) => {
    await context.addCookies([{ name: "sp-demo", value: "1", url: baseURL! }]);
  });

  test("no group is left out here", async ({ page }) => {
    await page.goto("/demo");
    const tools = await openList(page);
    await expect(tools.locator("section h2")).toHaveText(GROUPS);
  });

  for (const group of GROUPS)
    test(`${group}: every scene plays`, async ({ page, baseURL }) => {
      test.setTimeout(8 * 60_000);
      const problems: string[] = [];
      let now = "";
      page.on("console", (m) => {
        if (m.type() === "error" && !EXPECTED[now]?.test(m.text()))
          problems.push(`${now}: console: ${m.text().slice(0, 300)}`);
      });
      page.on("pageerror", (e) => {
        if (!EXPECTED[now]) problems.push(`${now}: ${e.message}`);
      });
      page.on("request", (r) => {
        const url = new URL(r.url());
        if (!/^(https?|wss?):$/.test(url.protocol)) return;
        if (url.origin !== baseURL || !/^\/demo(\/|$)/.test(url.pathname))
          problems.push(`${now}: asked for ${r.method()} ${url.href.slice(0, 120)}`);
      });

      await page.goto("/demo");
      const tools = await openList(page);
      const ids = await tools
        .locator(`section[aria-label="${group}"] [data-scene-id]`)
        .evaluateAll((all) => all.map((el) => el.getAttribute("data-scene-id")!));
      expect(ids.length).toBeGreaterThan(0);
      for (const id of ids) {
        now = id;
        await openList(page);
        await tools.locator(`[data-scene-id="${id}"]`).click();
        if (TAKES_THE_PAGE.has(id)) {
          await expect(
            page.getByRole("heading", { name: "Stellar Planner hit a problem" }),
          ).toBeVisible();
          await page.getByRole("button", { name: "Reload" }).click();
          await expect(tools).toHaveAttribute("data-scene", id);
          continue;
        }
        await baseExpect(tools, id).toHaveAttribute("data-scene", id, { timeout: 15_000 });
        // What went wrong in a scene is in the console, and so among the problems.
        await baseExpect(tools, id).toHaveAttribute("data-state", /shown|failed/, {
          timeout: 45_000,
        });
        const shot = process.env.DEMO_SHOTS;
        if (shot) {
          await page.waitForTimeout(900);
          await page.screenshot({ path: `${shot}/${id}.jpg`, type: "jpeg", quality: 60 });
        }
        // Fullscreen comes when the browser is ready for it, and then covers the controls.
        const full = page.getByTestId("focus-fullscreen");
        if ((await full.count()) > 0) {
          await full.getByRole("button", { name: "Exit fullscreen" }).click({ timeout: 15_000 });
          await expect(full).toHaveCount(0);
        }
        for (const p of await page.evaluate(findProblems)) problems.push(`${id}: ${p}`);
      }
      expect(problems).toEqual([]);
    });

  test("all of it plays by itself, until it is touched, and goes on from there", async ({
    page,
  }) => {
    test.setTimeout(3 * 60_000);
    await page.goto("/demo");
    const tools = page.getByTestId("demo-banner");
    const playing = page.locator('[data-testid="demo-banner"][data-film]');
    await tools.getByRole("button", { name: "Play all" }).click();
    // The second one opens the app anew, and the film is still on after that.
    await expect(playing).toHaveAttribute("data-scene", "launch-picture");
    await expect(playing).toHaveAttribute("data-scene", "first-open", { timeout: 20_000 });
    await expect(playing).toHaveAttribute("data-scene", "homecoming", { timeout: 40_000 });
    await expect(playing).toHaveAttribute("data-scene", "open-again", { timeout: 60_000 });
    await page.getByRole("button", { name: "Stop here" }).click();
    await expect(playing).toHaveCount(0);
    const at = await tools.getAttribute("data-scene");

    await tools.getByRole("button", { name: "Play on from here" }).click();
    await expect(playing).toHaveAttribute("data-scene", at!);
    await page.getByRole("button", { name: "Stop here" }).click();

    // The last ones: one takes the whole page with it, and the film finds its way to the end.
    await openList(page);
    await tools.getByRole("button", { name: "Play on from When something breaks" }).click();
    await expect(playing).toHaveAttribute("data-scene", "not-found", { timeout: 60_000 });
    await expect(page.getByText("That was everything.")).toBeVisible({ timeout: 30_000 });
    await expect(playing).toHaveCount(0);
    await expect(tools.getByRole("button", { name: "Play all" })).toBeVisible();
  });

  test("less motion, and no 3D graphics, as on a device that has them", async ({ page }) => {
    await page.goto("/demo");
    const calm = () =>
      page.evaluate(() => [
        window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        window.matchMedia("(prefers-reduced-motion: no-preference)").matches,
      ]);
    expect(await calm()).toEqual([false, true]);
    await (await openList(page)).getByRole("switch", { name: "Less motion" }).click();
    await expect.poll(calm).toEqual([true, false]);
    await (await openList(page)).getByRole("switch", { name: "No 3D graphics" }).click();
    await expect(page.locator('html[data-sky="css"]')).toBeAttached({ timeout: 20_000 });
    expect(await calm()).toEqual([true, false]);
    await expect(page.getByTestId("today-card")).toContainText("Plan the week");
  });
});
