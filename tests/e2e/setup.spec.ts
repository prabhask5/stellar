import { mkdirSync } from "node:fs";
import path from "node:path";
import { LATEST_SCHEMA_VERSION } from "@stellar/db";
import {
  ANON_KEY,
  clearLockout,
  DATABASE_URL,
  enterPasscode,
  expect,
  hydrated,
  PASSCODE,
  resetInstance,
  SERVICE_KEY,
  SHOTS_DIR,
  sql,
  SUPABASE_URL,
  test,
  uniqueIp,
} from "./support/helpers";

test.describe("setup", () => {
  test.beforeEach(async () => {
    await resetInstance();
    clearLockout();
  });

  test("an unconfigured instance sends every route to /setup", async ({ page, request }) => {
    for (const path of ["/", "/tasks", "/focus", "/lock", "/settings"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/setup$/);
    }
    const instance = await (await request.get("/api/v1/instance")).json();
    expect(instance).toMatchObject({
      name: "Stellar",
      api_version: 1,
      configured: false,
      supabaseUrl: null,
      supabaseAnonKey: null,
    });
    const passcode = await request.post("/api/v1/auth/passcode", {
      data: { passcode: PASSCODE, device: { name: "x", kind: "web" } },
    });
    expect(passcode.status()).toBe(503);
    expect((await passcode.json()).error.code).toBe("not_configured");
  });

  test("three pages: where it lives, a passcode, and what it wants to know", async ({
    page,
    shot,
  }, info) => {
    await page.goto("/");
    const at = (step: string) => page.locator(`[data-testid="setup"][data-at="${step}"]`);
    await expect(at("connect")).toBeVisible();
    await expect(page.getByText("1 of 3")).toBeVisible();
    await shot("setup-1");

    // Each field is looked at as it is left, and says in words what is wrong. A sloppy address is put
    // right.
    const address = page.getByLabel("Supabase address");
    const publicKey = page.getByLabel("Publishable key");
    const secret = page.getByLabel("Secret key");
    await address.fill(`  ${SUPABASE_URL.replace("http://", "")}/rest/v1/  `);
    await address.blur();
    await publicKey.fill(ANON_KEY);
    await secret.fill(ANON_KEY);
    // One sees what one puts in, and dots once one has left it.
    const hidden = page.getByTestId("setup-serviceRoleKey-dots");
    await expect(hidden).toBeHidden();
    await secret.blur();
    await expect(hidden).toHaveText(/^•{20,}$/);
    await expect(secret).toHaveCSS("color", "rgba(0, 0, 0, 0)");
    // iOS asks to save whatever hides its own letters as a password, over the whole app.
    await expect(secret).toHaveAttribute("type", "text");
    await expect(secret).toHaveCSS("-webkit-text-security", "none");
    await expect(page.getByText("That is the publishable key again.")).toBeVisible();
    await shot("setup-1-wrong");
    await secret.fill(SERVICE_KEY);
    await secret.blur();
    await expect(page.getByText("That is the publishable key again.")).toHaveCount(0);
    await publicKey.fill("not-a-real-key");
    await page.getByRole("button", { name: "Connect" }).click();
    await expect(page.getByTestId("setup-said")).not.toBeEmpty();
    await expect(page.getByTestId("checks").locator("[data-ok]")).toHaveCount(1);
    await publicKey.fill(ANON_KEY);
    await page.getByText("The tables can’t be made with the keys alone?").click();
    await page.getByLabel("Postgres connection string").fill(DATABASE_URL);
    await page.getByRole("button", { name: "Connect" }).click();

    // It ticks off what it reached, and goes on by itself.
    await expect(page.getByTestId("checks").locator("[data-ok]")).toHaveCount(4, {
      timeout: 30_000,
    });
    await expect(at("passcode")).toBeVisible();
    expect(
      (await sql<{ n: number }>("select max(version)::int as n from sp_schema_version"))[0]!.n,
    ).toBe(LATEST_SCHEMA_VERSION);

    // Back, and nothing typed is lost.
    await page.getByRole("button", { name: "Back" }).click();
    await expect(at("connect")).toBeVisible();
    await expect(address).toHaveValue(SUPABASE_URL);
    await expect(publicKey).toHaveValue(ANON_KEY);
    await expect(secret).toHaveValue(SERVICE_KEY);
    await page.getByRole("button", { name: /^(Connect|Go on)$/ }).click();
    await expect(at("passcode")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("2 of 3")).toBeVisible();

    // Six digits, or up to twelve; sent by the last, and once more to be sure. Another one the second
    // time starts over.
    const dots = page.getByTestId("choosing").getByRole("status");
    await shot("setup-2");
    for (let i = 7; i <= 12; i++) {
      await page.getByRole("button", { name: /^Longer/ }).click();
      await expect(dots).toHaveAccessibleName(`0 of ${i} digits`);
    }
    await expect(page.getByRole("button", { name: /^Longer/ })).toHaveCount(0);
    await enterPasscode(page, "123456789012", info.project.name);
    await expect(page.locator('[data-ask="again"]')).toBeVisible();
    await enterPasscode(page, "123456789013", info.project.name);
    await expect(page.getByText("That was another one. From the start.")).toBeVisible();
    await expect(page.locator('[data-ask="fresh"]')).toBeVisible();
    await expect(dots).toHaveAccessibleName("0 of 6 digits");
    await enterPasscode(page, PASSCODE, info.project.name);
    await expect(page.locator('[data-ask="again"]')).toBeVisible();
    await enterPasscode(page, PASSCODE, info.project.name);

    // A passkey is offered where there can be one: not at an address that is a number.
    await expect(at("days")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("3 of 3")).toBeVisible();
    await expect(page.getByText("Two things to do on your server")).toBeVisible();
    await expect(page.getByText("GOTRUE_DISABLE_SIGNUP=true")).toBeVisible();
    await expect(page.getByText("/data").first()).toBeVisible();
    await page.getByLabel("Time zone").selectOption("Europe/Berlin");
    await page.getByLabel("The week starts on").selectOption("0");
    await page.getByLabel("Birthdate").fill("1990-05-17");
    await shot("setup-3");
    await page.getByRole("button", { name: "Enter your universe" }).click();
    await expect(page).toHaveURL(/\/$/);

    // What the server did behind the scenes.
    const [owner] = await sql<{ id: string; confirmed: boolean }>(
      "select id, email_confirmed_at is not null as confirmed from auth.users where email = 'owner@stellar.local'",
    );
    expect(owner?.confirmed).toBe(true);
    const [settings] = await sql(
      "select timezone, week_start, to_char(birthdate, 'YYYY-MM-DD') as birthdate, lifespan_years from sp_settings where user_id = $1",
      [owner!.id],
    );
    expect(settings).toEqual({
      timezone: "Europe/Berlin",
      week_start: 0,
      birthdate: "1990-05-17",
      lifespan_years: 85,
    });
    const devices = await sql(
      "select name, kind, auth_session_id is not null as linked from sp_devices where user_id = $1",
      [owner!.id],
    );
    expect(devices).toHaveLength(1);
    expect(devices[0]).toMatchObject({ kind: "web", linked: true });
    const events = await sql("select kind from sp_auth_events where user_id = $1", [owner!.id]);
    expect(events.map((e) => e.kind)).toEqual(
      expect.arrayContaining([expect.stringMatching(/_success$/)]),
    );

    // The session cookie is httpOnly and the instance is now discoverable.
    const cookies = await page.context().cookies();
    const auth = cookies.filter((c) => c.name.startsWith("sp-auth"));
    expect(auth.length).toBeGreaterThan(0);
    expect(auth.every((c) => c.httpOnly)).toBe(true);
    const instance = await (await page.request.get("/api/v1/instance")).json();
    expect(instance).toMatchObject({
      configured: true,
      supabaseUrl: SUPABASE_URL,
      supabaseAnonKey: ANON_KEY,
    });
    expect(instance).toMatchObject({ passcode_length: 6, passkeys: [] });

    // Setup is closed for good.
    await page.goto("/setup");
    await expect(page).toHaveURL(/\/$/);
    const again = await page.request.post("/api/setup/passcode", {
      data: { passcode: "999999", confirm: "999999", device: { name: "x", kind: "web" } },
    });
    expect(again.status()).toBe(403);
  });

  test("manual path: copy the SQL, run it, verify", async ({ browser, baseURL }, info) => {
    // The migrate call is stubbed. WebKit does not offer requests to page.route once a
    // service worker controls the page, so this test runs without one.
    const context = await browser.newContext({
      ...info.project.use,
      baseURL,
      serviceWorkers: "block",
      extraHTTPHeaders: { "x-forwarded-for": uniqueIp() },
    });
    const page = await context.newPage();
    const shot = async (name: string) => {
      const dir = path.join(SHOTS_DIR, info.project.name);
      mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: path.join(dir, `${name}.png`), animations: "disabled" });
    };
    // No connection string and no pg-meta route: the wizard falls back to paste-and-verify.
    await page.route("**/api/setup/migrate", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/x-ndjson",
        body: `${JSON.stringify({ type: "plan", migrations: [] })}\n${JSON.stringify({ type: "result", ok: false, method: "manual", error: "No automatic route to the database is available." })}\n`,
      });
    });
    await page.goto("/setup");
    await hydrated(page);
    await page.getByLabel("Supabase address").fill(SUPABASE_URL);
    await page.getByLabel("Publishable key").fill(ANON_KEY);
    await page.getByLabel("Secret key").fill(SERVICE_KEY);
    await page.getByRole("button", { name: "Connect" }).click();

    // It says how else.
    const hand = page.getByTestId("by-hand");
    await expect(hand).toBeVisible({ timeout: 20_000 });
    const script = await hand.getByLabel("The SQL").inputValue();
    expect(script).toContain("create table if not exists public.sp_schema_version");
    expect(script).toContain("sp_timer_action");
    await shot("setup-1-by-hand");

    // Before the SQL has been run it explains what is missing.
    await sql("drop table if exists public.sp_schema_version cascade");
    await sql("notify pgrst, 'reload schema'");
    const look = hand.getByRole("button", { name: "Check again" });
    await look.click();
    await expect(hand.getByRole("alert")).toContainText(/not found|Run the SQL|not there/i, {
      timeout: 15_000,
    });

    // The owner pastes the script into Studio (here: straight into Postgres) and looks again.
    await sql(script);
    await look.click();
    await expect(page.locator('[data-testid="setup"][data-at="passcode"]')).toBeVisible({
      timeout: 15_000,
    });
    await context.close();
  });

  test("whoever has not chosen a passcode comes back to where they were", async ({ page }) => {
    await page.request.post("/api/setup/connect", {
      data: {
        url: SUPABASE_URL,
        anonKey: ANON_KEY,
        serviceRoleKey: SERVICE_KEY,
        databaseUrl: DATABASE_URL,
      },
    });
    await (await page.request.post("/api/setup/migrate")).text();
    await page.goto("/");
    await expect(page.locator('[data-testid="setup"][data-at="passcode"]')).toBeVisible();
    // What the server keeps of the connection is never told: it is to be typed again, or left.
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByLabel("Secret key")).toHaveValue("");
    expect(await page.content()).not.toContain(SERVICE_KEY);
  });
});
