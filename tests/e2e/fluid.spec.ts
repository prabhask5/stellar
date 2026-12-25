// What makes the app fluid on a real screen, and is easy to lose without noticing: things that
// move are pictures the graphics card moves by itself, painted once; and what is frosted is
// frosted by the sky, for all cards together. No stopwatch here: a machine without a graphics
// card is slow whatever the page does. What is asked is what the page asks of the browser.
import type { Page } from "@playwright/test";
import {
  arrived,
  ensureConfigured,
  expect,
  isPhone,
  ownerId,
  signIn,
  sql,
  test,
  wipeData,
} from "./support/helpers";
import { galaxyReady, state } from "./support/sky";

/** These need neither layout nor paint while they change. */
const FREE = ["transform", "opacity", "filter", "translate", "scale", "rotate"];
/** A few pixels of text or line, each on its own small layer: not worth a trick. */
const SMALL = /^(color|strokeDashoffset|strokeDasharray)$/;

/** From here on, every property that anything on the page animates, with what it is on. */
async function watchAnimations(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen = new Set<string>();
    Object.assign(window, { animated: seen });
    const about = new Set(["offset", "computedOffset", "easing", "composite"]);
    const look = () => {
      for (const a of document.getAnimations()) {
        const effect = a.effect as KeyframeEffect | null;
        const on = effect?.target;
        if (!effect || !on) continue;
        for (const frame of effect.getKeyframes())
          for (const name of Object.keys(frame))
            if (!about.has(name)) {
              const what = on.getAttribute("class")?.split(" ").slice(0, 2).join(".") ?? on.tagName;
              seen.add(`${name} on ${what}${effect.pseudoElement ?? ""}`);
            }
      }
      requestAnimationFrame(look);
    };
    look();
  });
}

const animated = (page: Page) =>
  page.evaluate(() => {
    const { animated: seen } = window as unknown as { animated: Set<string> };
    const out = [...seen];
    seen.clear();
    return out;
  });

test.describe("fluid", () => {
  test.beforeAll(async ({ request }) => {
    await ensureConfigured(request);
  });
  test.beforeEach(async ({ context }) => {
    await wipeData();
    const owner = `'${await ownerId()}'`;
    await sql(`update sp_settings set quality_tier = 'balanced'`);
    await sql(
      `insert into sp_tasks (user_id, name, due_date) select ${owner}, 'Row ' || g, sp__today(${owner}) from generate_series(1, 12) g`,
    );
    await signIn(context);
  });

  test("a page arrives without a layout or a repaint of what moves", async ({ page }, info) => {
    await watchAnimations(page);
    await page.goto("/");
    await arrived(page);
    const nav = page.locator("nav[aria-label='Main']").filter({ visible: true });
    const names = isPhone(info.project.name) ? ["Goals", "Tasks"] : ["Goals", "Routines", "Tasks"];
    // Once round first: light that spreads over a page as its data comes in is another matter.
    for (const name of names) {
      await nav.getByRole("link", { name }).click();
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
      await arrived(page);
    }
    for (const name of names) {
      await animated(page);
      await nav.getByRole("link", { name }).click();
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
      await arrived(page);
      const all = await animated(page);
      expect(
        all.some((a) => a.startsWith("transform")),
        `${name} moves`,
      ).toBe(true);
      const costly = all.filter((a) => {
        const property = a.split(" ")[0]!;
        return !FREE.includes(property) && !SMALL.test(property);
      });
      expect(costly, name).toEqual([]);
      // The layers it needed for that are given back.
      await expect(page.locator("[data-moving]")).toHaveCount(0);
    }
  });

  test("the sky frosts the glass, and no card has a mask or a blur of its own", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto("/tasks");
    // It frosts once it is there and moves, which takes a while where it is drawn in software.
    await galaxyReady(page);
    await expect.poll(() => state(page), { timeout: 30_000 }).toBe("live");
    await expect(page.locator("html")).toHaveAttribute("data-frost", /.*/, { timeout: 30_000 });
    await arrived(page);
    const look = await page.evaluate(() =>
      [...document.querySelectorAll(".sp-app .glass, .sp-side")].map((el) => {
        const [own, rim] = [getComputedStyle(el), getComputedStyle(el, "::before")];
        return [own.backdropFilter, own.maskImage, rim.maskImage].map((v) => v || "none").join();
      }),
    );
    expect(look.length).toBeGreaterThan(1);
    expect(new Set(look)).toEqual(new Set(["none,none,none"]));
  });
});
