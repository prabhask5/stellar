// Flows found by hand testing, exercised the way a person does them: with animations
// on, by clicking through, and then checking that the app is still usable afterwards.
// Every test here is a bug that reached a human once. Screen-wide rules that apply
// everywhere live in invariants.ts and run after every test in the suite.
import type { Page } from "@playwright/test";
import {
  atRest,
  ensureConfigured,
  expect,
  hydrated,
  isPhone,
  isTouch,
  listsInTab,
  signIn,
  sql,
  swipe,
  test,
  wipeData,
} from "./support/helpers";
import { expectInvariants, expectStillResponsive } from "./support/invariants";

const OWNER = "(select id from auth.users where email = 'owner@stellar.local')";

/** Everything the page throws while a test runs; an uncaught error is a failure. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => {
    // WebKit reports prefetches cancelled by a navigation as errors; they are not ours.
    if (!/access control checks|Load failed/.test(String(e))) errors.push(String(e).slice(0, 200));
  });
  return errors;
}

test.describe("ux flows", () => {
  test.beforeAll(async ({ request }) => {
    await ensureConfigured(request);
  });
  test.beforeEach(async ({ context }) => {
    await wipeData();
    await signIn(context);
  });

  test("opening and leaving a task list leaves the app usable", async ({ page }, info) => {
    const errors = watchErrors(page);
    await sql(
      `with l as (insert into sp_task_lists (user_id, name, emoji) values (${OWNER}, 'Groceries', '🛒') returning id)
       insert into sp_tasks (user_id, name, list_id) select ${OWNER}, 'Milk', id from l`,
    );
    await page.goto("/tasks");
    await hydrated(page);
    if (listsInTab(info.project.name))
      await page.getByRole("radio", { name: "Lists", exact: true }).click();
    const lists = page.getByTestId("task-lists").filter({ visible: true });

    for (let round = 0; round < 2; round++) {
      await lists
        .getByRole("button", { name: /Groceries/ })
        .first()
        .click();
      await expect(page.getByTestId("list-detail")).toBeVisible();
      await expect(page.getByTestId("list-detail")).toContainText("Milk");
      await expect(page).toHaveURL(/list=/);
      await expectStillResponsive(page);
      await expectInvariants(page, "an open task list");

      await page
        .getByRole("dialog", { name: "Groceries" })
        .getByRole("button", { name: "Close" })
        .click();
      await expect(page.getByTestId("list-detail")).toHaveCount(0);
      await expect(page).not.toHaveURL(/list=/);
      await expect(lists.getByRole("button", { name: /Groceries/ }).first()).toBeVisible();
      await expectStillResponsive(page);
      await expectInvariants(page, "the task lists after going back");
    }
    // Still a working app: another screen opens.
    await page.goto("/goals");
    await expect(page.getByRole("heading", { name: "Goals", level: 1 })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("opening and leaving a goal list leaves the app usable", async ({ page }) => {
    const errors = watchErrors(page);
    await sql(
      `with l as (insert into sp_goal_lists (user_id, name, emoji) values (${OWNER}, 'Health', '💪') returning id)
       insert into sp_goals (user_id, list_id, name, type) select ${OWNER}, id, 'Stretch', 'todo' from l`,
    );
    await page.goto("/goals");
    for (let round = 0; round < 2; round++) {
      await page.getByRole("button", { name: /^Open Health/ }).click();
      await expect(page.getByTestId("goal-list-detail")).toBeVisible();
      await expect(page.getByTestId("goal-list-detail")).toContainText("Stretch");
      await expectStillResponsive(page);
      await expectInvariants(page, "an open goal list");

      await page
        .getByRole("dialog", { name: "Health" })
        .getByRole("button", { name: "Close" })
        .click();
      await expect(page.getByTestId("goal-list-detail")).toHaveCount(0);
      await expect(page.getByRole("button", { name: /^Open Health/ })).toBeVisible();
      await expectStillResponsive(page);
      await expectInvariants(page, "the goal lists after going back");
    }
    expect(errors).toEqual([]);
  });

  test("a sheet is solid, arrives quickly, and holds one scrollbar", async ({
    page,
    browserName,
  }) => {
    await page.goto("/goals");
    // The sheet's code is fetched when the browser is idle after load; a person clicks later
    // than that, so let it arrive and time the animation itself.
    await page.waitForTimeout(3000);
    // Timed inside the page, frame by frame: from the click to the sheet being there, and
    // to it standing still.
    const sheet = page.getByRole("dialog");
    type Timing = { down: number; shown: number; rest: number };
    const openAndTime = async (): Promise<{ shown: number; rest: number }> => {
      await page.evaluate(() => {
        const w = window as unknown as { __sheet?: { down: number; shown: number; rest: number } };
        w.__sheet = undefined;
        addEventListener(
          "pointerdown",
          () => {
            const t = { down: performance.now(), shown: 0, rest: 0 };
            w.__sheet = t;
            let last = "";
            let still = 0;
            const tick = () => {
              const el = document.querySelector('[role="dialog"]');
              const r = el?.getBoundingClientRect();
              if (el && !t.shown) t.shown = performance.now();
              const now = r
                ? `${r.top.toFixed(1)}:${r.height.toFixed(1)}:${getComputedStyle(el!).opacity}`
                : "";
              still = now && now === last ? still + 1 : 0;
              last = now;
              if (still >= 3) t.rest = performance.now();
              else requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          },
          { once: true, capture: true },
        );
      });
      await page.getByRole("button", { name: "New goal list" }).click();
      await expect(sheet).toBeVisible();
      const timing = await page.waitForFunction(() => {
        const t = (window as unknown as { __sheet?: { down: number; shown: number; rest: number } })
          .__sheet;
        return t && t.rest
          ? { shown: Math.round(t.shown - t.down), rest: Math.round(t.rest - t.down) }
          : null;
      });
      return (await timing.jsonValue()) as Omit<Timing, "down">;
    };
    // Three opens, judged by the fastest. What this guards against is a delay built into
    // opening (it was 530 ms in Chromium and 720–920 ms in WebKit), which is there every
    // time; one slow sample only says the machine was busy for a moment.
    const samples: { shown: number; rest: number }[] = [];
    for (let i = 0; i < 3; i++) {
      if (i > 0) {
        await page.keyboard.press("Escape");
        await expect(sheet).toBeHidden();
      }
      samples.push(await openAndTime());
    }
    const fastest = (key: "shown" | "rest") => Math.min(...samples.map((s) => s[key]));
    const all = JSON.stringify(samples);
    if ((browserName === "firefox" || browserName === "webkit") && process.platform === "linux") {
      // Firefox and WebKit on Linux paint in software: Firefox's two frames of the dimmed
      // backdrop take about half a second each (measured), and WebKit's fastest time to rest
      // on CI runners was 725 to 865 ms with the app unchanged (2026-12-16), as slow as the
      // delay this guards against, so the time to rest says nothing about the app there.
      // The delay kept the sheet out of the page for 300 ms or more; here it is in the page
      // by the next frame (WebKit: 80 to 217 ms in the same runs).
      expect(
        fastest("shown"),
        `milliseconds from click to a sheet in the page, of ${all}`,
      ).toBeLessThan(200);
    } else {
      // It is on the page within a few frames, and then comes in for about half
      // a second, the last third of which is a pixel or two. Playwright's WebKit paints at half
      // the frame rate, so it gets a wider budget.
      expect(fastest("shown"), `milliseconds from click to a sheet, of ${all}`).toBeLessThan(120);
      expect(fastest("rest"), `milliseconds from click to a sheet at rest, of ${all}`).toBeLessThan(
        browserName === "webkit" ? 1100 : 900,
      );
    }
    expect(
      await sheet.evaluate((el) => {
        const cs = getComputedStyle(el);
        const filter =
          cs.backdropFilter ||
          (cs as unknown as { webkitBackdropFilter?: string }).webkitBackdropFilter;
        return { solid: !/rgba|transparent/.test(cs.backgroundImage), filter: filter || "none" };
      }),
    ).toEqual({ solid: true, filter: "none" });
    await expectInvariants(page, "the new goal list sheet");
  });

  test("the emoji picker opens in place, with one scrollbar and whole rows", async ({ page }) => {
    await page.goto("/goals");
    await hydrated(page);
    await page.getByRole("button", { name: "New goal list" }).click();
    await page.getByRole("button", { name: /^Emoji/ }).click();
    const search = page.getByLabel("Search emoji");
    await expect(search).toBeVisible();
    // The picker's frame: it must not move or resize while the emoji load in.
    const frame = () =>
      search.evaluate((el) => {
        const root = el.closest("[data-radix-popper-content-wrapper], [role='dialog']") ?? el;
        const r = root.getBoundingClientRect();
        return [Math.round(r.top), Math.round(r.height)];
      });
    // On a phone the picker is a sheet of its own, which still grows when the field appears.
    await atRest(page);
    const first = await frame();
    let elapsed = 0;
    for (const pause of [80, 120, 300, 400]) {
      await page.waitForTimeout(pause);
      elapsed += pause;
      expect(await frame(), `picker frame after ${elapsed} ms`).toEqual(first);
    }
    await expect(page.getByRole("gridcell").first()).toBeVisible();
    await expectInvariants(page, "the emoji picker");

    await search.fill("smile");
    await expect(page.getByRole("gridcell").first()).toBeVisible();
    // No row is shorter than the emoji in it (rows used to overlap and cut each other off).
    const clipped = await page.evaluate(() =>
      [...document.querySelectorAll('[role="row"]')]
        .filter((row) => row.querySelector('[role="gridcell"]'))
        .map((row) => {
          const cell = row.querySelector('[role="gridcell"]')!.getBoundingClientRect();
          return Math.round(cell.height - row.getBoundingClientRect().height);
        })
        .filter((d) => d > 1),
    );
    expect(clipped, "emoji rows shorter than their emoji").toEqual([]);
    await expectInvariants(page, "emoji search results");
  });

  test("in a short window the emoji picker opens on one side and stays there", async ({
    page,
  }, info) => {
    test.skip(isTouch(info.project.name), "phones show the picker in a sheet");
    // Too short for the whole picker under the tile: it used to open above, then jump below.
    // The case from QA: Edit list on a laptop-sized window, picker under a centred dialog.
    await page.setViewportSize({ width: 1440, height: 690 });
    await sql(
      `insert into sp_task_lists (user_id, name, emoji) values (${OWNER}, 'Groceries', '🛒')`,
    );
    // Emoji data that takes a moment, as on a real connection: the picker shows its
    // loading state first, which is when it used to sit on the wrong side.
    await page.route("**/emoji/**", async (route) => {
      await new Promise((r) => setTimeout(r, 500));
      await route.continue();
    });
    await page.goto("/tasks");
    await hydrated(page);
    await page.getByTestId("task-lists").filter({ visible: true }).getByText("Groceries").click();
    await page.getByRole("button", { name: "Edit list" }).click();
    const tile = page.getByRole("button", { name: /emoji/i }).first();
    await expect(tile).toBeVisible();
    await page.waitForTimeout(400);
    // Every frame from the click on: where the picker is.
    await page.evaluate(() => {
      const seen: number[][] = [];
      (window as unknown as { __frames: number[][] }).__frames = seen;
      const tick = () => {
        const el = document.querySelector("[data-radix-popper-content-wrapper]");
        if (el) {
          const r = el.getBoundingClientRect();
          // Radix parks the popover far off screen until it has been placed.
          if (r.top > -1000) seen.push([Math.round(r.top), Math.round(r.height)]);
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    for (let round = 0; round < 3; round++) {
      await tile.click();
      await expect(page.getByRole("gridcell").first()).toBeVisible();
      await page.waitForTimeout(300);
      await page.keyboard.press("Escape");
      await expect(page.getByLabel("Search emoji")).toHaveCount(0);
    }
    const frames = await page.evaluate(
      () => (window as unknown as { __frames: number[][] }).__frames,
    );
    expect(frames.length).toBeGreaterThan(3);
    // A pixel of rounding is fine; changing sides or size is not.
    const spread = (i: number) =>
      Math.max(...frames.map((f) => f[i]!)) - Math.min(...frames.map((f) => f[i]!));
    const seen = [...new Set(frames.map((f) => f.join("x")))].join(" ");
    expect(spread(0), `the picker moved: ${seen}`).toBeLessThanOrEqual(2);
    expect(spread(1), `the picker changed size: ${seen}`).toBeLessThanOrEqual(2);
    const [top, height] = frames[0]!;
    expect(top! + height!, "the picker runs past the window").toBeLessThanOrEqual(690);
    expect(top!).toBeGreaterThanOrEqual(0);
  });

  test("on a phone the emoji picker fills its sheet and scrolls through every emoji", async ({
    page,
  }, info) => {
    test.skip(!isPhone(info.project.name), "the sheet is the phone layout");
    await page.goto("/goals");
    await hydrated(page);
    await page.getByRole("button", { name: "New goal list" }).click();
    await page.getByRole("button", { name: /^Emoji/ }).click();
    await expect(page.getByRole("gridcell").first()).toBeVisible();
    await atRest(page);
    const grid = page.locator("[frimousse-viewport]");
    const box = (await grid.boundingBox())!;
    const screen = page.viewportSize()!;
    // The grid runs to the bottom of the sheet (it used to stop at 440px, leaving half empty).
    expect(screen.height - (box.y + box.height), "empty space under the grid").toBeLessThan(60);
    // Dragging up on the grid scrolls it; the sheet used to take the gesture and nothing moved.
    const sheetTop = () =>
      page.getByRole("dialog", { name: "Choose an emoji" }).evaluate((el) => {
        return Math.round(el.getBoundingClientRect().top);
      });
    const before = await sheetTop();
    await swipe(page, { x: box.x + box.width / 2, y: box.y + box.height * 0.7 }, 0, -260, 10);
    await page.waitForTimeout(400);
    if (info.project.name === "iphone-15-pro" || info.project.name === "iphone-se")
      expect(await grid.evaluate((el) => el.scrollTop), "the grid did not scroll").toBeGreaterThan(
        100,
      );
    expect(await sheetTop(), "the sheet moved instead of the grid").toBe(before);
    await expectInvariants(page, "the emoji sheet");
  });

  test("a goal taken past its total laps its bar: colour, stars and the real percentage", async ({
    page,
  }, info) => {
    await sql(
      `with l as (insert into sp_goal_lists (user_id, name, emoji) values (${OWNER}, 'Reading', '📚') returning id)
       insert into sp_goals (user_id, list_id, name, type, current_amount, total_amount, unit)
       select ${OWNER}, id, v.name, 'progress', v.cur, 10, 'pages' from l,
         (values ('Under', 5, 1), ('Beyond', 15, 2), ('Stellar', 25, 3), ('Supernova', 40, 4)) as v(name, cur, ord)`,
    );
    await page.goto("/goals");
    await hydrated(page);
    await page.getByText("Reading").first().click();
    const bar = (name: string) => page.getByRole("progressbar", { name: `${name} progress` });
    await expect(bar("Under")).not.toHaveAttribute("data-over");
    await expect(bar("Under").getByTestId("over-badge")).toHaveCount(0);
    // One lap past the goal per 100%, capped at three times it.
    const wide = !isPhone(info.project.name);
    for (const [name, tier, percent] of [
      ["Beyond", "1", "150%"],
      ["Stellar", "2", "250%"],
      ["Supernova", "3", "300%"],
    ] as const) {
      await expect(bar(name)).toHaveAttribute("data-over", tier);
      // A desktop row names the lap; a phone shows the number alone.
      await expect(bar(name).getByTestId("over-badge")).toHaveText(
        wide ? `${name} · ${percent}` : percent,
        { useInnerText: true },
      );
      await expect(bar(name).locator(".sp-over__star")).toHaveCount(Number(tier));
    }
    const colours = await Promise.all(
      ["Beyond", "Stellar", "Supernova"].map((n) =>
        bar(n)
          .getByTestId("over-badge")
          .evaluate((el) => getComputedStyle(el).color),
      ),
    );
    expect(new Set(colours).size, colours.join(" ")).toBe(3);
    // The list's own bar is on its card, behind the sheet.
    const close = page.getByRole("dialog").getByRole("button", { name: "Close" });
    await close.click();
    // Not every goal is complete, so the list itself is not past 100%.
    await expect(bar("Reading")).not.toHaveAttribute("data-over");
    await sql(`update sp_goals set current_amount = 10 where name = 'Under'`);
    await page.goto("/goals");
    // (100 + 150 + 250 + 300) / 4 = 200%: the list is on its second lap.
    await expect(bar("Reading")).toHaveAttribute("data-over", "2");
    await expectInvariants(page, "goals past their totals");
  });

  test("the timer starts at the full time and only counts down", async ({ page }) => {
    await page.goto("/focus");
    await expect(page.getByTestId("timer-clock")).toHaveText("25:00");
    // Sample every frame from before the click, so a single wrong frame is caught.
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { __clock: string[] }).__clock = seen;
      const read = () => {
        const text = document.querySelector('[data-testid="timer-clock"]')?.textContent ?? "";
        if (seen[seen.length - 1] !== text) seen.push(text);
        requestAnimationFrame(read);
      };
      read();
    });
    await page.getByRole("button", { name: "Start focus" }).click();
    await page.waitForTimeout(2600);
    const seen = await page.evaluate(() => (window as unknown as { __clock: string[] }).__clock);
    const seconds = seen.map((t) => {
      const [m, s] = t.split(":").map(Number);
      return (m ?? 0) * 60 + (s ?? 0);
    });
    expect(seen[0]).toBe("25:00");
    expect(Math.max(...seconds), `clock values seen: ${seen.join(" ")}`).toBe(25 * 60);
    expect(seconds, `clock values seen: ${seen.join(" ")}`).toEqual(
      [...seconds].sort((a, b) => b - a),
    );
    expect(seconds[seconds.length - 1]).toBeLessThan(25 * 60);
  });

  test("the Pomodoro cycle shows every phase and where the session is", async ({ page }) => {
    await page.goto("/focus");
    const steps = page.getByTestId("phase-strip").getByRole("listitem");
    // Four rounds by default: focus, short break ×3, then focus, long break.
    await expect(page.locator('[data-testid="phase-strip"] [data-step]')).toHaveCount(8);
    // Each kind of phase has its own colour.
    const hues = await page
      .locator('[data-testid="phase-strip"] [data-step]')
      .evaluateAll((els) =>
        Object.fromEntries(
          els.map((e) => [
            e.getAttribute("data-step"),
            getComputedStyle(e).backgroundColor.replace(/\s*\/.*|,[^,]*\)$/, ""),
          ]),
        ),
      );
    expect(new Set(Object.values(hues)).size, JSON.stringify(hues)).toBe(3);
    expect(
      await page
        .locator('[data-testid="phase-strip"] [data-step]')
        .evaluateAll((els) => els.map((e) => e.getAttribute("data-step"))),
    ).toEqual([
      "focus",
      "short_break",
      "focus",
      "short_break",
      "focus",
      "short_break",
      "focus",
      "long_break",
    ]);
    await page.getByRole("button", { name: "Start focus" }).click();
    await expect(page.locator('[data-step][data-state="current"]')).toHaveAttribute(
      "data-step",
      "focus",
    );
    await page.getByRole("button", { name: "Skip phase" }).click();
    await expect(page.locator('[data-step][data-state="current"]')).toHaveAttribute(
      "data-step",
      "short_break",
    );
    await expect(page.locator('[data-step][data-state="done"]')).toHaveCount(1);
    await expect(steps.first()).toBeVisible();
  });

  test("focus stats keep their text inside the card", async ({ page }) => {
    await page.goto("/focus");
    const chart = page.getByTestId("focus-chart");
    await expect(chart).toBeVisible();
    await chart.scrollIntoViewIfNeeded();
    // The table for screen readers is in the DOM but must not be painted.
    const caption = page.locator("caption", { hasText: "Focus minutes per day" });
    await expect(caption).toHaveCount(1);
    expect(
      await caption.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + 2, r.top + r.height / 2);
        return Boolean(hit && (hit === el || el.contains(hit)));
      }),
      "the screen-reader caption is visible on screen",
    ).toBe(false);
    await expectInvariants(page, "focus stats");
  });

  test("settings: long values are readable, and leave their row its room", async ({
    page,
  }, info) => {
    await page.goto("/settings#general");
    const zone = page.getByLabel("Time zone");
    await zone.selectOption("America/Los_Angeles");
    // City first, so the part that tells zones apart survives a narrow row; the tooltip has it all.
    await expect(zone).toHaveAttribute("title", "Los Angeles · America");
    if (isTouch(info.project.name))
      expect(await zone.evaluate((el) => el.getBoundingClientRect().right <= innerWidth)).toBe(
        true,
      );
    // The control is as wide as its value, not as its longest option.
    expect(
      await zone.evaluate((el) => el.getBoundingClientRect().width),
      "the select is wider than its value needs",
    ).toBeLessThan(230);
    const name = page.getByText("Time zone", { exact: true }).filter({ visible: true }).first();
    expect(await name.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false);
    await expectInvariants(page, "settings");
  });

  test("Back takes away what lies over the page, and nothing that was typed", async ({
    page,
  }, info) => {
    await sql(`do $$ declare uid uuid := ${OWNER}; list uuid; begin
      insert into sp_tasks (user_id, name, due_date) values (uid, 'Call Mom', sp__today(uid));
      insert into sp_goal_lists (user_id, name) values (uid, 'Books') returning id into list;
      insert into sp_goals (user_id, list_id, name, type) values (uid, list, 'Ten of them', 'todo');
    end $$;`);
    const errors = watchErrors(page);
    const nav = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
    await page.goto("/goals");
    await hydrated(page);
    await nav.getByRole("link", { name: "Tasks" }).click();
    await page.getByRole("button", { name: /^Edit Call Mom/ }).click();
    await page.getByTestId("task-sheet").getByLabel("Description").fill("About Sunday");
    await page.goBack();
    await expect(page.getByTestId("task-sheet")).toHaveCount(0);
    await expect(page).toHaveURL(/\/tasks$/);
    await expect(page.getByText("About Sunday")).toBeVisible();
    if (!isTouch(info.project.name)) {
      await page.getByRole("button", { name: /^Edit Call Mom/ }).click({ button: "right" });
      await expect(page.getByTestId("context-menu")).toBeVisible();
      await page.goBack();
      await expect(page.getByTestId("context-menu")).toHaveCount(0);
      await expect(page).toHaveURL(/\/tasks$/);
    }
    // With nothing over it, it is the way back it always was.
    await page.goBack();
    await expect(page).toHaveURL(/\/goals$/);

    // From the top: the question, the form that asked it, and the list the address names.
    await page.getByTestId("goal-list-card").getByRole("button", { name: /^Open/ }).click();
    const list = page.getByTestId("goal-list-detail");
    await list.getByRole("button", { name: "Edit goal list" }).click();
    const form = page.getByRole("dialog", { name: "Edit goal list" });
    await form.getByRole("button", { name: /Delete/ }).click();
    await expect(page.getByTestId("asking")).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId("asking")).toHaveCount(0);
    await expect(form).toBeVisible();
    await page.goBack();
    await expect(form).toHaveCount(0);
    await expect(list).toBeVisible();
    await page.goBack();
    await expect(list).toHaveCount(0);
    await expect(page).toHaveURL(/\/goals$/);
    await expect(page.getByTestId("goal-list-card")).toBeVisible();

    // A list that was closed by its cross is no step on the way back.
    await page.getByTestId("goal-list-card").getByRole("button", { name: /^Open/ }).click();
    await expect(page).toHaveURL(/list=/);
    await list.getByRole("button", { name: "Close" }).click();
    await expect(list).toHaveCount(0);
    await expect(page).toHaveURL(/\/goals$/);
    await nav.getByRole("link", { name: "Routines" }).click();
    await expect(page).toHaveURL(/\/routines$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/goals$/);
    await expect(list).toHaveCount(0);
    await page.getByTestId("goal-list-card").getByRole("button", { name: /^Open/ }).click();
    await list.getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveURL(/\/goals$/);
    // Nor does each of them make the way back longer.
    const steps = await page.evaluate(() => history.length);
    await page.getByTestId("goal-list-card").getByRole("button", { name: /^Open/ }).click();
    await list.getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveURL(/\/goals$/);
    expect(await page.evaluate(() => history.length)).toBe(steps);
    expect(errors).toEqual([]);
  });

  test("however long the names are and however wide the window is, nothing sticks out", async ({
    page,
  }, info) => {
    test.slow();
    const long = "Sehr" + "langes".repeat(15);
    await sql(`do $$ declare uid uuid := ${OWNER}; list uuid; begin
      insert into sp_tasks (user_id, name, description, due_date, due_time)
        select uid, n, repeat(n || ' ', 5), sp__today(uid) - 1, '09:30'
          from unnest(array['${long}', '\u0627\u062a\u0635\u0644 \u0628\u0627\u0644\u0637\u0628\u064a\u0628', repeat('長い名前', 20)]) n;
      insert into sp_task_lists (user_id, name) values (uid, '${long}');
      insert into sp_goal_lists (user_id, name) values (uid, '${long}') returning id into list;
      insert into sp_goals (user_id, list_id, name, type, current_amount, total_amount, unit)
        values (uid, list, '${long}', 'progress', 1234567.25, 9999999.5, 'pages of a very long book');
      insert into sp_events (user_id, name, date)
        select uid, '${long}', sp__today(uid) + g from generate_series(1, 3) g;
      insert into sp_quotes (user_id, text, author) select uid, '${long}', '${long}' from generate_series(1, 400);
      insert into sp_routines (user_id, name, type, total_amount, unit, start_date, frequency)
        values (uid, '${long}', 'progress', 20000, 'pages of a very long book', sp__today(uid) - 9, 'daily');
    end $$;`);
    // (On its side a phone keeps the edges it has there, and is as wide as phones are high.)
    const isOnItsSide = info.project.name.endsWith("landscape");
    const widths = isOnItsSide
      ? [844, 956]
      : isPhone(info.project.name)
        ? [320, 375, 440]
        : [768, 900, 1024, 1199, 1200];
    for (const width of widths) {
      await page.setViewportSize({ width, height: isOnItsSide ? 390 : 800 });
      for (const path of [
        "/",
        "/tasks",
        "/tasks?tab=calendar",
        "/tasks?tab=lists",
        "/goals",
        "/routines",
        "/focus",
        "/settings",
        "/settings#quotes",
        "/settings#devices",
        "/settings#extension",
        "/settings#connection",
      ]) {
        await page.goto("about:blank");
        await page.goto(path);
        await expect(page.locator("[data-waiting]")).toHaveCount(0);
        // The first page of a new device is flown to, for as long as everything takes to come.
        await expect(page.getByTestId("homecoming")).toHaveCount(0, { timeout: 30_000 });
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expectInvariants(page, `${path} at ${width}px`);
        // A title is never broken in the middle of a word.
        const broken = await page.locator("h1.sp-title > span").evaluateAll((words) =>
          words
            .filter((word) => {
              const tops = [...word.children].map((c) => (c as HTMLElement).offsetTop);
              return new Set(tops).size > 1;
            })
            .map((word) => word.textContent),
        );
        expect(broken, `${path} at ${width}px`).toEqual([]);
        // There is room to write a task in.
        const field = page.getByLabel("Task name").first();
        if (path === "/tasks") expect((await field.boundingBox())!.width).toBeGreaterThan(110);
      }
      for (const [path, opens] of [
        ["/tasks", page.getByText(long).filter({ visible: true }).first()],
        ["/goals", page.getByRole("button", { name: `Open ${long}` })],
        ["/focus", page.getByRole("button", { name: "Timer settings" })],
        ["/settings#devices", page.getByRole("button", { name: "Sign out here" })],
      ] as const) {
        await page.goto("about:blank");
        await page.goto(path);
        await hydrated(page);
        await opens.click();
        await expect(page.locator("[data-sheet-body]")).toBeVisible();
        await expectInvariants(page, `a sheet of ${path} at ${width}px`);
      }
    }
  });

  test("every main screen is sound with animations on", async ({ page }, info) => {
    const errors = watchErrors(page);
    await sql(
      `insert into sp_tasks (user_id, name, due_date) select ${OWNER}, 'Task ' || g, sp__today(${OWNER}) from generate_series(1, 12) g`,
    );
    for (const [path, heading] of [
      ["/", null],
      ["/tasks", "Tasks"],
      ["/goals", "Goals"],
      ["/routines", "Routines"],
      ["/focus", "Focus"],
      ["/settings", "Settings"],
      ["/settings#sky", "The sky"],
      ["/settings#passcode", "Passcode"],
      ["/settings#devices", "Devices"],
      ["/settings#tokens", "API tokens"],
      ["/settings#connection", "Connection"],
      ["/settings#data", "Bring in and take out"],
    ] as const) {
      await page.goto(path);
      if (heading)
        await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
      await page.waitForTimeout(600);
      await expectStillResponsive(page);
      await expectInvariants(page, path);
      // And half way down, where different cards are on screen.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
      await page.waitForTimeout(200);
      await expectInvariants(page, `${path}, scrolled`);
    }
    if (isPhone(info.project.name))
      await expect(
        page.getByRole("navigation", { name: "Main" }).filter({ visible: true }),
      ).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("a page is taken over without a fault long after the app was built", async ({ page }) => {
    const errors = watchErrors(page);
    // The pages carry the day they were drawn on, and React says so when the browser's is another.
    await page.clock.setFixedTime(new Date(Date.now() + 40 * 86_400_000));
    for (const path of ["", "/tasks", "/goals", "/routines", "/focus", "/settings", "/lock"]) {
      await page.goto(`/demo${path}`);
      await hydrated(page);
      await page.waitForTimeout(300);
      expect(errors, path).toEqual([]);
    }
  });
});
