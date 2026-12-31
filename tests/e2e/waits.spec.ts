// Nothing waits in silence: whatever asks the server shows it where it was pressed, until there is an answer.
import type { Locator, Page } from "@playwright/test";
import {
  clearLockout,
  ensureConfigured,
  enterPasscode,
  expect,
  hydrated,
  PASSCODE,
  signIn,
  sql,
  test,
  wipeData,
} from "./support/helpers";

// (In WebKit nothing holds back what goes through the service worker.)
test.use({ serviceWorkers: "block" });
test.beforeAll(async ({ request }) => {
  await ensureConfigured(request);
});
test.beforeEach(async ({ context }) => {
  await wipeData();
  await sql("delete from sp_api_tokens");
  clearLockout();
  await signIn(context);
});

/** Holds the answers of the server back until it is told to let them go. */
async function slow(page: Page, path: string | RegExp): Promise<() => void> {
  let let_go = () => {};
  const held = new Promise<void>((done) => (let_go = done));
  await page.route(path, async (route) => {
    await held;
    await route.continue().catch(() => {});
  });
  return () => let_go();
}
/** Its own size: under a finger it is drawn a little smaller. */
const sizeOf = (key: Locator) =>
  key.evaluate((el: HTMLElement) => ({ width: el.offsetWidth, height: el.offsetHeight }));
/** It keeps its size, shows that it is under way, and takes no second press. */
async function waiting(key: Locator, before: { width: number; height: number } | null) {
  await expect(key).toHaveAttribute("aria-busy", "true");
  const mark = key.locator(".sp-orbiting");
  await expect(mark).toBeVisible();
  // An element of the page that moves inside a card gets a layer, and an iPhone loses the card for it.
  const outside = await mark.evaluate(
    (el) =>
      el
        .getAnimations({ subtree: true })
        .filter((a) => !((a.effect as KeyframeEffect).target instanceof SVGElement)).length,
  );
  expect(outside, "what moves in the mark is part of its drawing").toBe(0);
  const now = await sizeOf(key);
  expect(Math.abs((now?.width ?? 0) - (before?.width ?? 0))).toBeLessThan(1);
  expect(Math.abs((now?.height ?? 0) - (before?.height ?? 0))).toBeLessThan(1);
}

test("a token that is made, and one that is stopped", async ({ page }) => {
  await page.goto("/settings#tokens");
  await hydrated(page);
  const make = page.getByRole("button", { name: "Make a token" });
  const size = await sizeOf(make);
  const made = await slow(page, "**/api/v1/tokens");
  let asked = 0;
  page.on("request", (r) => r.url().endsWith("/api/v1/tokens") && r.method() === "POST" && asked++);
  await make.click();
  await waiting(make, size);
  await make.click({ force: true });
  made();
  await expect(page.getByRole("group", { name: "The new token" })).toBeVisible();
  expect(asked).toBe(1);

  const stop = page.getByRole("button", { name: /^Stop it: / });
  const small = await sizeOf(stop);
  const stopped = await slow(page, /\/api\/v1\/tokens\/.+/);
  await stop.click();
  await page.getByTestId("asking").getByRole("button", { name: "Stop it" }).click();
  await waiting(stop, small);
  stopped();
  await expect(stop).toHaveCount(0);
});

test("an export, a test of the connection, and signing out", async ({ page }) => {
  await page.goto("/settings#data");
  await hydrated(page);
  const out = page.getByRole("button", { name: "Export" });
  let size = await sizeOf(out);
  const exported = await slow(page, "**/api/v1/export");
  await out.click();
  await waiting(out, size);
  exported();
  await expect(page.getByText("Export saved.")).toBeVisible();

  await page.goto("/settings#connection");
  await hydrated(page);
  const look = page.getByRole("button", { name: "Test it" });
  size = await sizeOf(look);
  const tested = await slow(page, "**/api/setup/connect");
  await look.click();
  await waiting(look, size);
  tested();
  await expect(look).not.toHaveAttribute("aria-busy");

  await page.goto("/settings#devices");
  await hydrated(page);
  const leave = page.getByRole("button", { name: "Sign out here" });
  size = await sizeOf(leave);
  const left = await slow(page, "**/api/v1/auth/logout");
  await leave.click();
  await page.getByTestId("asking").getByRole("button", { name: "Sign out" }).click();
  await waiting(leave, size);
  left();
  await expect(page.getByTestId("lock")).toBeVisible();
});

test("lists only the server has show their shape until they are there", async ({ page }) => {
  const told = await slow(page, "**/api/v1/tokens");
  await page.goto("/settings#tokens");
  await hydrated(page);
  await expect(page.getByTestId("skeleton")).toBeVisible();
  told();
  await expect(page.getByTestId("skeleton")).toHaveCount(0);
});

test("a passcode that is being looked at", async ({ page, context }, info) => {
  await context.clearCookies();
  await page.goto("/lock");
  await expect(page.locator("[data-testid=lock][data-ready]")).toBeVisible();
  const looked = await slow(page, "**/api/v1/auth/passcode");
  await enterPasscode(page, PASSCODE, info.project.name);
  await expect(page.locator(".sp-passcode-dot[data-looks]")).toHaveCount(6);
  looked();
  await expect(page.getByTestId("lock")).toHaveCount(0, { timeout: 15_000 });
});
