/**
 * The demo as journeys: somebody uses Stellar Planner the way its owner does, and everything the
 * app can show comes up on the way. Each step says what is being done, and `covers` names the
 * scenes (scenes.ts) that are to be seen in it; a unit test holds that every scene is in a
 * journey, so nothing can be added to the app that a journey does not pass.
 *
 * A step goes on from where the one before it left the app. What must be different out there (a
 * server that does not answer, another device) is changed while somebody looks at something
 * else, never by putting the app back.
 */
import { addDays } from "@stellar/shared";
import { emitCosmic } from "@stellar/universe/bus";
import { keys, queryClient } from "@/lib/client/cache";
import { currentToday } from "@/lib/client/data/core";
import { type Boot, DEMO_PIN, type World } from "@/lib/client/demo-server";
import { useSync } from "@/lib/client/sync-store";
import { toast, toastError } from "@/lib/client/toast";
import { useUi } from "@/lib/client/ui-store";
import type { Hands } from "./hands";
import { launch, LONG_NAME, phone, sheetOpen } from "./parts";

export interface Step {
  /** What is being done, in a few words. */
  say: string;
  /** The scenes to be seen in it. */
  covers?: string[];
  go?: (h: Hands) => Promise<unknown> | unknown;
  /** How long what it came to is looked at, and how long its words are there before it begins. */
  hold?: number;
  before?: number;
  on?: "phone" | "computer";
  /** It ends with the page itself; the next step is in a new one, opened like this. */
  leaves?: Boot;
}
export interface Journey {
  id: string;
  name: string;
  about: string;
  at: string;
  world?: Partial<World>;
  /** It begins with the app being opened. */
  boot?: Boot;
  /** Its first step is what brings the app on the screen. */
  dark?: boolean;
  on?: "phone" | "computer";
  steps: Step[];
}

const here = (on?: "phone" | "computer") => !on || (on === "phone") === phone();
export const stepsOf = (journey: Journey): Step[] => journey.steps.filter((s) => here(s.on));
export const chapters = (): Journey[] => JOURNEYS.filter((j) => here(j.on));

const there = (css: string) => () => document.querySelector(css) !== null;
const gone = (css: string) => () => document.querySelector(css) === null;
const heading = (text: string) => () =>
  [...document.querySelectorAll("h1")].some((h) => h.textContent?.includes(text));
const row = (name: string) => ({ css: `[data-testid="task-row"][data-task="${name}"]` });
const does = (name: string) => `Complete “${name}”`;
const named = (name: string) => (t: { name: string }) => t.name === name;
const now = () => new Date().toISOString();

const submit = (h: Hands) => h.tap({ css: '[type="submit"]' });
/** Closes the sheet on top, and waits until it has sunk. */
async function shut(h: Hands): Promise<void> {
  const open = document.querySelectorAll('[role="dialog"]').length;
  await h.tap("Close");
  await h.until(() => document.querySelectorAll('[role="dialog"]').length < open);
  await h.wait(350);
}
/** Down (or up) to something, without touching it. */
const lookAt = async (h: Hands, css: string) => {
  await h.bring({ css });
  await h.wait(500);
};
const back = (h: Hands) => h.top();

// ── 1. setup ────────────────────────────────────────────────────────────────
const setup: Journey = {
  id: "setup",
  name: "Setting it up",
  about: "A new planner on your own server, with everything that can go wrong on the way.",
  at: "/setup",
  boot: { world: { silent: true } },
  steps: [
    { say: "The server does not answer yet", covers: ["setup-silent"], hold: 2200 },
    { say: "Trying again", leaves: { world: { ms: 2400 } }, go: (h) => h.tap("Try again") },
    {
      say: "It looks how far you are",
      covers: ["setup-slow", "setup-start"],
      before: 0,
      go: async (h) => {
        await h.until(heading("Stellar Planner"));
        h.world({ ms: 420, keys: "unreachable" });
      },
      hold: 2400,
    },
    { say: "Connecting your Supabase", covers: ["setup-connect"], go: (h) => h.tap("Get started") },
    {
      say: "An address that is not there",
      covers: ["setup-unreachable"],
      go: async (h) => {
        await h.type("Address", "https://databse.example.com");
        await h.type("Public key", "eyJhbGciOiJIUzI1NiJ9.anon.demo");
        await h.type("Secret key", "eyJhbGciOiJIUzI1NiJ9.anon.demo");
        await h.tap("Check and continue");
        await h.find({ css: '[data-testid="checks"]' });
        await h.wait(900);
        await lookAt(h, '[data-testid="checks"]');
      },
      hold: 2600,
    },
    {
      say: "The address is right, a key is not",
      covers: ["setup-wrong-key"],
      go: async (h) => {
        h.world({ keys: "wrong" });
        await h.type("Address", "https://database.example.com");
        await h.tap("Check and continue");
        await h.wait(1500);
        await lookAt(h, '[data-testid="checks"]');
      },
      hold: 2600,
    },
    {
      say: "The keys work, and the tables are being made",
      covers: ["setup-tables"],
      go: async (h) => {
        h.world({ keys: "right", migrate: "drops" });
        await h.type("Secret key", "eyJhbGciOiJIUzI1NiJ9.service.demo");
        await h.tap("Check and continue");
        await h.until(heading("Making the tables"));
      },
      hold: 1800,
    },
    {
      say: "The connection drops half way",
      covers: ["setup-tables-dropped"],
      go: (h) => h.find("Try again"),
      hold: 2400,
    },
    {
      say: "Then a table can't be made",
      covers: ["setup-tables-failed"],
      go: async (h) => {
        h.world({ migrate: "fails" });
        await h.tap("Try again");
        await h.wait(1200);
        await h.find("Try again");
      },
      hold: 2600,
    },
    {
      say: "Without a direct connection it is done by hand",
      covers: ["setup-by-hand"],
      go: async (h) => {
        h.world({ migrate: "by-hand", verified: false });
        await h.tap("Try again");
        await h.find("Verify");
        await h.wait(900);
        await h.tap(/^Copy SQL/);
      },
      hold: 2000,
    },
    {
      say: "The SQL has not been run yet",
      covers: ["setup-by-hand-missing"],
      go: (h) => h.tap("Verify"),
      hold: 2600,
    },
    {
      say: "Now it has",
      covers: ["setup-by-hand-done"],
      go: async (h) => {
        h.world({ verified: true });
        await h.tap("Verify");
        await h.until(there('[data-testid="db-ready"]'));
      },
      hold: 2200,
    },
    {
      say: "A PIN of your own",
      covers: ["setup-pin", "setup-pin-again"],
      go: async (h) => {
        await h.tap("Continue");
        await h.until(heading("Create your PIN"));
        await h.wait(900);
        await h.pin("482915");
        await h.until(heading("Enter it again"));
      },
    },
    {
      say: "Not the same twice",
      covers: ["setup-pin-mismatch"],
      go: (h) => h.pin("482916"),
      hold: 2400,
    },
    {
      say: "Once more, and it fits",
      covers: ["setup-profile"],
      go: async (h) => {
        await h.until(heading("Create your PIN"));
        await h.pin("482915");
        await h.until(heading("Enter it again"));
        await h.wait(400);
        await h.pin("482915");
        await h.until(heading("About you"));
      },
      hold: 2000,
    },
    {
      say: "All set",
      covers: ["setup-done"],
      go: async (h) => {
        await h.tap("Sunday");
        await h.wait(400);
        await h.tap("Monday");
        await h.wait(500);
        await h.tap("Continue");
        await h.until(heading("all set"));
      },
      hold: 2800,
    },
    {
      say: "Into your universe",
      leaves: { world: { empty: true } },
      go: (h) => h.tap("Enter your universe"),
    },
    {
      say: "Everything is still to come",
      covers: ["empty-home"],
      before: 0,
      go: async (h) => {
        await h.sky();
        await h.read();
      },
      hold: 1500,
    },
  ],
};

const setupAgain: Journey = {
  id: "setup-again",
  name: "Setting it up another way",
  about: "With the keys in the environment, and later with a forgotten PIN.",
  at: "/setup",
  world: { env: true, ms: 260 },
  steps: [
    { say: "The server already has a secret of its own", covers: ["setup-start-env"], hold: 2200 },
    {
      say: "And the keys",
      covers: ["setup-connect-env"],
      go: (h) => h.tap("Get started"),
      hold: 2400,
    },
    {
      say: "The checks pass, and the galaxy comes closer",
      covers: ["setup-connected"],
      go: async (h) => {
        await h.tap("Check and continue");
        await h.until(there('[data-testid="db-ready"]'), 30_000);
      },
      hold: 2400,
    },
    {
      say: "Some day the PIN is forgotten",
      covers: ["setup-pin-reset"],
      go: async (h) => {
        h.world({ setup: "reset", resetPin: true });
        await h.again();
        await h.until(heading("Create a new PIN"));
      },
      hold: 2000,
    },
    {
      say: "A new one, and one thing left to do",
      covers: ["setup-done-reset"],
      go: async (h) => {
        await h.pin("482915");
        await h.until(heading("Enter it again"));
        await h.wait(400);
        await h.pin("482915");
        await h.until(heading("all set"));
      },
      hold: 3000,
    },
  ],
};

// ── 2. the first things ─────────────────────────────────────────────────────
const beginnings: Journey = {
  id: "beginnings",
  name: "The first things",
  about: "A planner with nothing in it, and how it fills.",
  at: "/tasks",
  world: { empty: true },
  steps: [
    { say: "Clear skies: no tasks yet", covers: ["empty-today"], hold: 2000 },
    { say: "Nothing at all", covers: ["empty-all"], go: (h) => h.tap("All"), hold: 1700 },
    {
      say: "A month without tasks",
      covers: ["empty-calendar"],
      go: (h) => h.tap("Calendar"),
      hold: 1900,
    },
    {
      say: "No lists yet",
      covers: ["empty-lists"],
      go: async (h) => {
        if (phone()) await h.tap("Lists");
        else await lookAt(h, '[data-testid="task-lists"]');
      },
      hold: 1700,
    },
    {
      say: "The first list",
      covers: ["sheet-list-new"],
      go: async (h) => {
        await h.tap("New task list");
        await sheetOpen(h);
        await h.type("Name", "Groceries");
      },
    },
    {
      say: "With a face of its own",
      covers: ["picker-emoji"],
      go: async (h) => {
        await h.tap(/^Emoji/);
        await h.wait(1500);
        await h.type("Search emoji", "apple");
        await h.wait(900);
        await h.tap(/^red apple$/i);
        await h.wait(700);
        await submit(h);
      },
    },
    {
      say: "A list with nothing in it",
      covers: ["empty-list"],
      go: async (h) => {
        await h.tap(/^Open Groceries/);
        await sheetOpen(h);
      },
      hold: 1800,
    },
    {
      say: "Three things to buy",
      go: async (h) => {
        for (const thing of ["Oat milk", "Lemons", "Olive oil"]) {
          await h.type("Task name", thing);
          await h.tap("Add");
          await h.wait(350);
        }
        await h.wait(700);
        await shut(h);
      },
    },
    {
      say: "No goals, no dates, no birthdate",
      covers: ["empty-goals", "empty-birthdate"],
      go: async (h) => {
        await h.go("goals");
        await h.read();
      },
    },
    {
      say: "A list for goals",
      covers: ["sheet-goal-list-new"],
      go: async (h) => {
        await h.tap("New goal list");
        await sheetOpen(h);
        await h.type("Name", "Health");
        await h.wait(400);
        await submit(h);
      },
    },
    {
      say: "A planet waiting to grow",
      covers: ["empty-goal-list"],
      go: async (h) => {
        await h.tap(/^Open Health/);
        await sheetOpen(h);
      },
      hold: 1900,
    },
    {
      say: "The first goal",
      covers: ["sheet-goal-new"],
      go: async (h) => {
        await h.tap("New goal");
        await sheetOpen(h);
        await h.type({ css: '[data-testid="goal-sheet"] input' }, "Swim across the lake");
      },
    },
    {
      say: "One that is counted, without a total",
      covers: ["sheet-goal-counted", "sheet-goal-invalid"],
      go: async (h) => {
        await h.tap(/^Progress/);
        await h.wait(800);
        await submit(h);
      },
      hold: 1900,
    },
    {
      say: "Now it can grow",
      go: async (h) => {
        await h.type("Total", "20");
        await h.type(/^Unit/, "laps");
        await submit(h);
        await h.until(gone('[data-testid="goal-sheet"]'));
        await h.wait(900);
        await h.tap("Increase Swim across the lake");
        await h.wait(1500);
        await shut(h);
      },
    },
    {
      say: "A date to count down to",
      covers: ["sheet-event-new"],
      go: async (h) => {
        await h.tap("New event");
        await sheetOpen(h);
        await h.type("Name", "Lisbon trip");
        await h.wait(300);
        await h.tap(/^Date/);
        await h.wait(900);
        await h.tap("Next month");
        await h.wait(700);
        const week = '[data-testid="date-picker"] [role="row"]:nth-of-type(4)';
        await h.tap({ css: `${week} [role="gridcell"]:nth-of-type(3)` });
        await h.wait(700);
        if (document.querySelector('[data-testid="date-picker"]')) await h.closeTop();
        await submit(h);
        await h.until(gone('[role="dialog"]'));
      },
      hold: 1900,
    },
    {
      say: "Nothing in orbit",
      covers: ["empty-routines"],
      go: async (h) => {
        await h.go("routines");
        await h.wait(1200);
        await h.tap(/^Manage routines/);
        await h.wait(400);
        await lookAt(h, '[data-testid="manage-routines"] h3, [data-testid="manage-routines"] p');
      },
      hold: 1800,
    },
    {
      say: "A habit for every few days, or some weekdays",
      covers: ["sheet-routine-new", "sheet-routine-interval", "sheet-routine-weekdays"],
      go: async (h) => {
        await h.tap("New routine");
        await sheetOpen(h);
        await h.type("Name", "Stretch");
        await h.tap("Every N days");
        await h.wait(1300);
        await h.tap("Weekdays");
        await h.wait(1300);
      },
    },
    {
      say: "From next week: today is still free",
      covers: ["empty-day"],
      go: async (h) => {
        await h.tap("Every day");
        await h.wait(300);
        await submit(h);
        await h.until(gone('[data-testid="routine-sheet"]'));
        h.edit("sp_routines", (rows) =>
          rows.map((r) => ({ ...r, start_date: addDays(currentToday(), 3) })),
        );
        await h.wait(400);
        await back(h);
      },
      hold: 2000,
    },
    {
      say: "No focus sessions, nothing to block",
      covers: ["empty-sessions", "empty-blocks"],
      go: async (h) => {
        await h.go("focus");
        await h.read();
      },
    },
    {
      say: "Something to keep away",
      covers: ["block-list-new"],
      go: async (h) => {
        await h.tap("Edit lists");
        await sheetOpen(h);
        await h.wait(700);
        await h.tap("New block list");
        await sheetOpen(h);
        await h.type("Name", "News");
        await h.wait(300);
        await submit(h);
      },
      hold: 1700,
    },
  ],
};

// ── 3. opening it ───────────────────────────────────────────────────────────
const opening: Journey = {
  id: "opening",
  name: "Opening the app",
  about: "From the picture on your phone into your own galaxy, and around in it.",
  at: "/",
  dark: true,
  steps: [
    { say: "You tap the icon", covers: ["launch"], before: 0, go: launch, hold: 1600 },
    {
      say: "Your day, over your galaxy",
      covers: ["page-home", "open-again"],
      go: (h) => h.read(),
    },
    {
      say: "Turning it by hand",
      covers: ["sky-turned"],
      go: async (h) => {
        const sky = { css: "[data-universe-stage]" };
        await h.drag(sky, 190, 40, { ms: 1100 });
        await h.wait(1100);
        await h.drag(sky, -130, -70, { ms: 1000 });
      },
      hold: 1700,
    },
    {
      say: "Nearer, and farther",
      covers: ["sky-nearer"],
      go: (h) => h.zoom(),
      hold: 1700,
    },
    {
      say: "Out to the neighbours, and to everything",
      covers: ["looking-around"],
      go: async (h) => {
        for (const reach of ["Neighbours", "Everything", "Galaxy"]) {
          await h.tap(reach);
          await h.wait(2700);
        }
      },
      hold: 600,
    },
    {
      say: "From page to page",
      covers: ["transitions"],
      go: async (h) => {
        for (const page of ["tasks", "goals", "routines", "focus"] as const) {
          await h.go(page);
          await h.wait(700);
        }
        for (const page of ["routines", "goals", "tasks", ""] as const) {
          await h.go(page);
          await h.wait(300);
        }
      },
    },
    {
      say: "In Safari it offers to be installed",
      covers: ["install-hint"],
      on: "phone",
      go: async (h) => {
        h.show({ kind: "install" });
        await h.wait(700);
        await lookAt(h, '[data-testid="install-hint"]');
      },
      hold: 2800,
    },
    {
      say: "Left alone for long, it locks",
      covers: ["lock-inactivity"],
      go: async (h) => {
        h.show(null);
        useUi.getState().setLocked(true);
        await h.find({ css: '[data-testid="inactivity-lock"] h1' });
      },
      hold: 1900,
    },
    {
      say: "Your PIN, and you are where you were",
      covers: ["lock-inactivity-back"],
      go: async (h) => {
        await h.pin(DEMO_PIN);
        await h.until(() => !useUi.getState().locked);
      },
      hold: 2000,
    },
  ],
};

const signIn: Journey = {
  id: "sign-in",
  name: "On a new device",
  about: "The PIN, with all its surprises, and the first flight home.",
  at: "/lock",
  steps: [
    { say: "One owner, one PIN", covers: ["lock"], hold: 2000 },
    { say: "A wrong one", covers: ["lock-wrong"], go: (h) => h.pin("111111"), hold: 2200 },
    {
      say: "A server that takes its time",
      covers: ["lock-slow"],
      go: async (h) => {
        h.world({ ms: 3800 });
        await h.pin("222222");
        await h.wait(3900);
        h.world({ ms: 260 });
      },
      hold: 1500,
    },
    {
      say: "No answer at all",
      covers: ["lock-silent"],
      go: async (h) => {
        h.world({ silent: true });
        await h.pin(DEMO_PIN);
        await h.wait(700);
        h.world({ silent: false, attempts: 1, lockSeconds: 7 });
      },
      hold: 2400,
    },
    {
      say: "Too many attempts, and a moment to wait",
      covers: ["lock-out"],
      go: async (h) => {
        await h.pin("333333");
        await h.wait(8200);
      },
      hold: 500,
    },
    {
      say: "The right one",
      covers: ["lock-right"],
      go: async (h) => {
        h.unload("coming");
        useSync.setState({ fresh: true });
        await h.pin(DEMO_PIN);
        await h.until(() => !window.location.pathname.endsWith("/lock"));
      },
      hold: 1500,
    },
    {
      say: "The first time here: a flight home",
      covers: ["homecoming"],
      before: 0,
      go: async (h) => {
        h.world({ tables: "here" });
        await h.wait(800);
        await h.until(gone('[data-testid="homecoming"]'), 30_000);
      },
      hold: 2600,
    },
  ],
};

// ── 4. a day of tasks ───────────────────────────────────────────────────────
const tasks: Journey = {
  id: "tasks",
  name: "A day of tasks",
  about: "Writing things down, getting them done, and changing your mind.",
  at: "/tasks",
  steps: [
    { say: "What today asks of you", covers: ["page-tasks"], go: (h) => h.read() },
    {
      say: "A new task becomes a star",
      covers: ["task-created"],
      go: async (h) => {
        await h.sky();
        await h.type("Task name", "Look at the stars tonight");
        await h.wait(300);
        await h.tap("Add");
      },
      hold: 3000,
    },
    {
      say: "One with a date and a time",
      covers: ["sheet-quick-date", "sheet-quick-time"],
      go: async (h) => {
        await h.type("Task name", "Pick up the prints");
        await h.tap(/^Due date/);
        await h.wait(1500);
        await h.tap("Add time");
        await h.wait(1800);
        await h.closeTop();
      },
      hold: 700,
    },
    {
      say: "A note, and a list",
      covers: ["sheet-quick-note", "sheet-quick-list"],
      go: async (h) => {
        await h.tap({
          css: '[data-testid="quick-add"] button[aria-haspopup="dialog"]:not([aria-label])',
        });
        await h.wait(900);
        await h.type({ css: '[role="dialog"] textarea' }, "They close at six.");
        await h.wait(500);
        await h.tap("Save");
        await h.wait(700);
        await h.tap("List");
        await h.wait(1500);
        await h.closeTop();
        await h.wait(500);
        await h.tap("Add");
      },
      hold: 2200,
    },
    {
      say: "Yesterday's leftovers move to today",
      covers: ["overdue-postponed"],
      go: (h) => h.tap("Move all to today"),
      hold: 3600,
    },
    {
      say: "A swipe, and it is done",
      covers: ["swipe-right"],
      on: "phone",
      go: (h) => h.drag(row("Reply to the landlord"), 150, 0),
      hold: 3200,
    },
    {
      say: "Done: its star goes out in a blaze",
      covers: ["task-completed"],
      go: (h) => h.tap(does("Review pull requests")),
      hold: 3600,
    },
    {
      say: "Not done after all",
      covers: ["task-uncompleted"],
      go: async (h) => {
        await openDone(h);
        await h.tap("Mark “Morning pages” as not done");
      },
      hold: 2400,
    },
    {
      say: "The other way: another day, or away",
      covers: ["swipe-left"],
      on: "phone",
      go: (h) => h.drag(row("Morning pages"), -170, 0),
      hold: 1900,
    },
    {
      say: "Moved to another day",
      covers: ["sheet-reschedule"],
      go: async (h) => {
        if (phone()) await h.tap(/^Reschedule/);
        else {
          await h.menu(row("Morning pages"));
          await h.wait(1300);
          await h.tap({ css: '[role="menu"] [role="menuitem"]:nth-of-type(3)' });
        }
        await h.wait(1500);
        await h.closeTop();
      },
    },
    {
      say: "The menu of a row",
      covers: ["menu-task"],
      on: "computer",
      go: async (h) => {
        await h.menu(row("Plan the week"));
        await h.wait(1800);
        await h.key("Escape");
      },
      hold: 700,
    },
    {
      say: "All the way, and it is deleted",
      covers: ["swipe-away"],
      on: "phone",
      go: (h) => h.drag(row("Morning pages"), -290, 0, { ms: 1100 }),
      hold: 3000,
    },
    {
      say: "Everything about a task",
      covers: ["sheet-task", "sheet-task-date"],
      go: async (h) => {
        await h.tap(/^Edit Call the dentist/);
        await sheetOpen(h);
        await h.wait(1300);
        await h.tap(/^Due date/);
        await h.wait(1600);
        if (!document.querySelector('[data-testid="time-wheel"]')) await h.tap("3:30 PM");
        await h.wait(1500);
        await h.closeTop();
        await h.wait(400);
        await h.tap("Save");
        await h.until(gone('[role="dialog"]'));
      },
      hold: 900,
    },
    {
      say: "A sheet can be pulled away",
      covers: ["pulled-sheet"],
      on: "phone",
      go: async (h) => {
        await h.tap(/^Edit Plan the week/);
        await sheetOpen(h);
        await h.wait(700);
        await h.drag({ css: "[data-sheet-grabber]" }, 0, 420, { ms: 620 });
        // Where a script can't make a touch (WebKit on a computer) it is still there.
        if (!(await h.until(gone('[role="dialog"]'), 1500))) await shut(h);
      },
      hold: 1000,
    },
    {
      say: "Deleted, and brought back",
      covers: ["task-deleted", "toast-undo"],
      go: async (h) => {
        await h.tap(/^Edit Pick up the prints/);
        await sheetOpen(h);
        await h.wait(500);
        await h.tap("Delete");
        await h.wait(2600);
        await h.tap("Undo");
      },
      hold: 2400,
    },
    {
      say: "A long name, held to be read",
      covers: ["text-held"],
      on: "phone",
      go: async (h) => {
        rename(h, "Call the dentist");
        await h.wait(600);
        await h.drag({ css: `[data-task^="Call the insurance"] button.flex-1` }, 0, 0, {
          hold: 900,
        });
      },
      hold: 2600,
    },
    {
      say: "A long name, under the mouse",
      covers: ["text-hovered"],
      on: "computer",
      go: async (h) => {
        rename(h, "Call the dentist");
        await h.wait(600);
        await h.hover({ css: `[data-task^="Call the insurance"] .truncate` });
        await h.until(there(".sp-tip"));
      },
      hold: 2800,
    },
    {
      say: "The last one, and the arms light up",
      covers: ["tasks-cleared"],
      go: async (h) => {
        for (let i = 0; i < 8; i++) {
          const open = document.querySelector(
            '[data-testid="today-tab"] [role="checkbox"][aria-checked="false"]',
          );
          if (!open) break;
          await h.tap({
            css: '[data-testid="today-tab"] [role="checkbox"][aria-checked="false"]',
          });
          await h.wait(1500);
        }
      },
      hold: 4600,
    },
  ],
};
/** What is done is behind its own line, unless it is open. */
async function openDone(h: Hands): Promise<void> {
  if (!document.querySelector('[aria-label^="Mark “Morning pages"]')) await h.tap(/^Done · /);
  await h.wait(700);
}
const rename = (h: Hands, name: string) =>
  h.edit("sp_tasks", (rows) =>
    rows.map((t) =>
      t.name === name
        ? { ...t, name: LONG_NAME, description: "Have the policy number at hand, and the photos." }
        : t,
    ),
  );

const planning: Journey = {
  id: "planning",
  name: "Planning ahead",
  about: "The whole list, the calendar, and lists of your own.",
  at: "/tasks",
  steps: [
    {
      say: "Everything, by when it is due",
      covers: ["page-tasks-all", "transitions-tabs"],
      go: async (h) => {
        await h.tap("All");
        await h.wait(1200);
        await h.read();
      },
    },
    {
      say: "The month",
      covers: ["page-tasks-calendar"],
      go: async (h) => {
        await h.tap("Calendar");
        await h.wait(1600);
        await h.tap("Next month");
        await h.wait(1100);
        await h.tap("Previous month");
      },
    },
    {
      say: "The week, and a task onto another day",
      covers: ["page-week", "day-to-day"],
      on: "computer",
      go: async (h) => {
        await h.tap("Week");
        await h.wait(1500);
        await h.tap("Month");
        await h.wait(900);
        const pill = '[data-testid="calendar-pill"]';
        const cell = (await h.find({ css: pill })).closest('[role="gridcell"]');
        await h.drag({ css: pill }, (cell?.getBoundingClientRect().width ?? 120) * 2, 0, {
          ms: 1100,
        });
      },
    },
    {
      say: "Lists for everything else",
      covers: ["page-tasks-lists"],
      go: async (h) => {
        if (phone()) await h.tap("Lists");
        else await lookAt(h, '[data-testid="task-lists"]');
      },
      hold: 1700,
    },
    {
      say: "In another order",
      covers: ["lists-reordered"],
      go: async (h) => {
        const [one, two] = [...document.querySelectorAll('[data-testid="list-card"]')]
          .filter((el) => el.getClientRects().length > 0)
          .map((el) => el.getBoundingClientRect());
        if (!one || !two) return;
        const hold = phone() ? "" : ' [aria-label^="Reorder"]';
        await h.drag(
          { css: `[data-testid="list-card"]${hold}` },
          two.left - one.left,
          two.top - one.top,
          { hold: 420, ms: 1100 },
        );
      },
      hold: 1600,
    },
    {
      say: "What is in one",
      covers: ["page-list"],
      go: async (h) => {
        await h.tap(/^Open Groceries/);
        await sheetOpen(h);
        await h.wait(900);
        await h.tap(does("Lemons"));
      },
      hold: 2000,
    },
    {
      say: "A new name for it",
      covers: ["sheet-list-edit"],
      go: async (h) => {
        await h.tap("Edit list");
        await sheetOpen(h);
        await h.type("Name", "The market");
        await h.wait(400);
        await h.tap("Save");
        await h.wait(900);
      },
      hold: 1200,
    },
    {
      say: "Or without it",
      covers: ["sheet-list-delete"],
      go: async (h) => {
        await h.tap("Edit list");
        await sheetOpen(h);
        await h.tap("Delete");
        await h.wait(1900);
        await h.tap(/^Delete/);
      },
      hold: 2400,
    },
  ],
};

// ── 5. goals ────────────────────────────────────────────────────────────────
const goals: Journey = {
  id: "goals",
  name: "Reaching for something",
  about: "Dates to count down to, goals that grow, and what happens when one is reached.",
  at: "/goals",
  steps: [
    { say: "Your day, your year, your life", covers: ["page-goals"], go: (h) => h.read() },
    {
      say: "The next date you look forward to",
      covers: ["sheet-event-edit"],
      go: async (h) => {
        await h.tap({ css: '[data-testid="event-featured"], [data-testid="event-item"]' });
        await sheetOpen(h);
        await h.wait(1500);
        await shut(h);
      },
    },
    {
      say: "And when it is here",
      covers: ["event-arrived"],
      go: async (h) => {
        await back(h);
        await h.sky();
        emitCosmic({ type: "event_arrived", id: h.rows("sp_events")[0]!.id });
      },
      hold: 6200,
    },
    {
      say: "A list of goals",
      covers: ["page-goal-list"],
      go: async (h) => {
        await h.tap(/^Open Health/);
        await sheetOpen(h);
      },
      hold: 1800,
    },
    {
      say: "Changing one",
      covers: ["sheet-goal-edit"],
      go: async (h) => {
        await h.tap({
          css: '[data-testid="goal-row"] button:not([role="checkbox"]):not([aria-label^="Reorder"])',
        });
        await sheetOpen(h);
        await h.wait(1500);
        await shut(h);
      },
    },
    {
      say: "And the list itself",
      covers: ["sheet-goal-list-edit"],
      go: async (h) => {
        await h.tap("Edit goal list");
        await sheetOpen(h);
        await h.wait(1500);
        await shut(h);
        await shut(h);
      },
    },
    {
      say: "A step towards a goal",
      covers: ["goal-progress"],
      go: async (h) => {
        await h.tap(/^Open Learning/);
        await sheetOpen(h);
        await h.tap("Increase Read 12 books");
        await h.wait(1600);
        await h.tap("Increase Read 12 books");
      },
      hold: 2400,
    },
    {
      say: "Reached: two galaxies become one",
      covers: ["goal-completed"],
      go: (h) => h.tap(does("Give a talk")),
      hold: 12_500,
    },
  ],
};

// ── 6. routines ─────────────────────────────────────────────────────────────
const routines: Journey = {
  id: "routines",
  name: "Every day a little",
  about: "Habits, their streaks, and a day that is whole.",
  at: "/routines",
  steps: [
    { say: "Today, and the month so far", covers: ["page-routines"], go: (h) => h.read() },
    {
      say: "One done",
      covers: ["routine-checked"],
      go: async (h) => {
        h.edit("sp_routine_logs", (rows) => rows.filter((l) => l.date !== currentToday()));
        await h.sky();
        await h.tap(/^Complete “.*Meditate”/);
      },
      hold: 2600,
    },
    {
      say: "Counted ones, by tapping or typing",
      covers: ["typing-amount"],
      go: async (h) => {
        await h.tap(/^Increase .*Drink water/);
        await h.wait(700);
        await h.tap(/^Increase .*Drink water/);
        await h.wait(900);
        await h.tap(/^Drink water: .*Tap to type a value/);
        await h.wait(700);
        await h.type({ css: 'main [data-testid="day-panel"] input' }, "8");
        await h.key("Enter");
      },
      hold: 2200,
    },
    {
      say: "The last one: the day is whole",
      covers: ["routine-day-complete"],
      go: async (h) => {
        const open = 'main [data-testid="day-panel"] [role="checkbox"][aria-checked="false"]';
        for (let i = 0; i < 4 && document.querySelector(open); i++) {
          await h.tap({ css: open });
          await h.wait(1400);
        }
        await h.tap(/^Read: .*Tap to type a value/);
        await h.wait(700);
        await h.type({ css: 'main [data-testid="day-panel"] input' }, "20");
        await h.key("Enter");
      },
      hold: 6000,
    },
    {
      say: "A day in the past",
      covers: ["sheet-day"],
      go: async (h) => {
        await h.day(-1);
        await h.wait(2000);
        if (document.querySelector('[role="dialog"]')) await h.closeTop();
      },
      hold: 700,
    },
    {
      say: "All your routines",
      covers: ["sheet-routines"],
      go: async (h) => {
        await h.tap(/^Manage routines/);
      },
      hold: 1500,
    },
    {
      say: "More water from now on",
      covers: ["sheet-routine-edit"],
      go: async (h) => {
        await h.tap("Edit Drink water");
        await sheetOpen(h);
        await h.wait(700);
        await h.type("Daily total", "10");
        await h.wait(1000);
      },
    },
    {
      say: "Or none at all?",
      covers: ["sheet-routine-delete"],
      go: async (h) => {
        await h.tap("Delete");
        await h.wait(2000);
        await h.tap(/^(Cancel|Keep it)$/);
        await h.wait(700);
        await shut(h);
      },
    },
  ],
};

// ── 7. focus ────────────────────────────────────────────────────────────────
const focus: Journey = {
  id: "focus",
  name: "Time to focus",
  about: "One timer for every device, with the galaxy gathered around it.",
  at: "/focus",
  steps: [
    { say: "The timer, and how it has been going", covers: ["page-focus"], go: (h) => h.read() },
    {
      say: "Thirty days of it",
      covers: ["focus-stats"],
      on: "computer",
      go: async (h) => {
        await h.tap({ css: '[aria-label="Chart range"] [role="radio"]:last-of-type' });
        await h.wait(1400);
      },
    },
    {
      say: "How long, how often",
      covers: ["focus-settings"],
      go: async (h) => {
        await h.tap("Timer settings");
        await sheetOpen(h);
        await h.wait(700);
        await h.read();
        await shut(h);
      },
    },
    {
      say: "What is kept away meanwhile",
      covers: ["block-lists", "block-list-sites"],
      go: async (h) => {
        await h.tap("Edit lists");
        await h.wait(1200);
        await h.tap({ css: '[data-testid="block-list"] button' });
        await h.wait(1300);
      },
    },
    {
      say: "Something that is not a site",
      covers: ["block-list-invalid"],
      go: async (h) => {
        await h.type({ css: '[data-testid="block-list"] textarea' }, "not a site");
        await h.tap("Add");
        await h.wait(2000);
        await h.type({ css: '[data-testid="block-list"] textarea' }, "news.example.com");
        await h.tap("Add");
        await h.wait(1300);
        if (document.querySelector('[role="dialog"]')) await h.closeTop();
        await back(h);
      },
      hold: 600,
    },
    {
      say: "Light gathers, and it begins",
      covers: ["focus-start"],
      go: async (h) => {
        await h.sky();
        await h.tap("Start focus");
      },
      hold: 3600,
    },
    {
      say: "A pause: the light draws back",
      covers: ["focus-paused"],
      go: (h) => h.tap("Pause"),
      hold: 2800,
    },
    {
      say: "And on again",
      covers: ["focus-resumed"],
      go: (h) => h.tap("Resume"),
      hold: 2200,
    },
    {
      say: "Left alone, only the timer stays",
      covers: ["focus-cinema"],
      go: async (h) => {
        await h.until(() => document.documentElement.hasAttribute("data-cinema"), 14_000);
        await h.wait(2600);
        await h.tap("Pause");
        await h.wait(1900);
        await h.tap("Resume");
        await h.wait(1900);
        await h.touchPage();
      },
      hold: 1200,
    },
    {
      say: "The whole screen for it",
      covers: ["focus-fullscreen"],
      go: async (h) => {
        await h.tap("Fullscreen");
        await h.wait(3000);
        await h.tap("Exit fullscreen");
      },
      hold: 1200,
    },
    {
      say: "The last seconds, and the end",
      covers: ["focus-ends"],
      go: async (h) => {
        await back(h);
        h.timer({ left: 7 });
        await h.until(() => document.querySelector('[data-status="awaiting"]') !== null, 14_000);
      },
      hold: 4200,
    },
    {
      say: "A break: light settles like snow",
      covers: ["focus-break"],
      go: (h) => h.tap("Start short break"),
      hold: 3600,
    },
    {
      say: "The break is over",
      covers: ["focus-break-ends"],
      go: async (h) => {
        h.timer({ left: 4, phase: "short_break", phase_total_ms: 300_000 });
        await h.wait(5200);
      },
      hold: 1600,
    },
    {
      say: "Another round, skipped",
      covers: ["focus-skip"],
      go: async (h) => {
        await h.tap("Start focus");
        await h.wait(1800);
        await h.tap("Skip phase");
      },
      hold: 1900,
    },
    {
      say: "After four rounds, the long break",
      covers: ["focus-long-break"],
      go: async (h) => {
        h.timer({ left: 2, round: 4 });
        await h.wait(3600);
        await h.tap("Start long break");
      },
      hold: 2600,
    },
    {
      say: "Enough for today: embers",
      covers: ["focus-end-session"],
      go: (h) => h.tap("End session"),
      hold: 3600,
    },
    {
      say: "Begun, and off to another page",
      covers: ["home-focus-started", "home-focus-break"],
      go: async (h) => {
        await h.go("");
        await h.sky();
        emitCosmic({ type: "focus_started" });
        await h.wait(3600);
        emitCosmic({ type: "focus_break" });
      },
      hold: 3600,
    },
    {
      say: "Its end reaches you there, too",
      covers: ["focus-ends-elsewhere", "home-focus-completed"],
      go: async (h) => {
        h.timer({ left: 3 });
        await h.wait(3400);
      },
      hold: 5200,
    },
  ],
};

// ── 8. every device ─────────────────────────────────────────────────────────
const devices: Journey = {
  id: "devices",
  name: "All your devices at once",
  about: "You only watch. Everything here is done on your iPhone and in your browser's extension.",
  at: "/",
  steps: [
    {
      say: "Your iPhone comes into the sky",
      covers: ["afar-joined"],
      go: async (h) => {
        const all = queryClient.getQueryData<{ data: { id: string }[] }>(keys.devices);
        const but = (id: string) =>
          all &&
          queryClient.setQueryData(keys.devices, {
            ...all,
            data: all.data.filter((d) => d.id !== id),
          });
        but("demo-1");
        await h.sky();
        await h.wait(900);
        if (all) queryClient.setQueryData(keys.devices, all);
        await h.wait(300);
        emitCosmic({ type: "device_joined", device: "demo-1" });
      },
      hold: 3200,
    },
    {
      say: "It adds a task",
      covers: ["afar-created"],
      go: async (h) => {
        const like = h.rows("sp_tasks").find(named("Plan the week"))!;
        await h.made("sp_tasks", { ...like, name: "Bring the umbrella", description: null });
      },
      hold: 3000,
    },
    {
      say: "It gives one another name",
      covers: ["afar-changed"],
      go: (h) =>
        h.afar("sp_tasks", named("Bring the umbrella"), { name: "Bring the big umbrella" }),
      hold: 2800,
    },
    {
      say: "It does one: light falls on the row",
      covers: ["afar-completed"],
      go: (h) =>
        h.afar("sp_tasks", named("Call the dentist"), { completed: true, completed_at: now() }),
      hold: 3400,
    },
    {
      say: "The extension does one at the same time",
      go: async (h) => {
        await h.afar(
          "sp_tasks",
          named("Review pull requests"),
          { completed: true, completed_at: now() },
          2,
        );
        await h.wait(350);
        await h.afar("sp_tasks", named("Bring the big umbrella"), {
          completed: true,
          completed_at: now(),
        });
      },
      hold: 3600,
    },
    {
      say: "It takes one back",
      covers: ["afar-uncompleted"],
      go: async (h) => {
        await h.go("tasks");
        await h.afar("sp_tasks", named("Morning pages"), { completed: false, completed_at: null });
      },
      hold: 2400,
    },
    {
      say: "It moves the overdue ones",
      covers: ["afar-postponed"],
      go: (h) => h.afar("sp_tasks", named("Reply to the landlord"), { due_date: currentToday() }),
      hold: 3600,
    },
    {
      say: "It deletes one",
      covers: ["afar-deleted"],
      go: (h) => h.afar("sp_tasks", named("Morning pages"), { deleted_at: now() }),
      hold: 3000,
    },
    {
      say: "It moves a goal on",
      covers: ["afar-progress"],
      go: async (h) => {
        await h.go("goals");
        await h.tap(/^Open Learning/);
        await sheetOpen(h);
        await h.afar("sp_goals", named("Read 12 books"), { current_amount: 9 });
      },
      hold: 2800,
    },
    {
      say: "It reaches one",
      covers: ["afar-goal"],
      go: async (h) => {
        await shut(h);
        // The page steps aside for whoever only looks on, not for a hand that was just here.
        const left = performance.now();
        await h.until(() => performance.now() - left > 4200);
        await h.afar("sp_goals", named("Give a talk"), { completed: true, completed_at: now() });
      },
      hold: 12_500,
    },
    {
      say: "It checks a routine",
      covers: ["afar-routine"],
      go: async (h) => {
        const today = currentToday();
        const routine = h.rows("sp_routines")[0]!;
        const mine = (l: { routine_id: string; date: string }) =>
          l.routine_id === routine.id && l.date === today;
        h.edit("sp_routine_logs", (rows) => [
          ...rows.filter((l) => !mine(l)),
          { ...rows[0]!, routine_id: routine.id, date: today, amount: 0, completed: false },
        ]);
        await h.go("routines");
        await h.afar("sp_routine_logs", mine, { completed: true });
      },
      hold: 2800,
    },
    {
      say: "The extension starts the timer",
      covers: ["afar-focus"],
      go: async (h) => {
        await h.go("focus");
        await h.sky();
        h.timer({ left: 25 * 60, changed_by: "demo-2" });
      },
      hold: 3400,
    },
    {
      say: "The iPhone pauses it, and goes on",
      covers: ["afar-focus-paused"],
      go: async (h) => {
        h.timer({
          status: "paused",
          phase_ends_at: null,
          paused_remaining_ms: 25 * 60_000 - 4000,
          changed_by: "demo-1",
        });
        await h.wait(2800);
        h.timer({ left: 25 * 60 - 4, changed_by: "demo-1" });
      },
      hold: 2600,
    },
    {
      say: "And changes a setting",
      covers: ["afar-setting"],
      go: async (h) => {
        await h.go("");
        await h.elsewhere(1, "settings");
        await h.wait(1500);
        await h.elsewhere(2, "focus-settings");
      },
      hold: 2800,
    },
  ],
};

// ── 9. a bad connection ─────────────────────────────────────────────────────
const PAGES = ["", "tasks", "goals", "routines", "focus", "settings"] as const;
const PAGE_NAME = ["home", "tasks", "goals", "routines", "focus", "settings"];
const TABS = [
  ["All", "tasks-all"],
  ["Calendar", "tasks-calendar"],
  ["Lists", "tasks-lists"],
] as const;
/** Every page and every tab, each coming without what it needs. */
async function eachPage(
  h: Hands,
  how: { arrive: (h: Hands) => void; there: (h: Hands) => Promise<void> },
  from = 0,
): Promise<void> {
  for (const page of PAGES.slice(from)) {
    h.next(() => how.arrive(h));
    await h.go(page);
    await how.there(h);
    if (page !== "tasks") continue;
    for (const [tab] of TABS) {
      if (tab === "Lists" && !phone()) continue;
      await h.tap(tab);
      how.arrive(h);
      await how.there(h);
    }
  }
}
const slow: Journey = {
  id: "slow",
  name: "A slow connection",
  about: "Pages keep their shape in dust, and a comet passes until the light arrives.",
  at: "/",
  boot: { world: { tables: "coming" } },
  steps: [
    {
      say: "Nothing here yet, only its shape",
      covers: ["first-open", "waiting-home"],
      before: 0,
      go: async (h) => {
        await h.wait(3600);
        h.world({ tables: "here" });
      },
      hold: 2200,
    },
    {
      say: "The same on every page",
      covers: [
        ...PAGE_NAME.slice(1).map((n) => `waiting-${n}`),
        ...TABS.map(([, n]) => `waiting-${n}`),
      ],
      go: (h) =>
        eachPage(
          h,
          {
            arrive: () => h.unload("coming"),
            there: async () => {
              await h.wait(2100);
              h.world({ tables: "here" });
              await h.wait(1900);
            },
          },
          1,
        ),
      hold: 500,
    },
  ],
};
const lost: Journey = {
  id: "lost",
  name: "No answer",
  about: "The server is gone. The app stays, says so once, and goes on trying.",
  at: "/",
  boot: { world: { tables: "coming" } },
  steps: [
    {
      say: "The comet burns out",
      covers: ["lost-home"],
      before: 0,
      go: async (h) => {
        await h.wait(2000);
        h.world({ tables: "lost" });
        await h.find("Try now");
      },
      hold: 2800,
    },
    {
      say: "You can still look around",
      covers: [...PAGE_NAME.slice(1).map((n) => `lost-${n}`), ...TABS.map(([, n]) => `lost-${n}`)],
      go: (h) => eachPage(h, { arrive: () => {}, there: () => h.wait(1500) }, 1),
      hold: 300,
    },
    {
      say: "Trying now, in vain",
      go: async (h) => {
        await h.go("tasks");
        await h.tap("Try now");
      },
      hold: 2200,
    },
    {
      say: "An answer after all",
      covers: ["lost-healed"],
      go: async (h) => {
        h.world({ tables: "here" });
        await h.tap("Try now");
        await h.until(gone('[data-testid="data-failed"]'));
      },
      hold: 2800,
    },
  ],
};
const offline: Journey = {
  id: "offline",
  name: "On a train",
  about: "Without a signal everything works. What you do waits, and goes up later.",
  at: "/tasks",
  steps: [
    {
      say: "The signal is gone",
      covers: ["offline"],
      go: async (h) => {
        await h.sky();
        h.sync({ online: false });
      },
      hold: 2600,
    },
    {
      say: "What you do now is marked: it waits",
      covers: ["offline-waiting"],
      go: async (h) => {
        await h.tap(does("Plan the week"));
        await h.wait(900);
        await h.tap(does("Review pull requests"));
        await h.wait(900);
        await h.type("Task name", "Written on a train");
        await h.tap("Add");
      },
      hold: 2400,
    },
    {
      say: "Back: one light after another goes up",
      covers: ["online-again"],
      go: async (h) => {
        h.sync({ online: true });
        await h.wait(1000);
        h.sync({ pending: 0, waiting: new Set() });
      },
      hold: 4200,
    },
    {
      say: "Reconnecting, seen in the sidebar only",
      covers: ["reconnecting"],
      on: "computer",
      go: async (h) => {
        h.sync({ realtime: "disconnected" });
        await h.wait(2600);
        h.sync({ realtime: "connected" });
      },
    },
    {
      say: "A change the server refused",
      covers: ["rejected"],
      go: () => void toastError("That change couldn't be saved. Your data has been refreshed."),
      hold: 3000,
    },
  ],
};

// ── 10. settings ────────────────────────────────────────────────────────────
const toSection = async (h: Hands, name: string, id: string) => {
  if (window.scrollY > 200) await back(h);
  await h.tap(name);
  const top = () => document.getElementById(id)!.getBoundingClientRect().top;
  let was = NaN;
  await h.until(() => {
    const at = top();
    const rests = at === was && at < window.innerHeight / 2;
    was = at;
    return rests;
  }, 4000);
  await h.wait(700);
};
const settings: Journey = {
  id: "settings",
  name: "Making it yours",
  about: "Settings, from the look of the sky to the keys of the house.",
  at: "/settings",
  world: { push: "off", ms: 420 },
  steps: [
    {
      say: "All of it, once through",
      covers: ["page-settings", "compact-title", "connection", "data", "extension-section"],
      go: (h) => h.read(),
    },
    {
      say: "Straight to a section",
      covers: ["settings-jump"],
      go: (h) => toSection(h, "Devices", "devices"),
      hold: 1300,
    },
    {
      say: "Years of old devices",
      covers: ["settings-devices-many"],
      go: async (h) => {
        h.devices(true);
        await h.wait(1700);
        await lookAt(h, "#devices");
      },
      hold: 1700,
    },
    {
      say: "One of them signs out",
      covers: ["settings-device"],
      go: async (h) => {
        await h.tap("Revoke iPhone");
        await h.wait(2000);
        await h.closeTop();
      },
      hold: 700,
    },
    {
      say: "Without a connection string they can't",
      covers: ["settings-devices-only"],
      go: async (h) => {
        h.world({ database: false });
        h.refresh(keys.devices);
        await h.wait(700);
        await lookAt(h, "#devices");
      },
      hold: 2300,
    },
    {
      say: "The sky, richer or lighter",
      go: async (h) => {
        h.world({ database: true });
        h.refresh(keys.devices);
        await toSection(h, "Sky", "sky");
        for (const name of [/neighbours|around/i, /other devices|devices do/i]) {
          const at = [...document.querySelectorAll('#sky [role="switch"]')].find((s) =>
            name.test(s.getAttribute("aria-label") ?? ""),
          );
          if (!at) continue;
          await h.tap(at.getAttribute("aria-label")!);
          await h.wait(1000);
          await h.tap(at.getAttribute("aria-label")!);
          await h.wait(700);
        }
      },
    },
    {
      say: "Notifications: off, and on",
      covers: ["push-off", "push-on"],
      go: async (h) => {
        await toSection(h, "Notifications", "notifications");
        await h.wait(900);
        await h.tap({ css: '#notifications [role="switch"]' });
        await h.wait(1500);
      },
    },
    {
      say: "A test that arrives, is outdated, is refused",
      covers: ["push-test-arrives", "push-test-outdated", "push-test-refused"],
      go: async (h) => {
        for (const pushTest of ["arrives", "outdated", "refused"] as const) {
          h.world({ pushTest });
          await h.tap("Send");
          await h.wait(2800);
        }
      },
    },
    {
      say: "Blocked, not installed, not supported",
      covers: ["push-blocked", "push-install", "push-unsupported"],
      go: async (h) => {
        for (const push of ["blocked", "needs-install", "unsupported"] as const) {
          h.world({ push });
          document.dispatchEvent(new Event("visibilitychange"));
          await h.wait(2600);
        }
        h.world({ push: "on" });
        document.dispatchEvent(new Event("visibilitychange"));
      },
    },
    {
      say: "The key for an iPhone app",
      covers: ["apple-key", "apple-key-saved"],
      go: async (h) => {
        await h.tap(/^iPhone app/);
        await sheetOpen(h);
        await h.wait(1800);
        await h.closeTop();
        await h.wait(500);
        h.world({ apple: true });
        h.refresh(["apple-push"]);
        await h.wait(700);
        await h.tap(/^iPhone app/);
        await sheetOpen(h);
        await h.wait(1800);
        await h.closeTop();
      },
      hold: 600,
    },
    {
      say: "Another PIN, not the same twice",
      covers: ["pin-change", "pin-change-mismatch"],
      go: async (h) => {
        await h.tap(/^Change PIN/);
        await sheetOpen(h);
        await h.wait(600);
        await h.pin(DEMO_PIN);
        await h.wait(700);
        await h.pin("482915");
        await h.wait(700);
        await h.pin("482916");
      },
      hold: 2400,
    },
    {
      say: "And now it is",
      covers: ["pin-changed"],
      go: async (h) => {
        await h.pin("482915");
        await h.wait(700);
        await h.pin("482915");
        await h.until(gone('[role="dialog"]'));
      },
      hold: 2600,
    },
    {
      say: "Keys for scripts of your own",
      covers: ["tokens", "tokens-none"],
      go: async (h) => {
        await lookAt(h, "#tokens");
        await h.wait(1200);
        h.tokens(false);
        await h.wait(1900);
        h.tokens(true);
      },
      hold: 1200,
    },
    {
      say: "A new one, shown once",
      covers: ["token-made"],
      go: async (h) => {
        await h.type({ css: "#token-name" }, "Weekly review script");
        await h.tap("Make a token");
        await h.find("Copy token");
        await h.wait(600);
        await h.tap("Copy token");
      },
      hold: 2400,
    },
    {
      say: "An old one, taken away",
      covers: ["token-revoke"],
      go: async (h) => {
        await h.tap("Revoke Morning Shortcut");
        await h.wait(2000);
        await h.closeTop();
      },
      hold: 700,
    },
    {
      say: "The connection, tested",
      covers: ["connection-tested"],
      go: async (h) => {
        await toSection(h, "Connection", "connection");
        await h.tap("Test connection");
      },
      hold: 2800,
    },
    {
      say: "And when Supabase is gone",
      covers: ["connection-gone"],
      go: async (h) => {
        h.world({ connection: "gone", keys: "unreachable" });
        await h.tap("Test connection");
      },
      hold: 3000,
    },
    {
      say: "Tables to bring up to date",
      covers: ["connection-behind", "connection-migrated"],
      go: async (h) => {
        h.world({ connection: "behind", keys: "right", ms: 90 });
        h.refresh(["connection"]);
        await h.wait(700);
        await lookAt(h, '[data-testid="connection"]');
        await h.wait(1500);
        h.world({ connection: "good" });
        await h.tap("Run migrations");
      },
      hold: 3000,
    },
    {
      say: "By hand, where there is no way in",
      covers: ["connection-by-hand", "connection-reset-pin"],
      go: async (h) => {
        h.world({ migrate: "by-hand", database: false, resetPin: true });
        h.refresh(["connection"]);
        await h.wait(700);
        await h.tap("Run migrations");
        await sheetOpen(h);
        await h.wait(1700);
        await shut(h);
        await lookAt(h, '[data-testid="connection"]');
      },
      hold: 1600,
    },
    {
      say: "Bringing in a file",
      covers: ["import"],
      go: async (h) => {
        h.world({ migrate: "works", database: true, resetPin: false, ms: 260 });
        h.refresh(["connection"]);
        await h.file();
        await h.wait(2000);
        await h.tap("Cancel");
      },
    },
    {
      say: "Every kind of message",
      covers: ["toast-tones"],
      go: async (h) => {
        toast("Selected. Copy it from here.", { duration: 60_000 });
        await h.wait(900);
        toast("PIN changed", { tone: "success", duration: 60_000 });
        await h.wait(900);
        toast("Could not export your data. Try again.", { tone: "error", duration: 60_000 });
        await h.wait(1900);
        toast("You're offline. Keep going.", { tone: "quiet", duration: 60_000 });
        await h.wait(2200);
        h.quiet();
      },
      hold: 700,
    },
    {
      say: "Signing out everywhere?",
      covers: ["sign-out-everywhere"],
      go: async (h) => {
        await h.tap("Sign out everywhere");
        await h.wait(2000);
        await h.closeTop();
      },
      hold: 500,
    },
    {
      say: "Signing out while something waits",
      covers: ["sign-out-unsynced"],
      go: async (h) => {
        h.sync({ pending: 3 });
        await h.tap("Sign out");
        await h.wait(2300);
        await h.closeTop();
        h.sync({ pending: 0 });
      },
      hold: 500,
    },
    {
      say: "Signing out",
      leaves: {},
      go: (h) => h.tap("Sign out"),
    },
    { say: "Good night", covers: ["sign-out"], before: 0, hold: 2600 },
  ],
};

// ── 11. in the browser of a computer ────────────────────────────────────────
const extension: Journey = {
  id: "extension",
  name: "In your browser",
  about: "The extension: the same timer in the toolbar, and no way to the sites you block.",
  at: "/focus",
  on: "computer",
  steps: [
    {
      say: "Looking for your planner: nobody there",
      covers: ["popup-find", "popup-silent"],
      go: async (h) => {
        h.world({ silent: true, attempts: 1, lockSeconds: 5 });
        await h.popup({ status: "disconnected" });
        await h.wait(700);
        await h.inside("input", "planner.example.com");
        await h.inside("Connect");
      },
      hold: 2600,
    },
    {
      say: "Found: now your PIN, once too often wrong",
      covers: ["popup-pin", "popup-locked"],
      go: async (h) => {
        h.world({ silent: false });
        await h.inside("Connect");
        await h.wait(1300);
        for (const digit of "111111") await h.inside(digit);
        await h.wait(6500);
      },
      hold: 500,
    },
    {
      say: "Connected, and ready when you are",
      covers: ["popup-ready"],
      go: async (h) => {
        for (const digit of DEMO_PIN) await h.inside(digit);
        await h.wait(1200);
      },
      hold: 2400,
    },
    {
      say: "Opened before it has the timer",
      covers: ["popup-fetching"],
      go: (h) => h.popup({ fetched: false }),
      hold: 2200,
    },
    {
      say: "Focusing",
      covers: ["popup-focus"],
      go: async (h) => {
        h.timer({ left: 14 * 60 });
        await h.popup({});
      },
      hold: 2400,
    },
    {
      say: "Paused",
      covers: ["popup-paused"],
      go: (h) =>
        h.timer({
          left: 14 * 60,
          status: "paused",
          phase_ends_at: null,
          paused_remaining_ms: 14 * 60_000,
        }),
      hold: 2200,
    },
    {
      say: "Waiting for the break",
      covers: ["popup-waiting"],
      go: (h) =>
        h.timer({
          status: "awaiting",
          phase: "short_break",
          phase_started_at: null,
          phase_ends_at: null,
          phase_total_ms: 300_000,
        }),
      hold: 2200,
    },
    {
      say: "On a break",
      covers: ["popup-break"],
      go: (h) => h.timer({ left: 200, phase: "short_break", phase_total_ms: 300_000 }),
      hold: 2200,
    },
    {
      say: "Offline, and it goes on counting",
      covers: ["popup-offline"],
      go: async (h) => {
        h.timer({ left: 14 * 60 });
        await h.popup({ status: "offline" });
      },
      hold: 2200,
    },
    {
      say: "Its settings",
      covers: ["popup-settings"],
      go: async (h) => {
        await h.popup({});
        await h.inside('[aria-label="Settings"]');
      },
      hold: 2400,
    },
    {
      say: "With nothing to block",
      covers: ["popup-no-lists"],
      go: async (h) => {
        const lists = h.rows("sp_block_lists");
        h.edit("sp_block_lists", () => []);
        await h.popup({ status: "connected" });
        await h.wait(2200);
        h.edit("sp_block_lists", () => lists);
      },
      hold: 200,
    },
    {
      say: "The icon says how much is left",
      covers: ["toolbar-icons"],
      go: (h) => h.show({ kind: "icons" }),
      hold: 3000,
    },
    {
      say: "A site you block, while you focus",
      covers: ["blocked-closed"],
      go: async (h) => {
        h.timer({ left: 14 * 60 });
        h.show({ kind: "extension", page: "blocked" });
        await h.wait(900);
      },
      hold: 2800,
    },
    {
      say: "And while you pause",
      covers: ["blocked-paused"],
      go: (h) =>
        h.timer({
          left: 14 * 60,
          status: "paused",
          phase_ends_at: null,
          paused_remaining_ms: 14 * 60_000,
        }),
      hold: 2400,
    },
    {
      say: "The light bursts, and it opens again",
      covers: ["blocked-opens"],
      go: async (h) => {
        h.timer({ left: 6 });
        await h.wait(7000);
      },
      hold: 2600,
    },
    {
      say: "Anywhere in the planner: ⌘K",
      covers: ["command-bar", "command-bar-typed"],
      go: async (h) => {
        h.show(null);
        await h.wait(700);
        await h.touchPage();
        await h.wait(900);
        useUi.getState().setCommandOpen(true);
        await h.find({ css: '[role="dialog"] input' });
        await h.wait(1600);
        await h.type({ css: '[role="dialog"] input' }, "Water the ferns tomorrow");
        await h.wait(1800);
        await h.key("Escape");
      },
    },
  ],
};

// ── 12. when something breaks ───────────────────────────────────────────────
const broken: Journey = {
  id: "broken",
  name: "When something breaks",
  about: "A new version, a wrong address, and the last resort.",
  at: "/",
  steps: [
    {
      say: "A new version is ready",
      covers: ["new-version"],
      go: () =>
        void toast("New version available", {
          id: "sw-update",
          duration: 60 * 60 * 1000,
          action: { label: "Reload", run: () => {} },
        }),
      hold: 2800,
    },
    {
      say: "An address that leads nowhere",
      covers: ["not-found"],
      go: async (h) => {
        h.quiet();
        await h.visit("/nowhere");
      },
      hold: 2600,
    },
    {
      say: "A page hit a problem",
      covers: ["broken-page"],
      go: async (h) => {
        await h.visit("/routines");
        await h.wait(1300);
        const rows = h.rows("sp_routines");
        h.edit("sp_routines", () => [null as never]);
        await h.find("Try again");
        await h.wait(2000);
        h.edit("sp_routines", () => rows);
        await h.tap("Try again");
      },
      hold: 1600,
    },
    {
      say: "The app itself did, and a reload brings it back",
      covers: ["broken-app"],
      leaves: {},
      go: async (h) => {
        await h.breakApp();
        await h.wait(2600);
        await h.tap("Reload");
      },
    },
    { say: "Everything is where it was", before: 0, hold: 2600 },
  ],
};

export const JOURNEYS: Journey[] = [
  setup,
  beginnings,
  opening,
  tasks,
  planning,
  goals,
  routines,
  focus,
  devices,
  extension,
  offline,
  slow,
  lost,
  settings,
  signIn,
  setupAgain,
  broken,
];

/** Everything a journey passes, on either kind of device. */
export const COVERED: ReadonlySet<string> = new Set(
  JOURNEYS.flatMap((j) => j.steps.flatMap((s) => s.covers ?? [])),
);
