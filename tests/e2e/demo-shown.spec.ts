// Everything the app can show is in a journey of the demo: every text, message and error of its source,
// every movement a style names, and everything that can happen in the sky. The journeys are played one
// after another as a visitor would have them play, only quicker, and what comes by is written down.
import type { Page } from "@playwright/test";
import { events, keyframes, texts } from "../support/shown";
import { COMPUTER, ELSEWHERE, PHONE, UNSEEN } from "../support/unshown";
import { ensureConfigured, expect, isPhone, test } from "./support/helpers";

/** Runs in every page before its own scripts, and says what is new to it. */
function watchAll(): void {
  const said = new Set<string>();
  const say = (kind: string, what: string) => {
    if (!what || said.has(kind + what)) return;
    said.add(kind + what);
    (window as unknown as { __saw: (kind: string, what: string) => void }).__saw(kind, what);
  };
  const READ = ["aria-label", "title", "placeholder", "alt"];
  const read = (node: Node) => {
    if (node instanceof Text) {
      say("text", node.data.trim());
      // Words that are set letter by letter, or with a part of them in another type.
      for (let up = node.parentElement, i = 0; up && i < 3; up = up.parentElement, i++)
        if ((up.textContent ?? "").length < 500) say("text", (up.textContent ?? "").trim());
    }
    if (node instanceof Element) {
      if (node.closest("[data-demo-tools], script, style")) return;
      for (const name of READ) say("text", node.getAttribute(name) ?? "");
      for (const child of node.childNodes) read(child);
    }
  };
  new MutationObserver((all) => {
    for (const each of all) {
      if (each.type === "childList") each.addedNodes.forEach(read);
      else read(each.target);
    }
  }).observe(document, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: READ,
  });
  addEventListener("animationstart", ({ animationName }) => say("style", animationName), true);
}

/** Said on purpose: a page that breaks tells whoever looks into it. */
const MEANT = /start_date|Made for the demo|page failed to render/;

async function play(page: Page) {
  const seen = { text: new Set<string>(), style: new Set<string>(), sky: new Set<string>() };
  await page.exposeFunction("__saw", (kind: keyof typeof seen, what: string) => {
    seen[kind].add(what.replace(/\s+/g, " "));
  });
  await page.addInitScript(watchAll);
  await page.goto("/demo");
  const list = page.getByRole("button", { name: "Journeys" });
  await list.waitFor();
  await page.evaluate(() => sessionStorage.setItem("sp-demo-quick", "0.15"));
  await list.click();
  const many = await page.locator(".demo-journey").count();
  await page.getByRole("button", { name: "Play all" }).click();
  for (let i = 0; i < many; i++) {
    let end: string | null = null;
    await expect
      .poll(
        async () =>
          (end = await page.evaluate((k) => sessionStorage.getItem(k), `sp-demo-over-${i}`)),
        { timeout: 240_000 },
      )
      .toBeTruthy();
    expect(JSON.parse(end!)).toMatchObject({ missed: [] });
    for (const type of await page.evaluate(() => {
      const { __stellarUniverse: sky } = window as { __stellarUniverse?: { events(): string[] } };
      return [...(sky?.events() ?? [])];
    }))
      seen.sky.add(type);
  }
  return seen;
}

test("everything the app can show is in a journey", async ({ page, baseURL }, info) => {
  test.skip(
    !["desktop", "iphone-15-pro"].includes(info.project.name),
    "Everywhere else they are played one by one: demo.spec.ts",
  );
  test.setTimeout(25 * 60_000);
  const wrong: string[] = [];
  page.on("pageerror", (error) => MEANT.test(error.message) || wrong.push(error.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !MEANT.test(m.text())) wrong.push(m.text().slice(0, 300));
  });
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!/^(https?|wss?):$/.test(url.protocol)) return;
    if (url.origin !== baseURL || !/^\/demo(\/|$)/.test(url.pathname))
      wrong.push(`asked for ${request.method()} ${url.href.slice(0, 120)}`);
  });
  // Safari asks about it in a window of its own, over everything, and the owner has a file more.
  page.on("download", (file) => wrong.push(`saved ${file.suggestedFilename()}`));
  const seen = await play(page);
  // After the last there is the list again, on a page to look around on.
  await expect(page.getByRole("region", { name: "Journeys" })).toBeVisible();
  expect.soft(wrong).toEqual([]);

  const read = [...seen.text];
  const phone = isPhone(info.project.name);
  const elsewhere = { ...UNSEEN, ...(phone ? COMPUTER : PHONE) };
  const all = texts();
  const words = all.filter(({ words, isIn }) => !(words in elsewhere) && !read.some(isIn));
  expect.soft(words.map(({ words, file }) => `${file}: ${words}`)).toEqual([]);
  // Nothing is excused that is not there any longer.
  const known = new Set(all.map(({ words }) => words));
  const excused = Object.keys({ ...UNSEEN, ...PHONE, ...COMPUTER });
  expect.soft(excused.filter((each) => !known.has(each))).toEqual([]);

  expect
    .soft(keyframes().filter((each) => !(each in ELSEWHERE) && !seen.style.has(each)))
    .toEqual([]);
  expect.soft(events().filter((each) => !(each in ELSEWHERE) && !seen.sky.has(each))).toEqual([]);
});

test.beforeAll(({ request }) => ensureConfigured(request));
