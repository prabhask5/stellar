// What the owner found on his own iPhone, in the app from the Home Screen: a blurred top, edges
// that did not follow their cards, a jump instead of a scroll, words cut off, sheets that came
// out of buttons. Each of them is looked at here, in every engine that has it.
import type { Page } from "@playwright/test";
import {
  applyInsets,
  arrived,
  ensureConfigured,
  enterPin,
  expect,
  hydrated,
  isPhone,
  isWebKit,
  test,
} from "./support/helpers";
import { atRest } from "./support/invariants";

const PAGES = ["", "/tasks", "/goals", "/routines", "/focus", "/settings"];
/** `sp-insets-installed`: the status bar, and what iOS blurs below it. */
const EDGE = 62 + 28;

test.describe("iPhone feel", () => {
  test.beforeAll(async ({ request }) => {
    await ensureConfigured(request);
  });
  test.beforeEach(async ({ context, baseURL }) => {
    await context.addCookies([{ name: "sp-demo", value: "1", url: baseURL! }]);
  });

  test("nothing to read is under the blur at the top of the installed app", async ({
    page,
  }, info) => {
    test.skip(!isPhone(info.project.name), "a phone held upright");
    await applyInsets(page, "installed");
    const highest = () =>
      page.evaluate(() => {
        const range = document.createRange();
        let top = Infinity;
        const words = document.createTreeWalker(
          document.querySelector("main")!,
          NodeFilter.SHOW_TEXT,
        );
        while (words.nextNode()) {
          const node = words.currentNode as Text;
          if (!node.data.trim() || node.parentElement!.closest(".sr-only")) continue;
          range.selectNodeContents(node);
          const r = range.getBoundingClientRect();
          if (r.width > 0) top = Math.min(top, r.top);
        }
        for (const el of document.querySelectorAll("main button, main a[href]")) {
          const r = el.getBoundingClientRect();
          if (r.width > 1) top = Math.min(top, r.top);
        }
        return top;
      });
    for (const path of [...PAGES, "/lock"]) {
      await page.goto(`/demo${path}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      if (path === "/lock") await atRest(page);
      else await arrived(page);
      // The box of a line begins a few pixels above its letters.
      expect(await highest(), path).toBeGreaterThanOrEqual(EDGE - 4);
    }
    await page.goto("/demo/settings");
    await arrived(page);
    await page.evaluate(() => window.scrollTo(0, 600));
    const small = page.getByTestId("compact-title");
    await expect(small).toHaveAttribute("data-shown", "true");
    const line = (await small.locator("span").boundingBox())!;
    // The letters of a line of 17px in the middle of its box.
    expect(line.y + line.height / 2 - 6).toBeGreaterThanOrEqual(EDGE - 3);
  });

  test("the edge of every pane follows its own corners and its own light", async ({ page }) => {
    for (const path of PAGES) {
      await page.goto(`/demo${path}`);
      await arrived(page);
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const wrong: string[] = [];
              const panes = [...document.querySelectorAll<HTMLElement>("main .glass")].filter(
                (el) => {
                  const r = el.getBoundingClientRect();
                  return r.width > 0 && r.top < innerHeight && r.bottom > 0;
                },
              );
              for (const el of panes) {
                const rim = getComputedStyle(el, "::before");
                const at = (name: string) => Math.round(parseFloat(rim.getPropertyValue(name)));
                const r = el.getBoundingClientRect();
                const round = Math.min(
                  parseFloat(getComputedStyle(el).borderTopLeftRadius),
                  r.width / 2,
                  r.height / 2,
                );
                if (
                  Math.abs(at("--gr") - round) > 1 ||
                  Math.abs(at("--gw") - el.offsetWidth) > 2 ||
                  Math.abs(at("--gh") - el.offsetHeight) > 2
                )
                  wrong.push(
                    `${el.className.slice(0, 60)}: ${at("--gr")} round and ${at("--gw")}×${at("--gh")}, not ${round} and ${Math.round(r.width)}×${Math.round(r.height)}`,
                  );
              }
              return panes.length ? wrong : ["no glass on this page"];
            }),
          { message: path || "/", timeout: 15_000 },
        )
        .toEqual([]);
    }
  });

  test("a section is gone to smoothly, and its heading lands clear of the bar", async ({
    page,
  }, info) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    if (isPhone(info.project.name)) await applyInsets(page, "installed");
    await page.goto("/demo/settings");
    await hydrated(page);
    await arrived(page);
    const nav = page.getByRole("navigation", { name: "Settings sections" });
    // They are the first thing on the page.
    const first = (await nav.boundingBox())!.y;
    expect(first).toBeLessThan(
      (await page.getByRole("heading", { level: 2 }).first().boundingBox())!.y,
    );
    const seen = await nav.getByRole("link", { name: "Connection" }).evaluate(
      (link: HTMLElement) =>
        new Promise<number[]>((resolve) => {
          const at: number[] = [];
          link.click();
          let still = 0;
          const look = () => {
            const y = Math.round(scrollY);
            still = y > 0 && y === at.at(-1) ? still + 1 : 0;
            at.push(y);
            if (still < 12) requestAnimationFrame(look);
            else resolve(at);
          };
          requestAnimationFrame(look);
        }),
    );
    const end = seen.at(-1)!;
    expect(
      new Set(seen.filter((y) => y > 0 && y < end)).size,
      `stops on the way: ${[...new Set(seen)].join(" ")}`,
    ).toBeGreaterThan(isWebKit(info.project.name) ? 1 : 3);
    const heading = (await page
      .getByRole("heading", { name: "Connection", level: 2 })
      .boundingBox())!;
    const bar = await page.getByTestId("compact-title").boundingBox();
    expect(heading.y).toBeGreaterThanOrEqual((bar ? bar.y + bar.height : 0) + 8);
    expect(heading.y).toBeLessThan((bar ? bar.y + bar.height : 0) + 60);
    await expect(page).toHaveURL(/#connection$/);
  });

  test("the crosses beside the devices stand under one another", async ({ page }) => {
    await page.goto("/demo/settings");
    const list = page.getByTestId("devices");
    await expect(list.getByRole("button")).toHaveCount(2);
    const lefts = await list
      .getByRole("button")
      .evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().left)));
    expect(new Set(lefts).size).toBe(1);
  });

  test("the ring of the Routines icon is round its planet when it has turned", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/demo/routines");
    await hydrated(page);
    await arrived(page);
    const off = () =>
      page.evaluate(() => {
        const icon = [...document.querySelectorAll('nav [data-icon="routines"]')].find(
          (el) => el.getClientRects().length > 0,
        )!;
        const middle = (el: Element) => {
          const r = el.getBoundingClientRect();
          return [r.left + r.width / 2, r.top + r.height / 2];
        };
        const [a, b] = [
          middle(icon.querySelector("circle")!),
          middle(icon.querySelector("ellipse")!),
        ];
        return Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!);
      });
    await expect.poll(off).toBeLessThan(0.6);
  });

  test("a sheet comes up from below the screen, as wide as it stays", async ({ page }, info) => {
    test.skip(!isPhone(info.project.name), "on wider screens it grows out of what was pressed");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/demo/tasks?tab=lists");
    await hydrated(page);
    await arrived(page);
    const way = await page
      .getByTestId("list-card")
      .first()
      .getByRole("button", { name: /^Open/ })
      .evaluate(
        (el: HTMLElement) =>
          new Promise<{ top: number; width: number; height: number }[]>((resolve) => {
            const seen: { top: number; width: number; height: number }[] = [];
            const began = performance.now();
            el.click();
            const look = () => {
              const sheet = document.querySelector("[role=dialog]");
              if (sheet) {
                const { top, width, height } = sheet.getBoundingClientRect();
                seen.push({ top, width: Math.round(width), height: Math.round(height) });
              }
              const rests = sheet?.getAnimations().every((a) => a.playState !== "running");
              if ((sheet && rests) || performance.now() - began > 4000) resolve(seen);
              else requestAnimationFrame(look);
            };
            look();
          }),
      );
    expect(new Set(way.map((s) => s.width)).size, "it changes its width").toBe(1);
    const tops = way.map((s) => s.top);
    expect(
      [...tops].sort((a, b) => b - a),
      "it only goes up",
    ).toEqual(tops);
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("a sheet stays above the keyboard and below the top of the screen", async ({
    page,
  }, info) => {
    test.skip(!isPhone(info.project.name), "a keyboard on the screen");
    const keyboard = (height: number) =>
      page.evaluate((h) => {
        document.documentElement.style.setProperty("--kb", `${h}px`);
        window.dispatchEvent(new Event("sp-keyboard"));
      }, height);
    await page.goto("/demo/goals");
    await hydrated(page);
    await page.getByRole("button", { name: "New goal list" }).click();
    const sheet = page.getByRole("dialog");
    await atRest(page);
    const before = (await sheet.boundingBox())!;
    const screen = page.viewportSize()!.height;
    for (const height of [260, 420]) {
      await keyboard(height);
      await atRest(page);
      const box = (await sheet.boundingBox())!;
      const above = await sheet.evaluate(
        (el) => el.getBoundingClientRect().bottom - parseFloat(getComputedStyle(el).paddingBottom),
      );
      expect(above, "what is in it ends above the keyboard").toBeLessThanOrEqual(
        screen - height + 1,
      );
      expect(box.y).toBeGreaterThanOrEqual(0);
    }
    await keyboard(0);
    await atRest(page);
    expect((await sheet.boundingBox())!.y).toBeCloseTo(before.y, 0);
  });

  /** The app opens with nothing here yet, and no answer until it is told to. */
  const waitingFor = (page: Page, world: object) =>
    page.addInitScript(
      (w) => sessionStorage.setItem("sp-demo-boot", JSON.stringify({ world: w })),
      world,
    );

  test("while a page waits, every card shows what it will hold, and no shape lies on another", async ({
    page,
  }) => {
    await waitingFor(page, { tables: "coming" });
    for (const path of ["", "/tasks", "/tasks?tab=lists", "/goals", "/routines", "/focus"]) {
      await page.goto(`/demo${path}`);
      await expect(page.locator(".sp-dust").first()).toBeAttached();
      const wrong = await page.evaluate(() => {
        const out: string[] = [];
        for (const card of document.querySelectorAll<HTMLElement>("main .glass")) {
          const ink = card.querySelector(".sp-ink");
          if (!ink || !card.getClientRects().length) continue;
          const name = (card.textContent ?? "").trim().slice(0, 30);
          const dust = card.querySelector<HTMLElement>(".sp-dust > i");
          if (!dust) {
            out.push(`${name}: blank`);
            continue;
          }
          const svg = decodeURIComponent(dust.style.getPropertyValue("--m"));
          const rects = [
            ...svg.matchAll(/x='([\d.-]+)' y='([\d.-]+)' width='([\d.]+)' height='([\d.]+)'/g),
          ].map((m) => m.slice(1).map(Number));
          if (!rects.length) out.push(`${name}: nothing in it`);
          rects.forEach(([x, y, w, h], i) => {
            if (
              x! < -1 ||
              y! < -1 ||
              x! + w! > card.offsetWidth + 1 ||
              y! + h! > card.offsetHeight + 1
            )
              out.push(`${name}: a shape leaves the card`);
            for (const [x2, y2, w2, h2] of rects.slice(i + 1)) {
              const both =
                Math.max(0, Math.min(x! + w!, x2! + w2!) - Math.max(x!, x2!)) *
                Math.max(0, Math.min(y! + h!, y2! + h2!) - Math.max(y!, y2!));
              if (both > 0.2 * Math.min(w! * h!, w2! * h2!))
                out.push(`${name}: two shapes in one place`);
            }
          });
          // What is lit up when the data comes is all of it: nothing hangs over the edge.
          const box = ink.getBoundingClientRect();
          for (const el of ink.querySelectorAll("svg, span")) {
            const r = el.getBoundingClientRect();
            if (
              r.width &&
              !el.closest(".sr-only") &&
              (r.right > box.right + 2 || r.top < box.top - 2)
            )
              out.push(`${name}: ${el.tagName} is outside of what is lit`);
          }
        }
        return [...new Set(out)];
      });
      expect(wrong, path || "/").toEqual([]);
    }
  });

  test("the card that says the server is silent only comes up, in the middle", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await waitingFor(page, { tables: "lost" });
    await page.goto("/demo/tasks");
    const card = page.getByTestId("data-failed");
    await card.waitFor({ state: "attached", timeout: 40_000 });
    const lefts = await card.evaluate(
      (el) =>
        new Promise<number[]>((resolve) => {
          const seen: number[] = [];
          const look = () => {
            seen.push(Math.round(el.getBoundingClientRect().left));
            if (seen.length < 12) requestAnimationFrame(look);
            else resolve(seen);
          };
          look();
        }),
    );
    expect(new Set(lefts).size, lefts.join(" ")).toBe(1);
    // It stays while it tries again: the same card, not a new one every few seconds.
    await card.evaluate((el) => el.setAttribute("data-same", ""));
    await card.getByRole("button", { name: "Try now" }).click();
    await expect(card.getByRole("button", { name: "Try now" })).toBeDisabled();
    await expect(card.getByRole("button", { name: "Try now" })).toBeEnabled();
    await expect(card).toHaveAttribute("data-same", "");
  });

  test("the PIN is sent by its last digit, and nothing of the page before is left in the sky", async ({
    page,
  }, info) => {
    test.setTimeout(90_000);
    await page.addInitScript(() => {
      const told: number[] = ((window as unknown as { panes: number[] }).panes = []);
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: []) {
        const m = message as { type?: string; panes?: Float32Array };
        if (m?.type === "panes") told.push(m.panes!.length / 7);
        return post.call(this, message, ...rest);
      } as typeof post;
    });
    await page.goto("/demo/tasks");
    await hydrated(page);
    await arrived(page);
    await page.locator('.sp-universe[data-ready="true"]').waitFor({ timeout: 30_000 });
    await page.getByRole("button", { name: "Show me" }).click();
    await page.locator('[data-scene-id="lock"]').click();
    await expect(page.getByText("Enter your PIN")).toBeVisible();
    // One that was never told of any has none, either.
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { panes: number[] }).panes.at(-1) ?? 0))
      .toBe(0);
    await page.getByText("Enter your PIN").click();
    await enterPin(page, "123456", info.project.name);
    await expect(page.getByTestId("lock-card")).toHaveCount(0);
  });

  test("what can be undone waits behind a sheet, and is there again after it", async ({ page }) => {
    await page.goto("/demo/tasks");
    await hydrated(page);
    await arrived(page);
    await page.getByRole("button", { name: "Move all to today" }).click();
    const toasts = page.locator("[data-toasts]");
    await expect(toasts.getByRole("button", { name: "Undo" })).toBeVisible();
    await page.getByRole("button", { name: /^Edit Call the dentist/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(toasts).toHaveCSS("opacity", "0");
    // Longer than it would have been there.
    await page.waitForTimeout(5500);
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(toasts).toHaveCSS("opacity", "1");
    await toasts.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("Overdue")).toBeVisible();
  });

  const LONG =
    "Ask the insurance company whether the new policy covers the bike when it is parked outside overnight in another town";

  test("a dialog is in the middle of the window, over the sidebar as well", async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "desktop", "a window with a sidebar");
    await page.goto("/demo/tasks");
    await hydrated(page);
    await arrived(page);
    await page.getByRole("button", { name: /^Edit Call the dentist/ }).click();
    const middle = async () => {
      const box = await page.getByRole("dialog").boundingBox();
      return box && Math.round(box.x + box.width / 2);
    };
    await expect.poll(middle).toBe(page.viewportSize()!.width / 2);
  });

  async function addLong(page: Page) {
    await page.goto("/demo/tasks");
    await hydrated(page);
    await page.getByPlaceholder("Add a task…").fill(LONG);
    await page.getByPlaceholder("Add a task…").press("Enter");
    const name = page.locator(`[data-task="${LONG}"] .truncate`).first();
    await name.scrollIntoViewIfNeeded();
    await arrived(page);
    // Holding is listened for a moment after the page is there, and a page that moves ends it.
    await expect(page.locator('html[data-touch-feel="on"]')).toBeAttached();
    await page.evaluate(
      () =>
        new Promise<void>((rest) => {
          let was = NaN;
          let frames = 0;
          const look = () => {
            frames = window.scrollY === was ? frames + 1 : 0;
            was = window.scrollY;
            if (frames >= 10) rest();
            else requestAnimationFrame(look);
          };
          look();
        }),
    );
    return name;
  }

  test("a name that is cut off shows in full under the mouse", async ({ page }, info) => {
    test.skip(isPhone(info.project.name) || /iphone/.test(info.project.name), "a mouse");
    // Narrow enough that it does not fit.
    await page.setViewportSize({ width: 820, height: 800 });
    const name = await addLong(page);
    await name.hover();
    const tip = page.getByTestId("tip");
    await expect(tip).toHaveText(LONG);
    const box = (await tip.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(820);
    await page.mouse.move(5, 5);
    await expect(tip).toHaveCount(0);
  });

  test("a name that is cut off shows in full while it is held, and that is no tap", async ({
    page,
  }, info) => {
    test.skip(!isPhone(info.project.name), "a finger");
    const name = await addLong(page);
    const finger = (kind: string) =>
      name.evaluate((el, type) => {
        const r = el.getBoundingClientRect();
        const at = { clientX: r.left + 30, clientY: r.top + r.height / 2 };
        el.dispatchEvent(
          type === "click"
            ? new MouseEvent(type, { bubbles: true, cancelable: true, ...at })
            : new PointerEvent(type, { bubbles: true, pointerType: "touch", ...at }),
        );
      }, kind);
    await finger("pointerdown");
    const tip = page.getByTestId("tip");
    await expect(tip).toHaveText(LONG);
    await finger("pointerup");
    await finger("click");
    await expect(tip).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // The next tap is one again.
    await finger("pointerdown");
    await finger("pointerup");
    await finger("click");
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(tip).toHaveCount(0);
  });

  test("the app's own words are never cut off", async ({ page }, info) => {
    const cut = () =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("main *, nav *")]
          .filter((el) => {
            const css = getComputedStyle(el);
            return (
              el.getClientRects().length > 0 &&
              el.textContent!.trim() &&
              css.textOverflow === "ellipsis" &&
              css.overflowX !== "visible" &&
              el.scrollWidth > el.clientWidth
            );
          })
          .map((el) => el.textContent!.trim()),
      );
    const widths = isPhone(info.project.name) ? [320, 375, 402] : [768, 1024, 1280];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 });
      for (const path of [...PAGES, "/tasks?tab=lists", "/tasks?tab=all"]) {
        await page.goto(`/demo${path}`);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        if (path === "/settings") await expect(page.getByText("Clocks agree")).toBeAttached();
        const mine = (await cut()).filter((text) => !YOURS.test(text));
        expect(mine, `${path || "/"} at ${width}px`).toEqual([]);
      }
    }
  });
});

/** What is the owner's own: names and notes in the sample data, which may be of any length. */
const YOURS =
  /Reply to|Three outcomes|Review pull|Renew|Call the|Plan the|Book flights|Dinner|Drink water|Thesis|birthday|marathon|Stellar Focus in/;
