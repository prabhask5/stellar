// The journeys of demo mode (apps/web/components/demo/journeys.ts): somebody uses the app and the
// owner watches. Each has to play to its end by itself, find what it needs on every page, and
// ask for nothing outside /demo. That they pass every scene there is, a unit test holds.
import type { Page } from "@playwright/test";
import { ensureConfigured, expect, isPhone, test } from "./support/helpers";

/** Said on purpose. */
const EXPECTED: Record<string, RegExp> = { broken: /./ };
/** Twice as fast as it is watched. */
const SPEED = "2";

const JOURNEYS: { id: string; on?: "computer" }[] = [
  { id: "setup" },
  { id: "beginnings" },
  { id: "opening" },
  { id: "tasks" },
  { id: "planning" },
  { id: "goals" },
  { id: "routines" },
  { id: "focus" },
  { id: "devices" },
  { id: "extension", on: "computer" },
  { id: "offline" },
  { id: "slow" },
  { id: "lost" },
  { id: "settings" },
  { id: "sign-in" },
  { id: "setup-again" },
  { id: "broken" },
];

const playing = (page: Page) => page.locator('[data-testid="demo-banner"][data-journey]');
async function openList(page: Page) {
  await page.goto("/demo");
  await page.getByRole("button", { name: "Show me" }).click();
}

test.describe("demo journeys", () => {
  test.beforeEach(({}, info) => {
    test.skip(
      !["desktop", "webkit-iphone-15-pro"].includes(info.project.name),
      "played on a computer and on an iPhone",
    );
  });
  test.beforeAll(async ({ request }) => {
    await ensureConfigured(request);
  });
  test.beforeEach(async ({ context, baseURL }) => {
    await context.addCookies([{ name: "sp-demo", value: "1", url: baseURL! }]);
    await context.addInitScript((speed) => sessionStorage.setItem("sp-demo-speed", speed), SPEED);
  });

  test("no journey is left out here", async ({ page }, info) => {
    await openList(page);
    const ids = await page
      .locator("[data-journey-id]")
      .evaluateAll((all) => all.map((el) => el.getAttribute("data-journey-id")));
    const phone = isPhone(info.project.name);
    expect(ids).toEqual(JOURNEYS.filter((j) => !(phone && j.on)).map((j) => j.id));
  });

  for (const { id, on } of JOURNEYS)
    test(`${id} plays by itself, to its end`, async ({ page, baseURL }, info) => {
      test.skip(on === "computer" && isPhone(info.project.name), "in the browser of a computer");
      test.setTimeout(6 * 60_000);
      const problems: string[] = [];
      page.on("console", (m) => {
        if (m.type() !== "error") return;
        if (!m.text().includes("[demo]") && EXPECTED[id]?.test(m.text())) return;
        problems.push(m.text().slice(0, 300));
      });
      page.on("pageerror", (e) => {
        if (!EXPECTED[id]) problems.push(e.message);
      });
      page.on("request", (r) => {
        const url = new URL(r.url());
        if (!/^(https?|wss?):$/.test(url.protocol)) return;
        if (url.origin !== baseURL || !/^\/demo(\/|$)/.test(url.pathname))
          problems.push(`asked for ${r.method()} ${url.href.slice(0, 120)}`);
      });
      await openList(page);
      await page.locator(`[data-journey-id="${id}"]`).click();
      await expect(playing(page)).toHaveAttribute("data-journey", id);
      // It is over when the next one begins, or the end is said.
      await expect(playing(page)).not.toHaveAttribute("data-journey", id, { timeout: 5 * 60_000 });
      expect(problems).toEqual([]);
    });

  test("a touch pauses it; it goes on, skips, and leaves the app to whoever stopped it", async ({
    page,
  }) => {
    await page.goto("/demo");
    await page.getByRole("button", { name: "Play all" }).click();
    await expect(playing(page)).toHaveAttribute("data-journey", "setup");
    await page.getByRole("button", { name: "Pause" }).click();
    await page.getByRole("button", { name: "All journeys" }).click();
    await page.locator('[data-journey-id="planning"]').click();
    await expect(playing(page)).toContainText("Everything, by when it is due", { timeout: 20_000 });
    await page.getByRole("button", { name: "Pause" }).click();
    await expect(playing(page)).toHaveAttribute("data-paused", "true");
    const at = await playing(page).getAttribute("data-step");
    await page.waitForTimeout(2500);
    expect(await playing(page).getAttribute("data-step")).toBe(at);
    await page.getByRole("button", { name: "Go on" }).click();
    await expect(playing(page)).toContainText("The month", { timeout: 30_000 });
    await page.getByRole("button", { name: "Pause" }).click();
    await page.getByRole("button", { name: "Next journey" }).click();
    await expect(playing(page)).toHaveAttribute("data-journey", "goals");
    await page.getByRole("button", { name: "Pause" }).click();
    await page.getByRole("button", { name: "Stop here" }).click();
    await expect(playing(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Play all" })).toBeVisible();
  });
});
