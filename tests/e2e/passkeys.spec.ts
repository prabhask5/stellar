// Passkeys: made, used and taken away, with an authenticator that Chromium invents. The address is a
// name here, since a browser gives no passkey to a number.
import type { CDPSession, Page } from "@playwright/test";
import {
  clearLockout,
  ensureConfigured,
  expect,
  PASSCODE,
  resetInstance,
  sql,
  test,
  waitForSavedCache,
  ANON_KEY,
  DATABASE_URL,
  SERVICE_KEY,
  SUPABASE_URL,
} from "./support/helpers";

const OWNER = "(select id from auth.users where email = 'owner@stellar.local')";
test.use({
  baseURL: async ({ baseURL }, use) => use(baseURL?.replace("127.0.0.1", "localhost")),
});
test.skip(
  ({ browserName }) => browserName !== "chromium",
  "only Chromium invents an authenticator",
);

test.beforeAll(({ request }) => ensureConfigured(request));
test.beforeEach(async () => {
  clearLockout();
  await sql(`update sp_settings set lock_after_minutes = null where user_id = ${OWNER}`);
});
test.afterEach(async ({ page }) => {
  // None is left for the next test.
  const list = await page.request.get("/api/v1/auth/passkeys");
  if (!list.ok()) return;
  for (const { id } of (await list.json()).data)
    await page.request.delete(`/api/v1/auth/passkeys/${id}`);
});

async function authenticator(page: Page): Promise<{ cdp: CDPSession; id: string }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId: id } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return { cdp, id };
}
const ready = (page: Page) =>
  expect(page.getByTestId("lock")).toHaveAttribute("data-ready", "", { timeout: 15_000 });
const greeting = (page: Page) => page.getByTestId("today-card");
const use = (page: Page) => page.getByRole("button", { name: "Use a passkey" });
const list = (page: Page) => page.getByRole("list", { name: "Passkeys" });

async function signInHere(page: Page): Promise<void> {
  await page.goto("/lock");
  await ready(page);
  await page.keyboard.type(PASSCODE);
  await expect(greeting(page)).toBeVisible();
}
async function add(page: Page): Promise<void> {
  await page.goto("/settings#passcode");
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await expect(list(page)).toContainText(/Added today, not used yet/);
}

test("one is added in Settings, signs in beside the passcode, and is taken away", async ({
  page,
}) => {
  test.slow();
  await authenticator(page);
  await page.goto("/lock");
  await ready(page);
  await expect(use(page)).toHaveCount(0);
  await signInHere(page);
  await add(page);
  await page.goto("about:blank");
  await page.context().clearCookies();
  await page.goto("/lock");
  // The keypad is there first, and the passkey under it.
  await expect(use(page)).toBeVisible();
  const [key, keys] = [
    await use(page).boundingBox(),
    await page.getByTestId("keypad").boundingBox(),
  ];
  expect(key!.y).toBeGreaterThan(keys!.y + keys!.height);
  // While the passcodes have to wait, a passkey goes on working.
  for (let i = 0; i < 5; i++)
    await page.request.post("/api/v1/auth/passcode", {
      data: { passcode: "000000", device: { name: "Somebody", kind: "web" } },
    });
  await use(page).click();
  await expect(greeting(page)).toBeVisible();
  await page.goto("/settings#passcode");
  await expect(list(page)).toContainText("used today");
  await list(page)
    .getByRole("button", { name: /^Remove: / })
    .click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove it" }).click();
  await expect(list(page)).toHaveCount(0);
  await page.goto("about:blank");
  await page.context().clearCookies();
  await page.goto("/lock");
  await ready(page);
  await expect(use(page)).toHaveCount(0);
});

test("it opens the lock with no signal, and a stranger’s does not", async ({ page, context }) => {
  test.slow();
  const { cdp, id } = await authenticator(page);
  await signInHere(page);
  await add(page);
  await page.getByLabel("Ask for it when you come back after").selectOption("0");
  await expect
    .poll(() =>
      page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
    )
    .toBe("activated");
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("sp-lock")!)))
    .toMatchObject({ after: 0, passkeys: [expect.any(String)] });
  await waitForSavedCache(page, ["sp_tasks", "settings"]);
  await context.setOffline(true);
  await page.goto("/");
  await expect(use(page)).toBeVisible();
  // Whoever is there is not the one whose passkey it is: the page stays as it is, and says nothing.
  await cdp.send("WebAuthn.setUserVerified", { authenticatorId: id, isUserVerified: false });
  await use(page).click();
  await expect(page.getByTestId("app-lock").getByRole("alert")).toHaveCount(0);
  await expect(page.getByTestId("app-lock")).toBeVisible();
  await cdp.send("WebAuthn.setUserVerified", { authenticatorId: id, isUserVerified: true });
  await use(page).click();
  await expect(page.getByTestId("app-lock")).toHaveCount(0);
  await expect(greeting(page)).toBeVisible();
  await context.setOffline(false);
});

test("the API takes no passkey it did not ask for, and lets no token near them", async ({
  page,
  playwright,
  baseURL,
}) => {
  await signInHere(page);
  const made = await (
    await page.request.post("/api/v1/tokens", { data: { name: "QA passkeys" } })
  ).json();
  const options = await page.request.post("/api/v1/auth/passkeys/options");
  expect(await options.json()).toMatchObject({
    rp: { id: "localhost", name: "Stellar" },
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  const program = await playwright.request.newContext({
    baseURL,
    extraHTTPHeaders: { Authorization: `Bearer ${made.token}` },
  });
  for (const [method, path] of [
    ["get", "/auth/passkeys"],
    ["post", "/auth/passkeys/options"],
    ["post", "/auth/passkeys"],
    ["delete", "/auth/passkeys/any"],
    ["post", "/auth/passcode/change"],
  ] as const) {
    const answer = await program[method](`/api/v1${path}`, { data: {} });
    expect(answer.status(), path).toBe(403);
    // (What a token does with the passcode beside it is in proof.spec.ts.)
    const browsers = method !== "delete" && path.startsWith("/auth/passkeys");
    expect((await answer.json()).error.code, path).toBe(browsers ? "forbidden" : "needs_proof");
  }
  await program.dispose();
  const invented = await page.request.post("/api/v1/auth/passkey", {
    headers: { origin: baseURL! },
    data: {
      response: {
        id: "bm9uZQ",
        rawId: "bm9uZQ",
        type: "public-key",
        clientExtensionResults: {},
        response: { clientDataJSON: "e30", authenticatorData: "e30", signature: "e30" },
      },
      device: { name: "Somebody", kind: "web" },
    },
  });
  expect(invented.status()).toBe(401);
  await page.request.delete(`/api/v1/tokens/${made.id}`);
});

test("after a passcode was chosen one is offered, once", async ({ page }) => {
  test.slow();
  await resetInstance();
  await authenticator(page);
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
  await expect(page.locator('[data-ask="fresh"]')).toBeVisible();
  await page.keyboard.type(PASSCODE);
  await expect(page.locator('[data-ask="again"]')).toBeVisible();
  await page.keyboard.type(PASSCODE);
  const offer = page.getByTestId("offer");
  await expect(offer.getByRole("button", { name: "Not now" })).toBeVisible();
  await offer.getByRole("button", { name: "Add a passkey" }).click();
  await expect(page.locator('[data-testid="setup"][data-at="days"]')).toBeVisible();
  await page.getByRole("button", { name: "Enter your universe" }).click();
  await expect(greeting(page)).toBeVisible({ timeout: 20_000 });
  await page.goto("/settings#passcode");
  await expect(list(page).getByRole("listitem")).toHaveCount(1);
});
