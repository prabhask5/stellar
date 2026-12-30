// Demo mode (everything under /demo): the real interface on invented data, open to anybody. The promises
// under test are absolute: no request for data ever leaves the browser, the owner's data never appears,
// nothing done in the demo is kept, and it needs nothing from outside /demo, so the rest of an instance
// can be closed to the world.
import { expect as baseExpect, type Page, type Request } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fromRoot } from "../support/paths";
import {
  ensureConfigured,
  expect,
  hydrated,
  isPhone,
  PASSCODE,
  signIn,
  sql,
  SUPABASE_URL,
  test,
  wipeData,
} from "./support/helpers";
import { expectInvariants } from "./support/invariants";

const OWNER = "(select id from auth.users where email = 'owner@stellar.local')";
const SECRET = "OWNER-ONLY do not show 7f3a";

/** Every request that could carry data: our own API and anything to Supabase. */
function watchData(page: Page): string[] {
  const seen: string[] = [];
  const supabase = new URL(SUPABASE_URL).host;
  const note = (r: Request) => {
    const url = new URL(r.url());
    if (url.pathname.startsWith("/api/") || url.host === supabase)
      seen.push(`${r.method()} ${url.host}${url.pathname}`);
  };
  page.on("request", note);
  page.on("websocket", (ws) => seen.push(`WS ${ws.url().slice(0, 80)}`));
  return seen;
}
const sign = (page: Page) => page.getByRole("region", { name: "The demo" });
/** Its sign, or the dot it folds into at the first touch of the page (demo-dot.spec.ts). */
const isDemo = (page: Page) => expect(page.locator("#sp-demo")).toBeAttached();
async function openSign(page: Page) {
  await isDemo(page);
  const dot = page.locator(".demo-dot:not([inert])");
  if ((await dot.count()) > 0) await dot.click();
  await expect(sign(page)).toBeVisible();
  return sign(page);
}

async function tour(page: Page): Promise<void> {
  await isDemo(page);
  await expect(page.getByTestId("today-card")).toContainText("Plan the week");
  await page.goto("/demo/tasks");
  await expect(page.getByTestId("today-tab")).toContainText("Call the dentist");
  // Changes work, on screen.
  await page.getByLabel("Task name").first().fill("Tried the demo");
  await page.getByLabel("Task name").first().press("Enter");
  await expect(page.getByTestId("today-tab")).toContainText("Tried the demo");
  await page
    .getByTestId("today-tab")
    .getByRole("checkbox", { name: /Tried the demo/ })
    .click();
  await expectInvariants(page, "demo tasks");
  await page.goto("/demo/goals");
  await expect(page.getByRole("button", { name: /^Open Health/ })).toBeVisible();
  await page.goto("/demo/routines");
  await expect(page.getByTestId("day-panel")).toContainText("Meditate");
  await page.goto("/demo/focus");
  await hydrated(page);
  await page.getByRole("button", { name: "Start focus" }).click();
  await expect(page.getByTestId("focus")).toHaveAttribute("data-status", "running");
  // What only a server can say is there too, made up in the browser.
  await page.goto("/demo/settings#connection");
  await expect(page.getByTestId("connection")).toContainText("database.example.com");
  await expect(page.getByTestId("connection")).toContainText("All is well.");
  await page.goto("/demo/settings#tokens");
  await expect(page.getByTestId("api-tokens")).toContainText("Morning Shortcut");
  // Nothing on the page asked the server for anything, so nothing failed to load. (In Safari on an
  // iPhone it says how to keep it, as the app does.)
  await expect(
    page.locator(".sp-message").filter({ hasNotText: "Keep Stellar as an app." }),
  ).toHaveCount(0);
  await expectInvariants(page, "demo settings");
}

test.beforeAll(({ request }) => ensureConfigured(request));

test.describe("demo mode", () => {
  test.beforeEach(async () => {
    await wipeData();
    await sql(
      `insert into sp_tasks (user_id, name, due_date) values (${OWNER}, '${SECRET}', sp__today(${OWNER}))`,
    );
  });

  test("a visitor can tour the app without a single request for data", async ({ page }) => {
    const data = watchData(page);
    await page.goto("/demo");
    await expect(page).toHaveTitle("Stellar demo");
    await tour(page);
    await expect(page).toHaveTitle("Stellar demo");
    expect(data, "requests for data made in demo mode").toEqual([]);
    await expect(page.getByText(SECRET)).toHaveCount(0);

    // Nothing was kept: no sync queue, no cached copy, and a reload starts over.
    expect(
      await page.evaluate(async () =>
        (await indexedDB.databases()).map((d) => d.name).filter((n) => !/serwist/.test(n ?? "")),
      ),
    ).toEqual([]);
    await page.goto("/demo/tasks");
    await expect(page.getByTestId("today-tab")).toContainText("Call the dentist");
    await expect(page.getByText("Tried the demo")).toHaveCount(0);
    expect((await sql(`select count(*)::int as n from sp_tasks`))[0]!.n).toBe(1);
  });

  test("with everything but /demo closed, the demo is whole", async ({
    page,
    context,
    baseURL,
  }) => {
    // As behind Cloudflare Access with one exception: anything else leads to a sign-in.
    const closed: string[] = [];
    await context.route("**/*", (route) => {
      const { origin, pathname } = new URL(route.request().url());
      if (origin === baseURL && /^\/demo(\/|$)/.test(pathname)) return route.fallback();
      closed.push(`${route.request().method()} ${origin === baseURL ? pathname : origin}`);
      return route.fulfill({ status: 403, body: "Sign in" });
    });
    await page.goto("/demo");
    await tour(page);
    // From page to page, a sheet, the emoji, and the sky.
    await page.getByRole("link", { name: "Goals" }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/demo\/goals$/);
    await page.getByRole("button", { name: "New goal list" }).click();
    await page.getByRole("button", { name: /^Emoji/ }).click();
    await expect(page.getByLabel("Search emoji")).toBeVisible();
    await expect(page.locator('.sp-universe[data-ready="true"]')).toBeAttached({ timeout: 20_000 });
    expect(closed).toEqual([]);
  });

  test("it lasts until its tab is closed or left, and in no other tab", async ({
    page,
    context,
    baseURL,
  }) => {
    // Before, the app's own addresses are the app's.
    await page.goto("/tasks");
    await expect(page).toHaveURL(/\/lock\?next=/);
    await page.goto("/demo");
    await isDemo(page);
    // On, all of them lead into it.
    for (const [from, to] of [
      ["/", "/demo"],
      ["/tasks?tab=all", "/demo/tasks?tab=all"],
      ["/settings", "/demo/settings"],
      ["/setup", "/demo"],
    ] as const) {
      await page.goto(from).catch(() => undefined);
      await expect(page).toHaveURL(baseURL + to);
      await isDemo(page);
    }
    // An address in it that is none says so, and stays in it.
    await page.goto("/demo/nowhere");
    await page.getByRole("link", { name: "Go home" }).click();
    await expect(page).toHaveURL(baseURL + "/demo");
    // Another tab is the planner's.
    const other = await context.newPage();
    await other.goto("/tasks");
    await expect(other).toHaveURL(/\/lock\?next=/);
    await other.close();
    // Left, it is off in this one as well.
    await (await openSign(page)).getByRole("button", { name: "Exit" }).click();
    await expect(page).toHaveURL(/\/lock$/);
    await expect(page).toHaveTitle("Stellar");
    await page.goto("/tasks");
    await expect(page).toHaveURL(/\/lock\?next=/);
  });

  test("its address opens pages, never data", async ({ request }) => {
    for (const path of [
      "/api/v1/tasks",
      "/api/v1/auth/session",
      "/api/v1/export",
      "/api/v1/tokens",
      "/api/setup/connection",
    ])
      baseExpect((await request.get(path)).status(), path).toBe(401);
    // There is no API of the demo's.
    baseExpect((await request.get("/demo/api/v1/tasks")).status()).toBe(404);
    // The page a visitor receives has no data in it at all.
    expect(await (await request.get("/demo/tasks")).text()).not.toContain(SECRET);
  });

  test("it installs as an app of its own, and opens with no signal", async ({
    page,
    context,
    request,
  }) => {
    const manifest = await (await request.get("/demo/manifest.webmanifest")).json();
    expect(manifest).toMatchObject({
      id: "/demo",
      name: "Stellar demo",
      short_name: "Stellar demo",
      start_url: "/demo",
      scope: "/demo",
    });
    for (const icon of manifest.icons)
      baseExpect((await request.get(icon.src)).ok(), icon.src).toBe(true);
    await page.goto("/demo");
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
      "href",
      "/demo/manifest.webmanifest",
    );
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", /^\/demo\//);
    // Its own service worker, which leaves the planner's pages alone, keeps it for offline.
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const scope = (await navigator.serviceWorker.getRegistration())?.scope;
            const pages = await caches.open("stellar-pages-v1-demo");
            // Tasks is where it goes with no signal, and has not been opened yet.
            return [
              new URL(scope ?? "http://none/").pathname,
              !!(await pages.match("/demo/tasks")),
            ];
          }),
        { timeout: 30_000 },
      )
      .toEqual(["/demo", true]);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await page.waitForLoadState("networkidle");
    await context.setOffline(true);
    await page.goto("/demo/tasks");
    await expect(page.getByTestId("today-tab")).toContainText("Call the dentist");
    await isDemo(page);
    await context.setOffline(false);
  });

  test("on the owner's own signed-in browser, the demo shows and touches none of their data", async ({
    page,
    context,
  }) => {
    test.slow();
    await signIn(context);
    // First the real app, so this browser holds the owner's cached data and session.
    await page.goto("/tasks");
    await expect(page.getByTestId("today-tab")).toContainText(SECRET);
    const stored = () =>
      page.evaluate(() =>
        Object.fromEntries(
          Object.entries(localStorage).filter(([k]) => k.startsWith("sp-") && k !== "sp-lock-seen"),
        ),
      );

    // In through the button in the owner's own Settings.
    await page.goto("/settings");
    await hydrated(page);
    await expect.poll(async () => Object.keys(await stored())).toContain("sp-lock");
    const before = await stored();
    await page.getByRole("button", { name: "Open", exact: true }).click();
    await isDemo(page);
    const data = watchData(page);
    // The app's service worker hands the demo over to the demo's own. That is not an update:
    // the page is not opened again under the owner's hands, and offers no new version.
    let opened = 0;
    page.on("domcontentloaded", () => opened++);
    await page.waitForFunction(
      () => navigator.serviceWorker.controller?.scriptURL.endsWith("/demo/sw.js"),
      null,
      { timeout: 30_000 },
    );
    await page.evaluate(() => new Promise((done) => setTimeout(done, 500)));
    expect(opened, "times it was opened again").toBe(0);
    await expect(page.getByText("A new version is ready.")).toHaveCount(0);
    await tour(page);
    expect(data, "requests for data made in demo mode").toEqual([]);
    for (const path of ["", "/tasks", "/goals", "/routines", "/focus", "/settings", "/lock"]) {
      await page.goto(`/demo${path}`);
      await isDemo(page);
      await expect(page.getByText(SECRET)).toHaveCount(0);
    }
    // Signing out of the demo signs nobody out, and forgets nothing.
    await page.goto("/demo/settings#devices");
    await page.getByRole("button", { name: "Sign out here" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/demo\/lock$/);
    expect(await stored()).toEqual(before);

    // Out of the demo: the owner's data is as it was, and nothing from the demo followed.
    await (await openSign(page)).getByRole("button", { name: "Exit" }).click();
    await page.waitForURL((u) => u.pathname === "/");
    await page.goto("/tasks");
    await expect(page.getByTestId("today-tab")).toContainText(SECRET);
    await expect(page.getByText("Tried the demo")).toHaveCount(0);
    expect(await sql(`select name from sp_tasks order by name`)).toEqual([{ name: SECRET }]);
    expect((await sql(`select status from sp_focus_state`))[0]?.status ?? "idle").toBe("idle");
  });

  test("a lock that is on asks when the demo is left: somebody else may be holding the device", async ({
    page,
    context,
  }) => {
    await signIn(context);
    await sql(`update sp_settings set lock_after_minutes = 60 where user_id = ${OWNER}`);
    await page.goto("/settings");
    await expect
      .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("sp-lock") ?? "{}").after))
      .toBe(60);
    await page.getByRole("button", { name: "Open", exact: true }).click();
    await isDemo(page);
    await (await openSign(page)).getByRole("button", { name: "Exit" }).click();
    await expect(page.getByTestId("app-lock")).toBeVisible();
    await page.getByTestId("app-lock").getByTestId("keypad").waitFor();
    await page.keyboard.type(PASSCODE, { delay: 30 });
    await expect(page.getByTestId("app-lock")).toBeHidden();
  });
});

test.describe("the journeys", () => {
  const NAMES = [
    "Setting it up",
    "The first things",
    "Opening the app",
    "On a new device",
    "A day of tasks",
    "Planning ahead",
    "Reaching for something",
    "Every day a little",
    "Time to focus",
    "All your devices at once",
    "On a train",
    "Making it yours",
    "The keys of the house",
    "In your browser",
    "When something goes wrong",
  ];
  const COMPUTER = "In your browser";
  /** What each of them begins with. */
  const FIRST: Record<string, string> = {
    "Setting it up": "Your server is still starting.",
    "The first things": "No tasks yet.",
    "Opening the app": "You press its icon.",
    "On a new device": "Only your galaxy",
  };
  const here = (project: string) => NAMES.filter((n) => !(isPhone(project) && n === COMPUTER));
  const playing = (page: Page) => page.getByRole("region", { name: "The journey" });
  const pane = (page: Page) => page.locator(".demo-pane");
  const list = async (page: Page) => {
    await (await openSign(page)).getByRole("button", { name: "Journeys" }).click();
    return page.getByRole("region", { name: "Journeys" });
  };
  const start = async (page: Page, name: string, quick: number) => {
    await page.evaluate((by) => sessionStorage.setItem("sp-demo-quick", String(by)), quick);
    await (await list(page)).locator(".demo-journey").filter({ hasText: name }).first().click();
  };
  const openDemo = async (page: Page) => {
    await page.goto("/demo");
    await isDemo(page);
    await hydrated(page);
  };
  const key = (page: Page, name: string) =>
    playing(page).getByRole("button", { name, exact: true });
  /** The card with a name has gone, and what is under it can be seen. */
  const arrived = (page: Page) =>
    expect(page.locator("html:not([data-card])")).toBeAttached({ timeout: 60_000 });
  const part = (page: Page) => playing(page).getByRole("slider").getAttribute("aria-valuetext");
  const writtenDown = async (page: Page, name: string, timeout: number) => {
    let found: string | null = null;
    await expect
      .poll(async () => (found = await page.evaluate((k) => sessionStorage.getItem(k), name)), {
        timeout,
        // Asked often: a journey goes on meanwhile.
        intervals: [50],
      })
      .toBeTruthy();
    return JSON.parse(found!);
  };
  const middle = { position: { x: 200, y: 300 } };

  test("the list has all of them, and each is tested here", async ({ page }, info) => {
    await openDemo(page);
    await expect(await list(page)).toBeVisible();
    // (Asked for inside of the region, Playwright's Firefox goes down with signal 11.)
    const names = await page
      .locator(".demo-journey span")
      .evaluateAll((all) => all.map((each) => each.firstChild?.textContent));
    expect(names).toEqual(here(info.project.name));
  });

  // In Chromium all of them are played at once: demo-shown.spec.ts.
  for (const name of NAMES)
    test(`${name}: plays from its beginning to its end`, async ({ page }, info) => {
      test.skip(info.project.name !== "webkit-iphone-15-pro", "played on an iPhone's own browser");
      test.skip(name === COMPUTER, "in the browser of a computer");
      test.setTimeout(5 * 60_000);
      await openDemo(page);
      await start(page, name, 0.3);
      const nth = here(info.project.name).indexOf(name);
      expect(await writtenDown(page, `sp-demo-over-${nth}`, 280_000)).toMatchObject({ missed: [] });
    });

  for (const name of NAMES)
    test(`${name}: is taken to each of its parts at once`, async ({ page }, info) => {
      test.skip(!["desktop", "iphone-15-pro"].includes(info.project.name), "the same everywhere");
      test.skip(isPhone(info.project.name) && name === COMPUTER, "in the browser of a computer");
      test.setTimeout(5 * 60_000);
      await openDemo(page);
      await start(page, name, 1);
      const line = playing(page).getByRole("slider");
      await expect(line).toBeVisible();
      // Out of the dot, and the line is where it stays.
      await expect.poll(() => playing(page).locator("rect").getAttribute("height")).toMatch(/^108/);
      const many = Number(await line.getAttribute("aria-valuemax"));
      const slow: number[] = [];
      // From the last to the first: each of them is a way through everything before it. Then on
      // from each to the next: what one began is still going on.
      const back = Array.from({ length: many - 1 }, (_, i) => many - i);
      for (const to of [...back, ...back.toReversed().slice(1)]) {
        await page.evaluate(() => sessionStorage.removeItem("sp-demo-jumps"));
        // (Where the part is on the line, which is cut by how long each takes.)
        const place = await page.evaluate((nth) => {
          const all = [...document.querySelectorAll(".demo-bar .line path:not(.done)")];
          const box = all[nth - 1]!.getBoundingClientRect();
          const along = document.querySelector(".demo-bar .along")!;
          return box.left + box.width / 2 - along.getBoundingClientRect().left;
        }, to);
        await line.click({ position: { x: place, y: 9 } });
        const [{ ms, part }] = await writtenDown(page, "sp-demo-jumps", 60_000);
        slow.push(ms);
        expect(part).toBe(to);
        await arrived(page);
        const { missed } = await writtenDown(page, "sp-demo-journey", 10_000);
        expect(missed).toEqual([]);
      }
      info.annotations.push({ type: "jumps", description: slow.join(", ") });
    });

  test("a touch has it stand still, and the space bar is one", async ({ page }) => {
    test.slow();
    await openDemo(page);
    await start(page, "A day of tasks", 1);
    const bar = playing(page);
    await expect(bar).toContainText("What today asks of you.");
    await arrived(page);
    await key(page, "The next part").click();
    await arrived(page);
    await expect(page.getByLabel("Task name").first()).toHaveValue(/^Loo/, { timeout: 30_000 });
    await pane(page).click(middle);
    await expect(page.getByText("Touch to go on")).toHaveCSS("opacity", "1");
    const far = () => bar.locator(".done").nth(1).getAttribute("d");
    const now = async () => [await page.getByLabel("Task name").first().inputValue(), await far()];
    await page.waitForTimeout(400);
    const was = await now();
    await page.waitForTimeout(3000);
    expect(await now()).toEqual(was);
    // Nothing on the page is on its way anywhere.
    expect(
      await page.evaluate(
        () =>
          document
            .getAnimations()
            .filter(
              (a) =>
                a.playState === "running" &&
                !(a.effect as KeyframeEffect).target?.closest("[data-demo-tools]"),
            ).length,
      ),
    ).toBe(0);
    await page.keyboard.press(" ");
    await expect(page.getByText("Touch to go on")).toHaveCSS("opacity", "0");
    // A phone's own keyboard stays away from what is written by itself, and so does the owner's.
    await expect(page.getByLabel("Task name").first()).toHaveAttribute("inputmode", "none");
    await page.keyboard.type("zzz");
    await expect(page.getByLabel("Task name").first()).toHaveValue("Look at the stars tonight", {
      timeout: 30_000,
    });
  });

  test("a touch beside an open sheet, or on it, is for the journey too", async ({ page }) => {
    test.slow();
    await openDemo(page);
    await start(page, "A day of tasks", 1);
    const sheet = page.locator('.sp-sheet[role="dialog"]');
    await expect(sheet.first()).toBeVisible({ timeout: 60_000 });
    for (const place of ["beside", "on"]) {
      // Where the journey's own bar is not: it lies elsewhere on each screen.
      const [x, y] = await sheet.first().evaluate((el, on) => {
        const box = el.getBoundingClientRect();
        for (let y = innerHeight - 20; y > 0; y -= 12)
          for (let x = 4; x < innerWidth; x += 12) {
            const isOn = x > box.left && x < box.right && y > box.top && y < box.bottom;
            const there = document.elementFromPoint(x, y);
            if (isOn === on && there?.closest(".demo-pane")) return [x, y];
          }
        return [];
      }, place === "on");
      await page.mouse.click(x!, y!);
      await expect(page.getByText("Touch to go on")).toHaveCSS("opacity", "1");
      await page.waitForTimeout(600);
      await expect(sheet.first()).toBeVisible();
      await page.keyboard.press(" ");
      await expect(page.getByText("Touch to go on")).toHaveCSS("opacity", "0");
    }
  });

  test("the timer stands still with everything else", async ({ page }) => {
    test.slow();
    await openDemo(page);
    await page.evaluate(() =>
      sessionStorage.setItem("sp-demo-left", JSON.stringify({ journey: 8, part: 3 })),
    );
    await (await list(page)).getByRole("button", { name: "Go on with 9, Time to focus" }).click();
    await arrived(page);
    await pane(page).click(middle);
    const clock = page.getByTestId("focus").locator(".text-timer").first();
    const was = await clock.innerText();
    await page.waitForTimeout(3500);
    expect(await clock.innerText()).toBe(was);
    await pane(page).click(middle);
    await expect(clock).not.toHaveText(was, { timeout: 5000 });
  });

  test("the keys go back and on as in a music player", async ({ page }) => {
    test.slow();
    await openDemo(page);
    await page.evaluate(() => sessionStorage.removeItem("sp-demo-quick"));
    await (await list(page)).getByRole("button", { name: "Play all" }).click();
    const bar = playing(page);
    await expect(bar).toContainText(FIRST["Setting it up"]!);
    // There is nothing before the beginning.
    await expect(key(page, "The part before")).toBeDisabled();
    await expect(key(page, "The journey before")).toBeDisabled();
    await arrived(page);
    await expect(key(page, "The journey before")).toBeEnabled({ timeout: 10_000 });
    await key(page, "The next journey").click();
    await expect(bar).toContainText(FIRST["The first things"]!);
    // Right after its beginning, back is the one before.
    await key(page, "The journey before").click();
    await expect(bar).toContainText(FIRST["Setting it up"]!);
    await key(page, "The next journey").click();
    await expect(bar).toContainText(FIRST["The first things"]!);
    await arrived(page);
    await key(page, "The next part").click();
    await arrived(page);
    expect(await part(page)).toBe("A first list");
    await key(page, "The next part").click();
    await arrived(page);
    expect(await part(page)).toBe("A first goal");
    // Later than that it is this one again.
    await page.waitForTimeout(4000);
    await key(page, "The part before").click();
    await arrived(page);
    expect(await part(page)).toBe("A first goal");
    await key(page, "The part before").click();
    await arrived(page);
    expect(await part(page)).toBe("A first list");
    await page.waitForTimeout(4000);
    await key(page, "The journey before").click();
    await expect(bar).toContainText(FIRST["The first things"]!);
  });

  test("the last journey has none after it, and its last part none either", async ({
    page,
  }, info) => {
    test.slow();
    await openDemo(page);
    const last = here(info.project.name).length;
    await page.evaluate(
      (journey) => sessionStorage.setItem("sp-demo-left", JSON.stringify({ journey, part: 6 })),
      last - 1,
    );
    await (
      await list(page)
    )
      .getByRole("button", { name: `Go on with ${last}, When something goes wrong` })
      .click();
    await expect(key(page, "The next part")).toBeDisabled();
    await expect(key(page, "The next journey")).toBeDisabled();
    await arrived(page);
  });

  test("the bar lies over the page, folds into the dot, and stays as it is", async ({
    page,
  }, info) => {
    test.slow();
    await openDemo(page);
    await page.goto("/demo/tasks");
    await isDemo(page);
    // Nothing of the page is where it would not be without the bar. Where it is laid out, that is:
    // a page springs into its place, and how far it is then says nothing.
    const places = () =>
      page.locator("main").evaluate((at) =>
        [...at.querySelectorAll<HTMLElement>("h1, [role=radiogroup]")].map((each) => {
          let [x, y] = [0, 0];
          for (let el: Element | null = each; el instanceof HTMLElement; el = el.offsetParent) {
            x += el.offsetLeft;
            y += el.offsetTop;
          }
          return [x, y, each.offsetWidth, each.offsetHeight].join(" ");
        }),
      );
    await expect(page.getByTestId("today-tab")).toContainText("Call the dentist");
    const free = await places();
    await start(page, "A day of tasks", 1);
    const bar = playing(page);
    await expect(bar).toContainText("What today asks of you.");
    await arrived(page);
    await pane(page).click(middle);
    expect(await places()).toEqual(free);
    // As it is drawn, without the hem, which only Firefox counts.
    const box = () =>
      bar.locator("rect").evaluate((at) => {
        const { left, top } = at.closest("svg")!.getBoundingClientRect();
        const { x, y, width, height } = (at as SVGGraphicsElement).getBBox();
        return { x: left + x, y: top + y, width, height, right: left + x + width };
      });
    const wide = !isPhone(info.project.name);
    const room = page.viewportSize()?.width ?? 0;
    const open = await box();
    expect(open.width).toBeCloseTo(wide ? 420 : Math.min(386, room - 16), -0.5);
    expect(open.height).toBeCloseTo(108, -0.5);
    await key(page, "Collapse").click();
    // Into the demo's dot (demo-dot.spec.ts says where that is).
    await expect.poll(async () => Math.round((await box()).width)).toBeLessThanOrEqual(20);
    // Standing still there is a small sign in it.
    await expect(bar.locator(".stands")).toHaveCSS("opacity", "1");
    // And going on, there is none.
    await pane(page).click(middle);
    await expect(bar.locator(".stands")).toHaveCSS("opacity", "0");
    await key(page, "Open the bar").click();
    await expect.poll(async () => Math.round((await box()).width)).toBe(Math.round(open.width));
    // Drawn along the line, a finger is told the name of the part, and let go it goes there.
    const line = bar.getByRole("slider");
    const { x, y, width } = (await line.boundingBox())!;
    await page.mouse.move(x + 20, y + 9);
    await page.mouse.down();
    await page.mouse.move(x + width - 12, y + 9, { steps: 6 });
    await expect(bar.locator("p")).toHaveText("All of it");
    await page.mouse.up();
    await arrived(page);
    expect(await part(page)).toBe("All of it");
  });

  test("with less motion the bar changes at once, and the journey plays all the same", async ({
    page,
  }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openDemo(page);
    await start(page, "Planning ahead", 0.3);
    const bar = playing(page);
    await expect(bar).toContainText("All of it, by when it is due.");
    await arrived(page);
    await key(page, "Collapse").click();
    // (Two frames, and not half a second.)
    const width = await bar
      .locator("rect")
      .evaluate(
        (at) =>
          new Promise<number>((done) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => done(at.getBoundingClientRect().width)),
            ),
          ),
      );
    expect(width).toBeLessThan(23);
    await expect(bar).toContainText("In the order you want them.", { timeout: 60_000 });
  });

  test("stopped, one is where it was, with everything one's own to press", async ({ page }) => {
    test.slow();
    await openDemo(page);
    await start(page, "A day of tasks", 1);
    await arrived(page);
    await key(page, "The next part").click();
    await arrived(page);
    await expect(page.getByLabel("Task name").first()).toHaveValue(/^Lo/, { timeout: 30_000 });
    await key(page, "Stop the journey").click();
    await isDemo(page);
    // In the middle of a word: nothing goes on.
    await expect(page.locator(".sp-hand")).toHaveCount(0);
    const words = await page.getByLabel("Task name").first().inputValue();
    await page.waitForTimeout(1500);
    const field = page.getByLabel("Task name").first();
    expect(await field.inputValue()).toBe(words);
    await expect(field).not.toHaveAttribute("inputmode", "none");
    await field.fill("Mine again");
    await field.press("Enter");
    await expect(page.getByTestId("today-tab")).toContainText("Mine again");
    // It goes on in the part where it was stopped.
    await (await list(page)).getByRole("button", { name: "Go on with 5, A day of tasks" }).click();
    await arrived(page);
    expect(await part(page)).toBe("Writing it down");
  });

  test("loaded again, it goes on in the part it was in", async ({ page }) => {
    test.slow();
    await openDemo(page);
    await start(page, "Planning ahead", 1);
    await arrived(page);
    await key(page, "The next part").click();
    await arrived(page);
    await page.reload();
    await expect(playing(page)).toBeVisible();
    await arrived(page);
    expect(await part(page)).toBe("The month");
  });

  test("nothing of a journey makes the page wider than the screen", async ({ page }) => {
    test.slow();
    await page.addInitScript(() => {
      const seen = { most: 0 };
      Object.assign(window, { seen });
      setInterval(() => {
        const at = document.documentElement;
        if (at) seen.most = Math.max(seen.most, at.scrollWidth - at.clientWidth);
      }, 30);
    });
    await openDemo(page);
    await start(page, "Setting it up", 0.3);
    await writtenDown(page, "sp-demo-over-0", 120_000);
    expect(
      await page.evaluate(() => (window as unknown as { seen: { most: number } }).seen.most),
    ).toBe(0);
  });

  test("each part of the line is as long as it takes", async ({ page }, info) => {
    test.skip(!["desktop", "iphone-15-pro"].includes(info.project.name), "the same everywhere");
    test.setTimeout(5 * 60_000);
    await openDemo(page);
    await start(page, "Planning ahead", 1);
    const { took } = (await writtenDown(page, "sp-demo-over-5", 280_000)) as { took: number[] };
    const size = isPhone(info.project.name) ? "phone" : "computer";
    const known = JSON.parse(
      readFileSync(fromRoot("apps/web/components/demo/lengths.json"), "utf8"),
    )[size]["Planning ahead"] as number[];
    const all = (each: number[]) => each.reduce((sum, ms) => sum + ms, 0);
    // (A slower machine takes longer for all of it, and the parts are of the same share.)
    took.forEach((ms, i) =>
      expect(Math.abs(ms / all(took) - known[i]! / all(known)), `moment ${i}`).toBeLessThan(0.06),
    );
  });
});
