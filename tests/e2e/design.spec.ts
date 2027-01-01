// The planner next to its reference design (tests/design). Both are filled with the
// same data, stand under the same sky (without its drawing, which design-sky.spec.ts
// compares), and run on a clock this test turns by hand. So the same moment of the same
// animation can be photographed in both, and the two pictures compared.
//
// Moments are in ms after the press. `SAME` is an average difference per channel of 0…255: a
// row of text in the wrong place is about 1, a card that is missing 5 or more.
import { writeFileSync } from "node:fs";
import type { BrowserContext, Page } from "@playwright/test";
import pg from "pg";
import { DESIGN, seedDesign, GREETINGS, serveDesign } from "../support/design";
import { difference, makeFilmable, run, settle } from "./support/film";
import {
  DATABASE_URL,
  ensureConfigured,
  expect,
  ownerId,
  signIn,
  test,
  wipeData,
} from "./support/helpers";

// (Without the service worker, which would answer for the files that `sameGreeting` changes.)
test.use({ timezoneId: "UTC", serviceWorkers: "block" });

/**
 * What a frame may differ by while things move. A few of them are half a frame apart, and the
 * glass is lit for where the galaxy will be from the start: following it there would paint
 * every card again in every frame (`lightNow` in lib/client/light/glass.ts).
 */
const MOVING = 4.5;
/** And once everything is at rest. */
const STILL = 1.5;
/** In the square where they differ most: nothing is missing, and nothing stands elsewhere. */
const WORST = { moving: 34, still: 13 };

/** Presses the last visible element that matches, the way a finger does. */
const press = (page: Page, selector: string) =>
  page.evaluate((s) => {
    const el = [...document.querySelectorAll<HTMLElement>(s)]
      .filter((e) => e.getClientRects().length)
      .pop()!;
    el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    el.click();
  }, selector);

const steps = (last: number, every: number) =>
  Array.from({ length: Math.floor((last - 40) / every) + 1 }, (_, i) => 40 + i * every);

interface Film {
  /** Where it begins, in the app; the design has the same pages after a `#`. */
  from: string;
  press: { app: string; design: string };
  /** The app is there when this holds: what it waits for is code or data, not animation. */
  until?: (page: Page) => Promise<boolean>;
  at: number[];
  /** Only this part of the picture. */
  part?: { app: string; design: string };
  phone?: boolean;
  /** In place of `WORST.moving`. */
  worst?: number;
  /** In place of `STILL`. */
  still?: number;
}

const go = (from: string, to: string, at = steps(1400, 170)): Film => ({
  from,
  press: {
    app: `nav a[href="/${to}"]:not([aria-label="Stellar"])`,
    design: `[data-go=${to || "universe"}]`,
  },
  // The address changes a moment before the page does: it is the page that has to be there.
  until: (p) =>
    p.evaluate(
      ([path, title]) =>
        location.pathname === path &&
        !!document.querySelector(".sp-app main h1")?.ariaLabel?.startsWith(title!),
      [`/${to}`, to ? to[0]!.toUpperCase() + to.slice(1) : "Good"],
    ),
  at,
  phone: true,
});
/** The app's sheets are taller by what the list can do, which stretches their slow gradient. */
const SHEET = { app: "[role=dialog]", design: ".sheet" };
const dialog = (p: Page) => p.evaluate(() => !!document.querySelector("[role=dialog] .sp-row"));

const FILMS: Record<string, Film> = {
  "Universe to Tasks": go("/", "tasks"),
  "Tasks to Goals": go("/tasks", "goals"),
  "Goals to Routines, and every ring fills": go("/goals", "routines", steps(2600, 280)),
  "Routines to Focus": go("/routines", "focus"),
  "Focus back to Universe": go("/focus", ""),
  "a list is opened": {
    from: "/tasks",
    press: {
      app: '[data-list="Trip to Lisbon"] button:not([aria-label^=Reorder])',
      design: "[data-list=l3]",
    },
    until: dialog,
    at: [840],
    part: SHEET,
    still: 6.5,
  },
  "a goal list is opened": {
    from: "/goals",
    press: {
      app: '[data-list="Learn"] button:not([aria-label^=Reorder])',
      design: "[data-goal=g2]",
    },
    until: dialog,
    at: [840],
    part: SHEET,
    still: 6.5,
  },
  "a focus phase starts, and the page steps aside": {
    from: "/focus",
    press: { app: ".sp-ctl--play", design: ".fx .play" },
    at: [...steps(2000, 280), 5400, 5800, 6400, 7000],
    // The seconds are the server's, so a digit may drop into place a moment earlier or later.
    worst: 60,
  },
  "a task is done": {
    from: "/tasks",
    press: {
      app: '[data-task="Call the dentist"] [role=checkbox]',
      design: "[data-id=t2] .check",
    },
    // Until the app's own message with Undo comes up; the design has none.
    at: steps(1700, 230),
  },
};

/** What the owner's data, not the design, decides: the same in both, or in neither. */
async function evenOut(page: Page): Promise<void> {
  // By a class, which the picture of a page that leaves keeps; it has no names for tests.
  await page.evaluate(() => {
    for (const el of document.querySelectorAll("[data-testid=manage-routines]"))
      el.classList.add("film-bar");
    for (const el of document.querySelectorAll("[data-testid=session-log] ~ button"))
      el.classList.add("film-more");
    for (const el of document.querySelectorAll(
      "[data-testid=session-log] *, [data-testid=next-up] .tnum, .near b",
    ))
      el.classList.add("film-log");
  });
  await page.addStyleTag({
    content: `
      #try-open, .sp-sky, .sp-universe { visibility: hidden !important }
      /* What the app can do besides, that the design has no place for. */
      [role=dialog] button[aria-label^=Edit], .film-bar, [data-testid=manage-routines] { visibility: hidden !important }
      .film-more, [data-testid=session-log] ~ button { display: none !important }
      /* How far to look, on a phone too: added after the design was drawn. */
      [data-reach] { display: none !important }
      /* A second more or less since each was opened. */
      .count .sx b, [data-unit=seconds] { visibility: hidden !important }
      /* Whole days until an event: by the calendar in the app, by the clock in the design. */
      .near b, [data-testid=next-up] .tnum { visibility: hidden !important }
      /* Totals and the log of a real timer. How many devices are connected. */
      .nums b, .sp-focus-page .sp-stat > p + p, .sess .row *, .film-log, [data-testid=session-log] *,
      #sync i, .sp-stars i, #sync, [data-sync-status] { visibility: hidden !important }`,
  });
}

/**
 * The greeting of the hour is the same at every hour: how smooth its letters are drawn depends on which
 * they are. (Each letter is an element of its own and flies in, so it can't be changed on the page.)
 */
async function sameGreeting(app: Page): Promise<void> {
  await app.route("**/_next/static/chunks/*.js", async (route) => {
    const answer = await route.fetch();
    const body = (await answer.text()).replace(GREETINGS, '"Good afternoon"');
    await route.fulfill({ response: answer, body });
  });
}

/** The quote of the day: how smooth a letter is drawn depends on which it is. */
async function quoteOf(page: Page): Promise<void> {
  await page.evaluate(() => {
    const [text, author] = [
      document.querySelector("blockquote"),
      document.querySelector("figcaption"),
    ];
    if (!text || !author) return;
    text.textContent = "“Somewhere, something incredible is waiting to be known.”";
    author.textContent = "Carl Sagan";
  });
}

test.describe("the design", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "pictures are compared in Chromium");

  test.beforeAll(async ({ request }) => {
    await ensureConfigured(request);
  });

  const openBoth = async (context: BrowserContext, from: string, phone: boolean) => {
    await wipeData();
    const db = new pg.Client({ connectionString: DATABASE_URL });
    await db.connect();
    await seedDesign(db, await ownerId());
    await db.end();
    await signIn(context);
    await context.addInitScript(() => localStorage.setItem("sp-install-hint", "1"));
    // On the minute: the design counts the day in whole ones and the app does not, and
    // between two of them one could say 1% and the other 2%.
    const now = Math.floor(Date.now() / 60_000) * 60_000;
    const [app, design] = [await context.newPage(), await context.newPage()];
    const size = phone ? { width: 390, height: 844 } : { width: 1280, height: 800 };
    await app.setViewportSize(size);
    await design.setViewportSize(size);
    await makeFilmable(app, "app", now);
    await makeFilmable(design, "design", now);
    await serveDesign(design);
    await sameGreeting(app);
    await app.goto(from);
    await settle(
      app,
      () =>
        app.evaluate(
          () =>
            !document.querySelector("[data-waiting]") &&
            // The glass is lit: the code of the light is here, however busy the machine.
            [...document.querySelectorAll<HTMLElement>("main .glass")].some((el) =>
              el.style.getPropertyValue("--lx"),
            ) &&
            !!document.querySelector('.sp-universe[data-ready="true"]'),
        ),
      10,
    );
    await run(app, 5000);
    // The other pages are being fetched now that this one is quiet: whole when they are opened.
    await app.waitForLoadState("networkidle");
    await run(app, 200);
    await evenOut(app);
    await design.goto(`${DESIGN}#${from.slice(1) || "universe"}`);
    await design.waitForFunction(() => "stellar" in window);
    await evenOut(design);
    await run(design, 3600);
    return { app, design };
  };

  /** Every word on a page: where it stands, how large, how heavy, in which colour. */
  const wordsOf = (page: Page) =>
    page.evaluate(() => {
      const out: { text: string; at: number[]; look: string }[] = [];
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      while (walk.nextNode()) {
        const node = walk.currentNode as Text;
        const text = node.data.trim();
        const el = node.parentElement!;
        if (!text || el.closest(".sr-only, script, style, #try-open")) continue;
        const from = node.data.indexOf(text);
        range.setStart(node, from);
        range.setEnd(node, from + text.length);
        const { x, y, width, height } = range.getBoundingClientRect();
        const css = getComputedStyle(el);
        if (!width || css.visibility === "hidden") continue;
        const look = [css.fontSize, css.fontWeight, css.letterSpacing, css.color].join(" ");
        out.push({ text, at: [x + scrollX, y + scrollY, width, height], look });
      }
      return out;
    });

  for (const from of ["/", "/tasks", "/goals", "/routines", "/focus"])
    test(`every word stands where the design has it: ${from}`, async ({ context }, info) => {
      const phone = info.project.name !== "desktop";
      test.skip(phone && info.project.name !== "iphone-15-pro", "on a desktop and one phone");
      // There the app's own two controls stand between the timer and the numbers.
      test.skip(phone && from === "/focus", "on a desktop");
      test.setTimeout(120_000);
      const { app, design } = await openBoth(context, from, phone);
      await quoteOf(app);
      await quoteOf(design);
      const ours = await wordsOf(app);
      const wrong: string[] = [];
      let found = 0;
      for (const word of await wordsOf(design)) {
        const away = (w: (typeof ours)[number]) =>
          Math.abs(w.at[0]! - word.at[0]!) + Math.abs(w.at[1]! - word.at[1]!);
        // What the app says in other words, or in two pieces, is for the films to compare.
        const [same] = ours.filter((w) => w.text === word.text).sort((a, b) => away(a) - away(b));
        if (!same) continue;
        // (The two can be a minute apart: what counts down says another number then, and this is one from elsewhere.)
        if (/^\d+$/.test(word.text) && away(same) > 40) continue;
        found++;
        ours.splice(ours.indexOf(same), 1);
        const off = same.at.map((v, i) => v - word.at[i]!);
        if (off.some((d) => Math.abs(d) > 1) || same.look !== word.look)
          wrong.push(
            `“${word.text}” by ${off.map((d) => d.toFixed(1)).join(", ")}: ${same.look}, not ${word.look}`,
          );
      }
      expect(wrong).toEqual([]);
      expect(found).toBeGreaterThan(20);
      await app.close();
      await design.close();
    });

  for (const [name, film] of Object.entries(FILMS)) {
    test(name, async ({ context }, info) => {
      const phone = info.project.name !== "desktop";
      test.skip(phone && (!film.phone || info.project.name !== "iphone-15-pro"), "on a desktop");
      test.setTimeout(180_000);
      const { app, design } = await openBoth(context, film.from, phone);
      await press(app, film.press.app);
      await press(design, film.press.design);
      if (film.until) await settle(app, () => film.until!(app));
      await quoteOf(app);
      await quoteOf(design);

      const seen: string[] = [];
      let at = 0;
      for (const moment of film.at) {
        await run(app, moment - at);
        await run(design, moment - at);
        at = moment;
        const [a, b] = await photographs(app, design, film.part);
        const { all: d, worst, at: where } = await difference(design, a, b);
        seen.push(`${moment}: ${d.toFixed(2)} (${worst.toFixed(1)} at ${where})`);
        const last = moment === film.at.at(-1);
        const allowed = last ? (film.still ?? STILL) : MOVING;
        const spot = last ? WORST.still : (film.worst ?? WORST.moving);
        if (d > allowed || worst > spot || process.env.KEEP) {
          for (const [of, body] of [
            ["design", b],
            ["app", a],
          ] as const) {
            const path = info.outputPath(`${moment}-${of}.png`);
            writeFileSync(path, body);
            await info.attach(`${moment} ${of}.png`, { path, contentType: "image/png" });
          }
        }
        expect.soft(d, `${moment} ms after the press`).toBeLessThanOrEqual(allowed);
        expect.soft(worst, `${moment} ms after the press, at ${where}`).toBeLessThanOrEqual(spot);
      }
      info.annotations.push({ type: "difference", description: seen.join(", ") });
      if (process.env.SHOW_DIFFERENCE) console.info(name, seen.join(", "));
      await app.close();
      await design.close();
    });
  }
});

/** The two pictures; of a part, as much of it as the design has. */
async function photographs(app: Page, design: Page, part?: Film["part"]) {
  if (!part)
    return [
      await app.screenshot({ scale: "css" }),
      await design.screenshot({ scale: "css" }),
    ] as const;
  const [a, b] = [
    (await app.locator(part.app).boundingBox())!,
    (await design.locator(part.design).boundingBox())!,
  ];
  // Without the bottom edge: the app's sheet goes on, with what the list can do.
  const size = { width: b.width, height: b.height - 24 };
  return [
    await app.screenshot({ clip: { x: a.x, y: a.y, ...size }, scale: "css" }),
    await design.screenshot({ clip: { x: b.x, y: b.y, ...size }, scale: "css" }),
  ] as const;
}
