// The planner next to the design its owner approved (tests/approved). Both are filled with the
// same data, stand under the same sky (without its drawing, which approved-sky.spec.ts
// compares), and run on a clock this test turns by hand. So the same moment of the same
// animation can be photographed in both, and the two pictures compared.
//
// Moments are in ms after the press. `SAME` is an average difference per channel of 0…255: a
// row of text in the wrong place is about 1, a card that is missing 5 or more.
import { writeFileSync } from "node:fs";
import type { BrowserContext, Page } from "@playwright/test";
import pg from "pg";
import { APPROVED, seedApproved, serveApproved } from "../support/approved";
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

test.use({ timezoneId: "UTC" });

/** What a frame may differ by while things move: a few of them are half a frame apart. */
const MOVING = 3;
/** And once everything is at rest. */
const STILL = 1.5;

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
  /** Where it begins, in the app; the approved design has the same pages after a `#`. */
  from: string;
  press: { app: string; approved: string };
  /** The app is there when this holds: what it waits for is code or data, not animation. */
  until?: (page: Page) => Promise<boolean>;
  at: number[];
  /** Only this part of the picture. */
  part?: { app: string; approved: string };
  phone?: boolean;
  /** In place of `STILL`. */
  still?: number;
}

const go = (from: string, to: string, at = steps(1400, 170)): Film => ({
  from,
  press: {
    app: `nav a[href="/${to}"]:not([aria-label="Stellar Planner"])`,
    approved: `[data-go=${to || "universe"}]`,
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
const SHEET = { app: "[role=dialog]", approved: ".sheet" };
const dialog = (p: Page) => p.evaluate(() => !!document.querySelector("[role=dialog] .sp-row"));

const FILMS: Record<string, Film> = {
  "Universe to Tasks": go("/", "tasks"),
  "Tasks to Goals": go("/tasks", "goals"),
  "Goals to Routines, and every ring fills": go("/goals", "routines", steps(2600, 280)),
  "Routines to Focus": go("/routines", "focus"),
  "Focus back to Universe": go("/focus", ""),
  "a list grows out of its tile": {
    from: "/tasks",
    press: {
      app: '[data-list="Trip to Lisbon"] button:not([aria-label^=Reorder])',
      approved: "[data-list=l3]",
    },
    until: dialog,
    at: [840],
    part: SHEET,
    still: 6.5,
  },
  "a goal list grows out of its tile": {
    from: "/goals",
    press: {
      app: '[data-list="Learn"] button:not([aria-label^=Reorder])',
      approved: "[data-goal=g2]",
    },
    until: dialog,
    at: [840],
    part: SHEET,
    still: 6.5,
  },
  "a focus phase starts, and the page steps aside": {
    from: "/focus",
    press: { app: ".sp-ctl--play", approved: ".fx .play" },
    at: [...steps(2000, 280), 5400, 5800, 6400, 7000],
  },
  "a task is done": {
    from: "/tasks",
    press: {
      app: '[data-task="Call the dentist"] [role=checkbox]',
      approved: "[data-id=t2] .check",
    },
    // Until the app's own message with Undo comes up; the approved design has none.
    at: steps(1700, 230),
  },
};

/** What the owner's data, not the design, decides: the same in both, or in neither. */
async function evenOut(page: Page): Promise<void> {
  await page.addStyleTag({
    content: `
      #try-open, .sp-sky, .sp-universe { visibility: hidden !important }
      /* What the app can do besides, that the approved pictures have no place for. */
      [role=dialog] button[aria-label^=Edit], [data-testid=manage-routines] { visibility: hidden !important }
      /* Totals and the log of a real timer. How many devices are connected. */
      .nums b, .sp-stat > p + p, .sess .row *, [data-testid=session-log] *,
      #sync i, .sp-stars i, #sync, [data-sync-status] { visibility: hidden !important }`,
  });
}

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

test.describe("the approved design", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "pictures are compared in Chromium");

  test.beforeAll(async ({ request }) => {
    await ensureConfigured(request);
  });

  const openBoth = async (context: BrowserContext, from: string, phone: boolean) => {
    await wipeData();
    const db = new pg.Client({ connectionString: DATABASE_URL });
    await db.connect();
    await seedApproved(db, await ownerId());
    await db.end();
    await signIn(context);
    await context.addInitScript(() => localStorage.setItem("sp-install-hint", "1"));
    const now = Date.now();
    const [app, approved] = [await context.newPage(), await context.newPage()];
    const size = phone ? { width: 390, height: 844 } : { width: 1280, height: 800 };
    await app.setViewportSize(size);
    await approved.setViewportSize(size);
    await makeFilmable(app, "app", now);
    await makeFilmable(approved, "approved", now);
    await serveApproved(approved);
    await app.goto(from);
    await settle(
      app,
      () =>
        app.evaluate(
          () =>
            !document.querySelector("[data-waiting]") &&
            !!document.querySelector('.sp-universe[data-ready="true"]'),
        ),
      10,
    );
    await evenOut(app);
    await run(app, 5000);
    await approved.goto(`${APPROVED}#${from.slice(1) || "universe"}`);
    await approved.waitForFunction(() => "stellar" in window);
    await evenOut(approved);
    await run(approved, 3600);
    return { app, approved };
  };

  for (const [name, film] of Object.entries(FILMS)) {
    test(name, async ({ context }, info) => {
      const phone = info.project.name !== "desktop";
      test.skip(phone && (!film.phone || info.project.name !== "iphone-15-pro"), "on a desktop");
      test.setTimeout(180_000);
      const { app, approved } = await openBoth(context, film.from, phone);
      await press(app, film.press.app);
      await press(approved, film.press.approved);
      if (film.until) await settle(app, () => film.until!(app));
      await quoteOf(app);
      await quoteOf(approved);

      const seen: string[] = [];
      let at = 0;
      for (const moment of film.at) {
        await run(app, moment - at);
        await run(approved, moment - at);
        at = moment;
        const [a, b] = await photographs(app, approved, film.part);
        const d = await difference(approved, a, b);
        seen.push(`${moment}: ${d.toFixed(2)}`);
        const last = moment === film.at.at(-1);
        const allowed = last ? (film.still ?? STILL) : MOVING;
        if (d > allowed) {
          for (const [of, body] of [
            ["approved", b],
            ["app", a],
          ] as const) {
            const path = info.outputPath(`${moment}-${of}.png`);
            writeFileSync(path, body);
            await info.attach(`${moment} ${of}.png`, { path, contentType: "image/png" });
          }
        }
        expect.soft(d, `${moment} ms after the press`).toBeLessThanOrEqual(allowed);
      }
      info.annotations.push({ type: "difference", description: seen.join(", ") });
      if (process.env.SHOW_DIFFERENCE) console.info(name, seen.join(", "));
      await app.close();
      await approved.close();
    });
  }
});

/** The two pictures; of a part, as much of it as the approved one has. */
async function photographs(app: Page, approved: Page, part?: Film["part"]) {
  if (!part)
    return [
      await app.screenshot({ scale: "css" }),
      await approved.screenshot({ scale: "css" }),
    ] as const;
  const [a, b] = [
    (await app.locator(part.app).boundingBox())!,
    (await approved.locator(part.approved).boundingBox())!,
  ];
  // Without the bottom edge: the app's sheet goes on, with what the list can do.
  const size = { width: b.width, height: b.height - 24 };
  return [
    await app.screenshot({ clip: { x: a.x, y: a.y, ...size }, scale: "css" }),
    await approved.screenshot({ clip: { x: b.x, y: b.y, ...size }, scale: "css" }),
  ] as const;
}
