import { readFileSync, writeFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import {
  clearLockout,
  DATA_DIR,
  enterPasscode,
  uniqueIp,
  ensureConfigured,
  expect,
  insetsFor,
  PASSCODE,
  resetInstance,
  signIn,
  SUPABASE_URL,
  sql,
  test,
} from "./support/helpers";

const pad = (page: Page) => page.getByTestId("lock");
const dots = (page: Page) => pad(page).getByRole("status");
const said = (page: Page) => pad(page).getByRole("alert");
const NOT_THAT = "Not that one.";

test.describe("signing in", () => {
  test.beforeAll(async ({ request }) => {
    await resetInstance();
    await ensureConfigured(request);
  });
  test.beforeEach(() => clearLockout());

  test("signed-out visitors land on the passcode, which its last digit sends", async ({
    page,
    shot,
  }, info) => {
    await page.goto("/tasks");
    await expect(page).toHaveURL(/\/lock\?next=%2Ftasks$/);
    await expect(pad(page)).toHaveAttribute("data-ready", "");
    await expect(dots(page)).toHaveAccessibleName("0 of 6 digits");
    // The galaxy, the dots and the keys: not a word, and nothing to send it with.
    const words = (await pad(page).innerText()).replace(/\s+/g, " ").trim();
    expect(words).toBe("1 2 3 4 5 6 7 8 9 0 Delete");
    await shot("lock");

    // Nothing is inside the top inset (notch / Dynamic Island) or under the home indicator, and it
    // stands in the middle.
    const box = (await pad(page).locator("section").boundingBox())!;
    const insets = await page.evaluate(() => {
      const cs = getComputedStyle(document.documentElement);
      return {
        top: parseFloat(cs.getPropertyValue("--sat")) || 0,
        bottom: parseFloat(cs.getPropertyValue("--sab")) || 0,
      };
    });
    if (insetsFor(info.project.name) === "island") expect(insets.top).toBe(59);
    const viewport = page.viewportSize()!;
    expect(box.y).toBeGreaterThanOrEqual(insets.top);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height - insets.bottom);
    expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThan(1);

    await enterPasscode(page, "000000", info.project.name);
    await expect(said(page)).toHaveText(NOT_THAT);
    // There is clear space between what it says and the keys.
    const line = (await said(page).boundingBox())!;
    const keys = (await page.getByTestId("keypad").boundingBox())!;
    expect(keys.y - (line.y + line.height)).toBeGreaterThanOrEqual(
      info.project.name.includes("landscape") ? 8 : 16,
    );
    await expect(dots(page)).toHaveAccessibleName("0 of 6 digits");

    await enterPasscode(page, PASSCODE, info.project.name);
    await expect(page).toHaveURL(/\/tasks$/);

    // The device can open its lock by itself from now on. It keeps no passcode for that.
    const kept = await page.evaluate(() => localStorage.getItem("sp-lock") ?? "");
    expect(JSON.parse(kept)).toMatchObject({ after: null, length: 6, stale: false, fails: 0 });
    expect(JSON.parse(kept).verifier).toMatch(/^\$argon2id\$/);
    expect(kept).not.toContain(PASSCODE);
  });

  test("five wrong passcodes have it wait for 30 seconds, then twice as long", async ({
    page,
    request,
    shot,
  }, info) => {
    await page.goto("/lock");
    for (let i = 0; i < 4; i++) {
      await enterPasscode(page, "111111", info.project.name);
      await expect(said(page)).toHaveText(NOT_THAT);
      await expect(dots(page)).toHaveAccessibleName("0 of 6 digits");
    }
    await enterPasscode(page, "111111", info.project.name);
    const wait = page.getByText(/^Too many tries\. Again in (30|29|28) seconds\.$/).first();
    await expect(wait).toBeVisible();
    await expect(page.getByRole("button", { name: "1", exact: true })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    // It counts down, and is told again to a page that is loaded again.
    await expect(
      page.getByText(/^Too many tries\. Again in 2[0-7] seconds\.$/).first(),
    ).toBeVisible();
    await shot("lock-locked-out");

    // Even the right passcode is refused meanwhile, in words, with Retry-After.
    const blocked = await request.post("/api/v1/auth/passcode", {
      data: { passcode: PASSCODE, device: { name: "x", kind: "extension" } },
    });
    expect(blocked.status()).toBe(423);
    expect(Number(blocked.headers()["retry-after"])).toBeGreaterThan(5);
    const body = await blocked.json();
    expect(body.error.code).toBe("locked");
    expect(JSON.stringify(body)).not.toContain("session");

    // The counter is persisted in /data, so a restart would not reset it.
    const file = `${DATA_DIR}/lockout.json`;
    const state = JSON.parse(readFileSync(file, "utf8"));
    expect(state.failures).toBe(5);
    expect(state.lockedUntil).toBeGreaterThan(Date.now());
    // The sixth costs twice as much.
    writeFileSync(file, JSON.stringify({ ...state, lockedUntil: 0 }));
    const next = await request.post("/api/v1/auth/passcode", {
      data: { passcode: "111111", device: { name: "x", kind: "extension" } },
    });
    expect(Number(next.headers()["retry-after"])).toBeGreaterThan(55);

    const kinds = (
      await sql<{ kind: string }>("select kind from sp_auth_events order by created_at")
    ).map((r) => r.kind);
    expect(kinds.filter((k) => /_failure$/.test(k)).length).toBeGreaterThanOrEqual(5);
    expect(kinds.some((k) => /_locked$/.test(k))).toBe(true);
  });

  test("what is typed while a passcode is being checked is not lost", async ({ page }) => {
    await page.goto("/lock");
    await expect(pad(page)).toHaveAttribute("data-ready", "");
    await page.keyboard.type(`111111${PASSCODE}`);
    await expect(page).toHaveURL(/\/$/);
  });

  test("a server that does not answer is asked again, and it goes on by itself", async ({
    page,
  }) => {
    await page.route("**/api/v1/instance", (route) => route.abort());
    await page.goto("/lock");
    await expect(said(page)).toHaveText("Your server isn’t answering.");
    await expect(pad(page)).not.toHaveAttribute("data-ready", "");
    await page.unroute("**/api/v1/instance");
    await expect(pad(page)).toHaveAttribute("data-ready", "", { timeout: 15_000 });
    await expect(said(page)).toHaveCount(0);
  });

  test("the names from before go on working: a shortcut or an older extension", async ({
    playwright,
    baseURL,
  }) => {
    const older = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: { "x-forwarded-for": uniqueIp() },
    });
    const signed = await older.post("/api/v1/auth/pin", {
      data: { pin: PASSCODE, device: { name: "Chrome extension", kind: "extension" } },
    });
    expect(signed.ok()).toBe(true);
    expect((await signed.json()).session.refresh_token).toBeTruthy();
    // It connects only to what is called as it was then. Everybody else is told the name there is.
    const name = async (headers?: Record<string, string>) =>
      (await (await older.get("/api/v1/instance", { headers })).json()).name;
    expect(await name()).toBe("Stellar");
    expect(await name({ origin: "chrome-extension://abc" })).toBe("Stellar Planner");
    expect(await name({ "sec-fetch-site": "none", "sec-fetch-mode": "cors" })).toBe(
      "Stellar Planner",
    );
    await older.dispose();
  });

  test("extension and iOS clients receive tokens; web clients do not", async ({
    request,
    playwright,
    baseURL,
  }) => {
    const ext = await request.post("/api/v1/auth/passcode", {
      data: { passcode: PASSCODE, device: { name: "Chrome extension", kind: "extension" } },
    });
    expect(ext.ok()).toBe(true);
    const extBody = await ext.json();
    expect(extBody.session.access_token).toBeTruthy();
    expect(extBody.session.refresh_token).toBeTruthy();
    expect(extBody.session.expires_at).toBeGreaterThan(Date.now() / 1000);

    const web = await request.post("/api/v1/auth/passcode", {
      data: { passcode: PASSCODE, device: { name: "Browser", kind: "web" } },
    });
    const webBody = await web.json();
    expect(webBody).toMatchObject({ ok: true });
    expect(webBody.session).toBeUndefined();
    expect(web.headers()["set-cookie"]).toMatch(/sp-auth[^;]*=.*HttpOnly/i);

    // Bearer tokens work against the API from a context with no cookies at all.
    const bare = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: { "x-forwarded-for": uniqueIp() },
    });
    const headers = { Authorization: `Bearer ${extBody.session.access_token}` };
    const devices = await (await bare.get("/api/v1/devices", { headers })).json();
    expect(devices.data.map((d: { kind: string }) => d.kind)).toEqual(
      expect.arrayContaining(["extension", "web"]),
    );
    expect(devices.data.find((d: { current: boolean }) => d.current)?.kind).toBe("extension");
    expect(devices.can_revoke).toBe(true);

    const refreshed = await bare.post("/api/v1/auth/refresh", {
      data: { refresh_token: extBody.session.refresh_token },
    });
    expect(refreshed.ok()).toBe(true);
    const fresh = (await refreshed.json()).session;
    expect(fresh.access_token).toBeTruthy();

    expect((await bare.get("/api/v1/devices")).status()).toBe(401);
    expect(
      (
        await bare.get("/api/v1/devices", { headers: { Authorization: "Bearer nonsense" } })
      ).status(),
    ).toBe(401);
    expect(
      (await bare.post("/api/v1/auth/refresh", { data: { refresh_token: "nope" } })).status(),
    ).toBe(401);

    // Revoking a device deletes its auth session: its tokens stop refreshing.
    const target = devices.data.find((d: { kind: string }) => d.kind === "extension");
    const auth = { Authorization: `Bearer ${fresh.access_token}` };
    expect((await bare.delete(`/api/v1/devices/${target.id}`, { headers: auth })).ok()).toBe(true);
    expect(
      (
        await bare.post("/api/v1/auth/refresh", { data: { refresh_token: fresh.refresh_token } })
      ).status(),
    ).toBe(401);
    await bare.dispose();
  });

  test("change passcode, sign out everywhere", async ({ browser, baseURL }) => {
    const a = await browser.newContext({
      baseURL,
      extraHTTPHeaders: { "x-forwarded-for": uniqueIp() },
    });
    const b = await browser.newContext({
      baseURL,
      extraHTTPHeaders: { "x-forwarded-for": uniqueIp() },
    });
    await signIn(a);
    await signIn(b);
    expect((await a.request.get("/api/v1/auth/session")).ok()).toBe(true);

    const wrong = await a.request.post("/api/v1/auth/passcode/change", {
      data: { current_passcode: "000000", new_passcode: "135790" },
    });
    expect(wrong.status()).toBe(401);
    const weak = await a.request.post("/api/v1/auth/passcode/change", {
      data: { current_passcode: PASSCODE, new_passcode: "123" },
    });
    expect(weak.status()).toBe(400);
    expect(
      (
        await a.request.post("/api/v1/auth/passcode/change", {
          data: { current_passcode: PASSCODE, new_passcode: "135790" },
        })
      ).ok(),
    ).toBe(true);
    expect(
      (
        await b.request.post("/api/v1/auth/passcode", {
          data: { passcode: PASSCODE, device: { name: "x", kind: "web" } },
        })
      ).status(),
    ).toBe(401);
    clearLockout();
    expect(
      (
        await a.request.post("/api/v1/auth/passcode/change", {
          data: { current_passcode: "135790", new_passcode: PASSCODE },
        })
      ).ok(),
    ).toBe(true);

    // The web session endpoint hands out a short-lived access token, never the refresh token.
    const session = await (await a.request.get("/api/v1/auth/session")).json();
    expect(session.access_token).toBeTruthy();
    expect(session.refresh_token).toBeUndefined();
    expect(session.supabase_url).toBe(SUPABASE_URL);

    expect((await a.request.post("/api/v1/auth/logout-everywhere")).ok()).toBe(true);
    expect((await a.request.get("/api/v1/auth/session")).status()).toBe(401);
    expect((await b.request.get("/api/v1/auth/session")).status()).toBe(401);
    const pageB = await b.newPage();
    await pageB.goto("/");
    await expect(
      pageB.getByTestId("lock").or(pageB.getByText("You are signed out.")).first(),
    ).toBeVisible();

    // The passcode still works afterwards (the hidden password was rotated server-side).
    await signIn(a);
    expect((await a.request.get("/api/v1/auth/session")).ok()).toBe(true);
    await a.close();
    await b.close();
  });
});
