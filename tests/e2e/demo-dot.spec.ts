// The demo is the live app: its own controls float over the page, take no room in it, and fold into one
// dot in the page's side margin (ARCHITECTURE.md, "Demo mode"). Nothing may move, shrink, be reworded or
// make room because it is the demo.
import type { Page } from "@playwright/test";
import {
  applyInsets,
  atRest,
  ensureConfigured,
  expect,
  hydrated,
  isPhone,
  notNew,
  signIn,
  test,
} from "./support/helpers";

const PAGES = [
  "",
  "/tasks",
  "/tasks?tab=all",
  "/goals",
  "/routines",
  "/focus",
  "/settings",
  ...[
    "sky",
    "general",
    "notifications",
    "extension",
    "passcode",
    "new-passcode",
    "devices",
    "tokens",
    "connection",
    "kept",
    "data",
    "quotes",
    "about",
  ].map((name) => `/settings#${name}`),
  "/setup",
  "/lock",
  "/nowhere",
];
const sign = (page: Page) => page.getByRole("region", { name: "The demo" });
const dot = (page: Page) => page.getByRole("button", { name: "Open the demo's sign" });
const journeys = (page: Page) => page.getByRole("region", { name: "Journeys" });
const bar = (page: Page) => page.getByRole("region", { name: "The journey" });

/** The sign as it is found: open for as long as nobody has touched the page. */
const folded = (page: Page) =>
  page.addInitScript(() => sessionStorage.setItem("sp-demo-sign", "folded"));

async function open(page: Page, path: string): Promise<void> {
  // (Only another hash would not load anything.)
  await page.goto("about:blank");
  await page.goto(`/demo${path}`);
  await expect(page.locator("#sp-demo")).toBeAttached();
  // What is measured is measured in one go, so nothing has to have come to rest. But it has to be there.
  await expect(page.locator("[data-waiting]")).toHaveCount(0);
  await expect(page.locator("main")).toBeVisible();
  await atRest(page).catch(() => {});
}

/**
 * Where and how large everything of the app is, as it is and then without anything of the demo's: its
 * controls, its styles and what it writes on the page's root. In one go, so that nothing else can have
 * changed meanwhile.
 */
const withAndWithout = (page: Page, isStill = false) =>
  page.evaluate(async (isStill) => {
    // In Safari a movement goes on between two lines of a script: all of them are stopped first, and
    // those that begin meanwhile. (What is still being fetched can begin some more.)
    for (let still = isStill ? 5 : 0; still < 5;) {
      // (Asked to stop, one goes on until the next frame, and in Firefox a little longer.)
      const running = document
        .getAnimations()
        .filter((each) => each.playState === "running" || each.pending);
      for (const each of running) if (each.playState === "running") each.pause();
      await new Promise((done) => requestAnimationFrame(done));
      still = running.length > 0 ? 0 : still + 1;
    }
    // Firefox draws one that is stopped as it was a moment earlier once it looks at the styles again.
    for (const each of document.getAnimations()) each.currentTime = Number(each.currentTime);
    const ours = [...document.querySelectorAll<HTMLElement>("body *")].filter(
      (el) => !el.closest("[data-demo-tools], script, style, canvas, .sp-sky, .sp-universe"),
    );
    const look = () =>
      ours.map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        const { fontSize, padding, margin, visibility, display, opacity } = getComputedStyle(el);
        const name = `${el.tagName.toLowerCase()}.${el.getAttribute("class") ?? ""}`.slice(0, 80);
        const at = [x, y, width, height].map((n) => n.toFixed(1)).join(" ");
        return [name, at, fontSize, padding, margin, visibility, display, opacity].join(" | ");
      });
    const before = look();
    for (const sheet of [...document.styleSheets]) {
      const rules = (() => {
        try {
          return [...sheet.cssRules];
        } catch {
          return [];
        }
      })();
      if (rules.some((rule) => rule.cssText.includes(".demo-"))) sheet.disabled = true;
    }
    for (const { name } of [...document.documentElement.attributes])
      if (/demo|card/.test(name)) document.documentElement.removeAttribute(name);
    for (const el of document.querySelectorAll("[data-demo-tools]")) el.remove();
    const after = look();
    return {
      many: ours.length,
      moved: before.flatMap((was, i) => (was === after[i] ? [] : [`${was}  →  ${after[i]}`])),
    };
  }, isStill);

/** What of the app can be read or touched where the dot takes a finger. */
const underTheDot = (page: Page) =>
  page.evaluate(() => {
    const at = document.querySelector(".demo-dot")!.getBoundingClientRect();
    const found: string[] = [];
    /** What is left to see of a box in all that cuts it off. */
    const seen = (box: DOMRect, from: Element) => {
      let [left, top, right, foot] = [box.left, box.top, box.right, box.bottom];
      let isFixed = false;
      for (let el: Element | null = from; el && el !== document.body; el = el.parentElement) {
        const { overflowX, overflowY, position } = getComputedStyle(el);
        if (position === "fixed") isFixed = true;
        const cut = el.getBoundingClientRect();
        if (el !== from && overflowX !== "visible")
          [left, right] = [Math.max(left, cut.left), Math.min(right, cut.right)];
        if (el !== from && overflowY !== "visible")
          [top, foot] = [Math.max(top, cut.top), Math.min(foot, cut.bottom)];
      }
      return { left, top, right, foot, isFixed };
    };
    const look = (box: DOMRect, el: Element, what: string) => {
      const { left, top, right, foot, isFixed } = seen(box, el);
      if (right - left < 1 || foot - top < 1) return;
      if (right <= at.left + 0.5 || left >= at.right - 0.5) return;
      // What scrolls comes by it sooner or later; what stands still is under it or is not.
      if (isFixed && (foot <= at.top || top >= at.bottom)) return;
      found.push(`${what} (${[left, top, right, foot].map(Math.round).join(" ")})`);
    };
    const skip = "[data-demo-tools], script, style, .sr-only, [aria-hidden=true], [inert]";
    const shown = (el: Element) =>
      !el.closest(skip) && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const range = document.createRange();
    const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (words.nextNode()) {
      const text = words.currentNode as Text;
      if (!text.data.trim() || !shown(text.parentElement!)) continue;
      range.selectNodeContents(text);
      for (const box of range.getClientRects()) look(box, text.parentElement!, text.data.trim());
    }
    for (const el of document.querySelectorAll("button, a[href], input, textarea, [role=slider]"))
      if (shown(el))
        look(el.getBoundingClientRect(), el, `<${el.tagName}> ${el.ariaLabel ?? el.textContent}`);
    return found;
  });

test.beforeAll(({ request }) => ensureConfigured(request));
test.beforeEach(({ context }) => notNew(context));

test.describe("the page is the app's, to the pixel", () => {
  for (const how of ["as it is", "from the Home Screen"] as const)
    test(how, async ({ page }, info) => {
      test.skip(how !== "as it is" && !isPhone(info.project.name), "a phone held upright");
      test.setTimeout(6 * 60_000);
      if (how !== "as it is") await applyInsets(page, "installed");
      for (const path of PAGES) {
        // The sign is open the first time, and a dot from then on.
        await open(page, path);
        const { moved, many } = await withAndWithout(page);
        expect(moved, `${path || "/"}: moved by the demo`).toEqual([]);
        expect(many, path).toBeGreaterThan(5);
      }
    });

  test("with the sign folded, and with a journey's bar", async ({ page }) => {
    test.slow();
    await folded(page);
    for (const path of ["", "/tasks", "/settings", "/setup", "/lock"]) {
      await open(page, path);
      expect((await withAndWithout(page)).moved, path || "/").toEqual([]);
    }
    await open(page, "/tasks");
    await dot(page).click();
    await sign(page).getByRole("button", { name: "Journeys" }).click();
    await journeys(page).locator(".demo-journey").filter({ hasText: "A day of tasks" }).click();
    await expect(page.locator("html:not([data-card])")).toBeAttached({ timeout: 60_000 });
    await expect(bar(page)).toBeVisible();
    await bar(page).getByRole("button", { name: "Stand still" }).click();
    // (The journey stands still, and the page's clock with it.)
    expect((await withAndWithout(page, true)).moved, "with the bar").toEqual([]);
  });
});

test.describe("the dot", () => {
  for (const how of ["as it is", "from the Home Screen"] as const)
    test(`nothing is under it on any page, ${how}`, async ({ page }, info) => {
      test.skip(how !== "as it is" && !isPhone(info.project.name), "a phone held upright");
      test.setTimeout(6 * 60_000);
      if (how !== "as it is") await applyInsets(page, "installed");
      await folded(page);
      for (const path of PAGES) {
        await open(page, path);
        // (Deeper in Settings a page comes in from the side.)
        await expect.poll(() => underTheDot(page), { message: path || "/" }).toEqual([]);
      }
    });

  test("is in the page's margin, a little above the middle", async ({ page }, info) => {
    await folded(page);
    await open(page, "/tasks");
    const { width, height } = page.viewportSize()!;
    const { touch, seen, margin, side } = await page.evaluate(() => {
      const at = document.querySelector<HTMLElement>(".demo-dot")!;
      const { left, right, top, height, width } = at.getBoundingClientRect();
      const drawn = document.querySelector("#sp-demo rect")!.getBoundingClientRect();
      const style = getComputedStyle(document.documentElement);
      return {
        touch: { left, right, width, height, middle: top + height / 2 },
        seen: { width: drawn.width, right: drawn.right, middle: drawn.top + drawn.height / 2 },
        margin: parseFloat(getComputedStyle(document.querySelector("main")!).paddingRight),
        side: parseFloat(style.getPropertyValue("--sar")) || 0,
      };
    });
    expect(touch.height).toBe(72);
    expect(touch.middle).toBeCloseTo(height * 0.42, -0.5);
    expect(seen.middle).toBeCloseTo(touch.middle, 0);
    expect(touch.left).toBeGreaterThanOrEqual(width - margin - 0.5);
    if (side === 0) {
      expect(touch.right).toBe(width);
      expect(width - seen.right).toBeCloseTo(2, -0.5);
      expect(touch.width).toBe(Math.min(24, margin));
    }
    // As large as there is room for: 20 px in a margin of 24 or more, and 12 in a phone's, which is 20
    // wide, and 16 beside the cards of Settings.
    const room = isPhone(info.project.name) || side > 0 ? 12 : 20;
    expect(Math.abs(seen.width - room)).toBeLessThanOrEqual(1);
  });
});

test.describe("the sign", () => {
  test("folds at the first tap, which still does what it was meant to do", async ({ page }) => {
    await open(page, "/tasks");
    await expect(sign(page)).toBeVisible();
    const { x, y, width, height } = (await sign(page).boundingBox())!;
    const room = page.viewportSize()!;
    expect(height).toBe(44);
    expect(y + height / 2).toBeCloseTo(room.height * 0.42, -0.5);
    expect(room.width - x - width).toBeGreaterThanOrEqual(7.5);
    for (const name of ["Journeys", "Exit", "Collapse"])
      await expect(sign(page).getByRole("button", { name })).toBeVisible();
    await page
      .getByTestId("today-tab")
      .getByRole("checkbox", { name: /dentist/ })
      .click();
    await expect(sign(page)).toBeHidden();
    await expect(dot(page)).toBeVisible();
    await expect(page.locator(".sp-message")).toContainText("One task done.");
    // On the next page, and when it is loaded again.
    await page.getByRole("link", { name: "Goals" }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/demo\/goals$/);
    await expect(dot(page)).toBeVisible();
    await expect(sign(page)).toBeHidden();
    await page.goto("/demo/routines");
    await expect(dot(page)).toBeVisible();
    await expect(sign(page)).toBeHidden();
    // And it opens from the dot.
    await dot(page).click();
    await expect(sign(page)).toBeVisible();
    // (Sooner it would be the second press of a double one, which is for the dot: twice.ts.)
    await page.waitForTimeout(450);
    await sign(page).getByRole("button", { name: "Collapse" }).click();
    await expect(sign(page)).toBeHidden();
    // By the keyboard it opens and folds as well, which goes on where it was.
    await dot(page).focus();
    await page.keyboard.press("Enter");
    await expect(sign(page).getByRole("button", { name: "Journeys" })).toBeFocused();
    await sign(page).getByRole("button", { name: "Collapse" }).press("Enter");
    await expect(dot(page)).toBeFocused();
  });

  test("folds at the first letter typed, which is typed, and with Escape", async ({ page }) => {
    await open(page, "/tasks");
    const field = page.getByLabel("Task name").first();
    await field.focus();
    await expect(sign(page)).toBeVisible();
    await page.keyboard.type("Water");
    await expect(field).toHaveValue("Water");
    await expect(sign(page)).toBeHidden();
    // The dot leaves the cursor, and a phone's keyboard, where they are.
    await dot(page).click();
    await expect(sign(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sign(page)).toBeHidden();
  });

  test("with less motion it changes at once", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "/");
    const width = await sign(page)
      .getByRole("button", { name: "Collapse" })
      .evaluate(
        (key) =>
          new Promise<number>((done) => {
            (key as HTMLElement).click();
            const drawn = () => document.querySelector("#sp-demo rect")!.getBoundingClientRect();
            requestAnimationFrame(() => requestAnimationFrame(() => done(drawn().width)));
          }),
      );
    expect(width).toBeLessThanOrEqual(21);
  });

  test("where the passcode is asked for, it says it at the head of the screen until it is entered", async ({
    page,
  }) => {
    await folded(page);
    await open(page, "/lock");
    await expect(sign(page)).toContainText("Passcode 123456");
    expect((await sign(page).boundingBox())!.y).toBeLessThan(80);
    await expect(sign(page).getByRole("button", { name: "Collapse" })).toBeHidden();
    // A tap on the page does not fold it: it is needed.
    await page.getByRole("button", { name: "1", exact: true }).click();
    await expect(sign(page)).toContainText("Passcode 123456");
    await page.keyboard.type("23456", { delay: 40 });
    await expect(page).toHaveURL(/\/demo$/);
    await expect(sign(page)).toBeHidden();
    await expect(dot(page)).toBeVisible();
    // The passcode page asks for it as well, before a new one is chosen.
    await open(page, "/settings#new-passcode");
    await expect(sign(page)).toContainText("Passcode 123456");
  });

  test("the row in Settings is the app's, and opens it", async ({ page, context }) => {
    await signIn(context);
    const row = () =>
      page
        .getByText("Demo mode", { exact: true })
        .evaluate((el) => el.closest(".min-h-\\[62px\\]")!.outerHTML);
    await page.goto("/settings");
    await hydrated(page);
    const live = await row();
    await folded(page);
    await open(page, "/settings");
    expect(await row()).toBe(live);
    await page.getByRole("button", { name: "Open", exact: true }).click();
    await expect(sign(page)).toBeVisible();
    await expect(page).toHaveURL(/\/demo\/settings$/);
  });
});

test.describe("the journeys", () => {
  test("their list covers the page, has a Close of its own, and closes to the dot", async ({
    page,
  }) => {
    await open(page, "/tasks");
    await sign(page).getByRole("button", { name: "Journeys" }).click();
    const list = journeys(page);
    await expect(list).toBeVisible();
    await expect(sign(page)).toBeHidden();
    await expect
      .poll(async () => {
        const { x, y, width, height } = (await list.boundingBox())!;
        return [x, y, width, height].map(Math.round);
      })
      .toEqual([0, 0, page.viewportSize()!.width, page.viewportSize()!.height]);
    await expect(page.getByTestId("today-tab")).toBeHidden();
    await list.getByRole("button", { name: "Close" }).click();
    await expect(list).toBeHidden();
    await expect(page.getByTestId("today-tab")).toBeVisible();
    await expect(dot(page)).toBeVisible();
    await expect(sign(page)).toBeHidden();
  });

  test("the bar folds into the same dot, and stays as it is from page to page", async ({
    page,
  }) => {
    test.slow();
    await folded(page);
    await open(page, "/tasks");
    const drawn = () =>
      page.evaluate(() => {
        const { x, y, width, height } = document
          .querySelector("#sp-demo rect")!
          .getBoundingClientRect();
        return [x, y, width, height].map(Math.round);
      });
    const before = await drawn();
    const touched = await dot(page).boundingBox();
    await dot(page).click();
    await sign(page).getByRole("button", { name: "Journeys" }).click();
    await journeys(page).locator(".demo-journey").filter({ hasText: "A day of tasks" }).click();
    await expect(page.locator("html:not([data-card])")).toBeAttached({ timeout: 60_000 });
    await bar(page).getByRole("button", { name: "Collapse" }).click();
    await expect.poll(drawn).toEqual(before);
    const ring = bar(page).getByRole("button", { name: "Open the bar" });
    expect(await ring.boundingBox()).toEqual(touched);
    // How far it is goes round in it.
    expect(await bar(page).locator(".line path[d]").count()).toBeGreaterThan(3);
    await page.reload();
    await expect(ring).toBeVisible();
    await expect.poll(drawn).toEqual(before);
    await ring.click();
    // Stopped, there is the dot, and not the sign.
    await bar(page).getByRole("button", { name: "Stop the journey" }).click();
    await expect(dot(page)).toBeVisible();
    await expect(sign(page)).toBeHidden();
  });
});

test("it is dark from the first frame to the last, however the viewer's device is set", async ({
  page,
  context,
}) => {
  test.slow();
  await signIn(context);
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.addInitScript(() => {
      const light = () => {
        const bright = (color: string) => {
          const [r = 0, g = 0, b = 0, a = 1] = (color.match(/[\d.]+/g) ?? []).map(Number);
          return a * (0.2126 * r + 0.7152 * g + 0.0722 * b) > 90;
        };
        const found = [document.documentElement, document.body]
          .filter(Boolean)
          .map((el) => getComputedStyle(el))
          .find((at) => bright(at.backgroundColor) || at.colorScheme !== "dark");
        const points = [0.1, 0.5, 0.9].flatMap((x) => [0.1, 0.5, 0.9].map((y) => [x, y] as const));
        const over = points.filter(([x, y]) => {
          for (const el of document.elementsFromPoint(innerWidth * x, innerHeight * y)) {
            const { backgroundColor } = getComputedStyle(el);
            const box = el.getBoundingClientRect();
            if (
              box.width > innerWidth / 2 &&
              box.height > innerHeight / 3 &&
              bright(backgroundColor)
            )
              return true;
          }
          return false;
        });
        const frames = Number(sessionStorage.getItem("frames") ?? 0) + 1;
        sessionStorage.setItem("frames", String(frames));
        if (found || over.length)
          sessionStorage.setItem(
            "light-frame",
            `${location.pathname} ${Math.round(performance.now())} ms ${found?.backgroundColor}`,
          );
        requestAnimationFrame(light);
      };
      requestAnimationFrame(light);
    });
    // In from the owner's Settings: a page load. Then a journey, which begins on another page.
    await page.goto("/settings");
    await hydrated(page);
    await page.getByRole("button", { name: "Open", exact: true }).click();
    await expect(page).toHaveURL(/\/demo$/);
    await sign(page).getByRole("button", { name: "Journeys" }).click();
    await journeys(page).locator(".demo-journey").filter({ hasText: "Opening the app" }).click();
    await expect(page.locator("html[data-card]")).toBeAttached();
    await expect(page.locator("html:not([data-card])")).toBeAttached({ timeout: 60_000 });
    await expect(bar(page)).toBeVisible();
    await bar(page).getByRole("button", { name: "Stop the journey" }).click();
    await page.reload();
    await expect(dot(page)).toBeVisible();
    const { frames, light } = await page.evaluate(() => ({
      frames: Number(sessionStorage.getItem("frames")),
      light: sessionStorage.getItem("light-frame"),
    }));
    expect(light, colorScheme).toBeNull();
    expect(frames).toBeGreaterThan(20);
    await dot(page).click();
    await sign(page).getByRole("button", { name: "Exit" }).click();
    await page.waitForURL((at) => !at.pathname.startsWith("/demo"));
  }
});
