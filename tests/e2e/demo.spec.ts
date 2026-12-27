// Demo mode (everything under /demo): the real interface on sample data, for visitors to the
// owner's instance. The promises under test are absolute: no request for data ever leaves the
// browser, the owner's data never appears, nothing done in the demo is kept, and it needs
// nothing from outside /demo, so the rest of an instance can be closed to the world.
import { expect as baseExpect, type Page, type Request } from "@playwright/test";
import {
  ensureConfigured,
  expect,
  hydrated,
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

async function tour(page: Page): Promise<void> {
  await expect(page.getByTestId("demo-banner")).toBeVisible();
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
  await page.goto("/demo/settings");
  await expect(page.getByRole("heading", { name: "General" })).toBeVisible();
  // Nothing on the page asked the server for anything, so nothing failed to load.
  await page.waitForTimeout(500);
  await expect(page.getByTestId("data-status")).toHaveCount(0);
  // What only a server can say is there too, made up in the browser.
  await expect(page.getByTestId("connection")).toContainText("https://database.example.com");
  await expect(page.getByTestId("api-tokens")).toContainText("Morning Shortcut");
  await expectInvariants(page, "demo settings");
}

test.describe("demo mode", () => {
  test.beforeAll(async ({ request }) => {
    await ensureConfigured(request);
  });
  test.beforeEach(async () => {
    await wipeData();
    await sql(
      `insert into sp_tasks (user_id, name, due_date) values (${OWNER}, '${SECRET}', sp__today(${OWNER}))`,
    );
  });

  test("a visitor can tour the app without a single request for data", async ({ page }) => {
    const data = watchData(page);
    await page.goto("/demo");
    await expect(page.getByRole("heading", { name: "Try the demo" })).toBeVisible();
    // Its own controls come with it, not before.
    await expect(page.getByRole("button", { name: "Play all" })).toHaveCount(0);
    await hydrated(page);
    await page.getByRole("button", { name: "Open the demo" }).click();
    await page.waitForURL((u) => u.pathname === "/demo");
    await tour(page);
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
    await hydrated(page);
    await page.getByRole("button", { name: "Open the demo" }).click();
    await page.waitForURL((u) => u.pathname === "/demo");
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

  test("while it is on, the app's own addresses lead into the demo", async ({
    page,
    request,
    baseURL,
  }) => {
    // Off, there is only the way in.
    const off = await request.get("/demo/tasks", { maxRedirects: 0 });
    baseExpect(off.headers().location).toMatch(/\/demo\/start$/);

    await page.context().addCookies([{ name: "sp-demo", value: "1", url: baseURL! }]);
    for (const [from, to] of [
      ["/", "/demo"],
      ["/tasks?tab=all", "/demo/tasks?tab=all"],
      ["/settings", "/demo/settings"],
      ["/lock", "/demo/lock"],
      ["/setup", "/demo/setup"],
    ] as const) {
      await page.goto(from);
      await expect(page).toHaveURL(baseURL + to);
      await expect(page.getByTestId("demo-banner")).toBeVisible();
    }
    // Left, a visitor is where they came in, and the app asks for the PIN again.
    await page.goto("/demo");
    await page.getByRole("button", { name: "Exit" }).click();
    await expect(page).toHaveURL(/\/demo\/start$/);
    await expect(page.getByRole("button", { name: "Open the demo" })).toBeVisible();
    await page.goto("/tasks");
    await expect(page).toHaveURL(/\/lock/);
  });

  test("the owner always gets out of the demo, also when the app was closed in between", async ({
    page,
    context,
    browser,
    baseURL,
  }) => {
    await signIn(context);
    await page.goto("/tasks");
    await expect(page.getByTestId("today-tab")).toContainText(SECRET);
    await page.goto("/settings");
    await hydrated(page);
    await page.getByRole("button", { name: /Demo mode/ }).click();
    await expect(page.getByTestId("demo-banner")).toBeVisible();
    // iOS closes an app in the background. What it keeps is cookies and storage, not the tab.
    await page.close();
    const again = await context.newPage();
    await again.goto("/");
    await expect(again).toHaveURL(baseURL + "/demo");
    await again.getByRole("button", { name: "Exit" }).click();
    await expect(again).toHaveURL(baseURL + "/");
    await again.goto("/tasks");
    await expect(again.getByTestId("today-tab")).toContainText(SECRET);
    await again.close();

    // On a device that remembers nothing, the page a visitor sees has a way home as well, even
    // with the demo still on.
    const fresh = await browser.newContext({ baseURL });
    await fresh.addCookies([{ name: "sp-demo", value: "1", url: baseURL! }]);
    const other = await fresh.newPage();
    await other.goto("/demo/start");
    await hydrated(other);
    await other.getByRole("button", { name: "Go to my planner" }).click();
    await expect(other).toHaveURL(/\/lock$/);
    await fresh.close();
  });

  test("the demo cookie opens pages, never data", async ({ request }) => {
    const cookie = { Cookie: "sp-demo=1" };
    for (const path of [
      "/api/v1/tasks",
      "/api/v1/auth/session",
      "/api/v1/export",
      "/api/v1/tokens",
      "/api/setup/connection",
    ]) {
      const res = await request.get(path, { headers: cookie });
      baseExpect(res.status(), path).toBe(401);
    }
    // Nor does the address: there is no API of the demo's.
    baseExpect((await request.get("/demo/api/v1/tasks", { headers: cookie })).status()).toBe(404);
    // The page a visitor receives has no data in it at all.
    const html = await (await request.get("/demo/tasks", { headers: cookie })).text();
    expect(html).not.toContain(SECRET);
  });

  test("the demo installs as an app of its own", async ({ page, request, baseURL }) => {
    const manifest = await (await request.get("/demo/manifest.webmanifest")).json();
    expect(manifest).toMatchObject({ id: "/demo", start_url: "/demo", scope: "/demo" });
    for (const icon of manifest.icons)
      baseExpect((await request.get(icon.src)).ok(), icon.src).toBe(true);
    await page.context().addCookies([{ name: "sp-demo", value: "1", url: baseURL! }]);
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
            const keys = await (await caches.open("stellar-pages-v1-demo")).keys();
            return [new URL(scope ?? "http://none/").pathname, keys.length];
          }),
        { timeout: 30_000 },
      )
      .toEqual(["/demo", 6]);
  });

  test("on the owner's own signed-in browser, the demo shows and touches none of their data", async ({
    page,
    context,
  }) => {
    await signIn(context);
    // First the real app, so this browser holds the owner's cached data and session.
    await page.goto("/tasks");
    await expect(page.getByTestId("today-tab")).toContainText(SECRET);
    const stored = () =>
      page.evaluate(() =>
        Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith("sp-"))),
      );

    // In through the button in the owner's own Settings.
    await page.goto("/settings");
    await hydrated(page);
    const before = await stored();
    await page.getByRole("button", { name: /Demo mode/ }).click();
    await expect(page.getByTestId("demo-banner")).toBeVisible();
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
    await expect(page.getByText("New version available")).toHaveCount(0);
    await tour(page);
    expect(data, "requests for data made in demo mode").toEqual([]);
    for (const path of ["", "/tasks", "/goals", "/routines", "/focus", "/settings", "/lock"]) {
      await page.goto(`/demo${path}`);
      await expect(page.getByTestId("demo-banner")).toBeVisible();
      await expect(page.getByText(SECRET)).toHaveCount(0);
    }
    // Signing out of the demo signs nobody out, and forgets nothing.
    await page.goto("/demo/settings");
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page).toHaveURL(/\/demo\/lock$/);
    const mine = ({ "sp-last-active": _, ...rest }: Record<string, string>) => rest;
    expect(mine(await stored())).toEqual(mine(before));

    // Out of the demo: the owner's data is as it was, and nothing from the demo followed.
    await page.goto("/demo");
    await page.getByRole("button", { name: "Exit" }).click();
    await page.waitForURL((u) => u.pathname === "/");
    await page.goto("/tasks");
    await expect(page.getByTestId("today-tab")).toContainText(SECRET);
    await expect(page.getByText("Tried the demo")).toHaveCount(0);
    await page.waitForTimeout(1500);
    expect(await sql(`select name from sp_tasks order by name`)).toEqual([{ name: SECRET }]);
    expect((await sql(`select status from sp_focus_state`))[0]?.status ?? "idle").toBe("idle");
  });
});
