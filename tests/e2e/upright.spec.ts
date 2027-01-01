// Nothing here is ever zoomed by a finger, and a phone shows the app upright only. From the Home Screen it begins without a flash.
import { expect, test } from "./support/helpers";

const PAGES = ["/demo", "/demo/tasks", "/demo/focus", "/demo/settings"];

test("no finger zooms, wherever it lands", async ({ page, request }) => {
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.locator("h1").filter({ visible: true }).first()).toBeVisible();
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
      "content",
      /maximum-scale=1, user-scalable=no/,
    );
    // Two taps zoom under `auto`, and two fingers under `manipulation`.
    const zooms = await page.evaluate(() =>
      [document.documentElement, ...document.body.querySelectorAll("*")]
        .filter((el) => !/^(none|pan-x|pan-y|pan-x pan-y)$/.test(getComputedStyle(el).touchAction))
        .map((el) => `${el.tagName}.${el.getAttribute("class") ?? ""}`),
    );
    expect(zooms, path).toEqual([]);
  }
  const manifest = await page.locator('link[rel="manifest"]').getAttribute("href");
  const answer = await request.get(new URL(manifest ?? "", page.url()).href);
  expect((await answer.json()).orientation).toBe("portrait");
});

test("a phone on its side is asked to be turned, and finds the app as it was", async ({ page }) => {
  const touch = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
  const upright = page.viewportSize();
  await page.goto("/demo");
  const there = page.locator("h1").filter({ visible: true }).first();
  await expect(there).toBeVisible();
  // What lies on top, at five places, and what it says.
  const cover = () =>
    page.evaluate(() => {
      const at = document.documentElement;
      const on = [0.02, 0.25, 0.5, 0.75, 0.98].every(
        (n) => document.elementFromPoint(innerWidth * n, innerHeight * n) === at,
      );
      return on && getComputedStyle(at, "::after").content;
    });
  expect(await cover()).toBe(false);
  for (const [width, height] of [
    [568, 320],
    [874, 402],
    [956, 440],
  ] as const) {
    await page.setViewportSize({ width, height });
    // (A computer's window may be as low as it likes.)
    await expect.poll(cover).toBe(touch ? '"Turn your phone upright"' : false);
  }
  if (upright) await page.setViewportSize(upright);
  await expect.poll(cover).toBe(false);
  await expect(there).toBeVisible();
});

test("from an iPhone's Home Screen the page comes up out of the launch picture's ground", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "standalone", { get: () => true });
    // What every frame shows: the ground, and how much of the page.
    const seen: { ground: string; page: number }[] = [];
    Object.assign(window, { seen });
    const look = () => {
      const part = document.querySelector("body > :not(#sp-over, script, [hidden])");
      if (part) {
        const { display, opacity, visibility } = getComputedStyle(part);
        const hidden = display === "none" || visibility === "hidden";
        seen.push({
          ground: document.documentElement.dataset.comes ?? "gone",
          page: hidden ? 0 : Number(opacity) * Number(getComputedStyle(document.body).opacity),
        });
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goto("/demo");
  // Where there is no graphics card, one frame of the galaxy takes seconds.
  await expect(page.locator("html")).not.toHaveAttribute("data-comes", { timeout: 40_000 });
  const seen = await page.evaluate(
    () => (window as unknown as { seen: { ground: string; page: number }[] }).seen,
  );
  // Nothing of the page in the first frame, whether the app has started by then or not, and from then
  // on never less than before.
  expect(["", "laid"]).toContain(seen[0]?.ground);
  expect(seen[0]?.page).toBe(0);
  expect(seen.map((frame) => frame.page)).toEqual(
    seen.map((frame) => frame.page).toSorted((a, b) => a - b),
  );
  expect(seen.at(-1)).toEqual({ ground: "gone", page: 1 });
});
