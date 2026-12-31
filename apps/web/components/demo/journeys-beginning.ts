import { addDays } from "@stellar/shared";
import { currentToday } from "@/lib/client/data/core";
import { DEMO_PASSCODE } from "@/lib/client/demo-server";
import { MESSAGES, say } from "@/lib/client/messages";
import { useSync } from "@/lib/client/sync-store";
import { useUi } from "@/lib/client/ui-store";
import {
  choose,
  gone,
  lookAt,
  nothing,
  phone,
  says,
  search,
  sheetOpen,
  shut,
  submit,
  there,
} from "./about";
import type { Hands, Journey } from "./journeys";
import { opens } from "./opens";

const ANON = "eyJhbGciOiJIUzI1NiJ9.anon.demo";
const SERVICE = "eyJhbGciOiJIUzI1NiJ9.service.demo";
const at = (page: string) => there(`[data-testid="setup"][data-at="${page}"]`);
const asks = (what: string) => there(`[data-testid="choosing"][data-ask="${what}"]`);

export const setup: Journey = {
  name: "Setting it up",
  about: "A new planner on your own server, with everything that can go wrong on the way.",
  at: "/setup",
  world: { silent: true, empty: true, ms: 420 },
  ready: (h) => h.find("Try again"),
  moments: [
    { part: "A new server", says: "Your server is still starting.", hold: 1600 },
    {
      says: "Now it is there.",
      does: async (h) => {
        h.world({ silent: false });
        await h.tap("Try again");
        await h.until(at("connect"));
      },
    },
    {
      part: "Where it lives",
      says: "An address with a mistake in it.",
      does: async (h) => {
        h.world({ keys: "unreachable" });
        await h.type("Supabase address", "https://databse.example.com");
        await h.leave();
        await h.until(says("Nothing answers there"));
      },
      hold: 2400,
    },
    {
      says: "And the right one.",
      does: async (h) => {
        h.world({ keys: "right" });
        await h.type("Supabase address", "https://database.example.com");
        await h.leave();
      },
      hold: 900,
    },
    {
      says: "The two keys. By mistake, the same one twice.",
      does: async (h) => {
        await h.type("Publishable key", ANON);
        await h.type("Secret key", ANON);
        await h.leave();
        await h.until(says("That is the publishable key again"));
      },
      hold: 2600,
    },
    {
      says: "Now each in its place.",
      does: async (h) => {
        await h.type("Secret key", SERVICE);
        await h.leave();
      },
      hold: 1000,
    },
    {
      says: "Some databases need a way in of their own.",
      does: async (h) => {
        const more = { css: ".sp-details summary" };
        await h.tap(more);
        await h.wait(700);
        await h.type("Postgres connection string", "my database");
        await h.leave();
        await h.until(says("It begins with postgresql://"));
        await h.wait(1900);
        await h.type("Postgres connection string", "");
        await h.leave();
        await h.tap(more);
      },
      hold: 700,
    },
    {
      part: "The tables",
      says: "Everything is looked at, one after the other.",
      does: async (h) => {
        h.world({ migrate: "drops" });
        await h.tap("Connect");
        await lookAt(h, '[data-testid="checks"]');
        await h.until(says("The connection was lost"), 30_000);
        await lookAt(h, '[data-testid="setup-said"]');
      },
      hold: 2400,
    },
    {
      says: "Once more. This one wants its tables made by hand.",
      does: async (h) => {
        // (This one doesn't tell of changes, either.)
        h.world({ migrate: "by-hand", verified: false, live: false });
        await h.tap("Connect");
        await h.until(there('[data-testid="by-hand"]'), 30_000);
        await lookAt(h, '[data-testid="by-hand"]');
      },
      hold: 2600,
    },
    {
      says: "The SQL, to be run in Supabase.",
      does: (h) => h.tap("Copy it"),
      hold: 1500,
    },
    {
      says: "Looked for too early.",
      does: async (h) => {
        await h.tap("Check again");
        await h.until(says("not found yet"));
      },
      hold: 2400,
    },
    {
      says: "There they are.",
      does: async (h) => {
        h.world({ verified: true });
        await h.tap("Check again");
        await h.until(at("passcode"));
      },
      hold: 1800,
    },
    {
      part: "A passcode",
      says: "Six digits. The last one is enough: there is no button.",
      does: async (h) => {
        await h.passcode("482915");
        await h.until(asks("again"));
      },
      hold: 1200,
    },
    {
      says: "Not the same twice.",
      does: async (h) => {
        await h.passcode("482916");
        await h.until(asks("fresh"));
      },
      hold: 2000,
    },
    {
      says: "Seven, then, for whoever likes it longer.",
      does: async (h) => {
        await h.tap(/^Longer/);
        await h.wait(700);
        await h.passcode("4829150");
        await h.until(asks("again"));
        await h.wait(800);
        await h.passcode("4829150");
        await h.until(at("offer"));
      },
      hold: 1500,
    },
    {
      part: "A passkey",
      says: "Your face or your finger can open it, too.",
      does: async (h) => {
        await h.tap("Add a passkey");
        await h.until(at("days"));
      },
      hold: 1400,
    },
    {
      part: "Your days",
      says: "What it would like to know. All of it can wait.",
      does: async (h) => {
        await choose(h, "#setup-week", "0");
        await h.wait(500);
        await choose(h, "#setup-week", "1");
        await h.hover({ css: "#setup-birthdate" });
        await h.put("#setup-birthdate", "1991-04-12");
        await h.wait(900);
        await h.read();
      },
      hold: 1000,
    },
    {
      part: "Into your universe",
      says: "And you are in.",
      does: async (h) => {
        await h.tap("Enter your universe");
        await h.until(there('[data-testid="today-card"]'));
        await h.sky();
        await h.wait(1500);
        await h.read();
      },
      hold: 1800,
    },
  ],
};

export const beginnings: Journey = {
  name: "The first things",
  about: "A planner with nothing in it, and how it fills.",
  at: "/tasks",
  world: { empty: true },
  moments: [
    { part: "Clear skies", says: "No tasks yet.", hold: 1600 },
    {
      says: "Nothing at all, whenever.",
      does: (h) => h.tap("All"),
      passed: nothing,
      hold: 1500,
    },
    {
      says: "A month without a task.",
      does: (h) => h.tap("Calendar"),
      passed: nothing,
      hold: 1900,
    },
    {
      says: "And no lists.",
      does: async (h) => {
        if (phone()) await h.tap("Lists");
        else await lookAt(h, '[data-testid="task-lists"]');
      },
      hold: 1500,
    },
    {
      part: "A first list",
      says: "There is no list yet that it could go to.",
      does: async (h) => {
        if (phone()) await h.tap("Today");
        await h.type("Task name", "Oat milk");
        await h.leave();
        await h.tap("List");
        await h.wait(1700);
        await h.closeTop();
        await h.type("Task name", "");
        await h.leave();
        if (phone()) await h.tap("Lists");
      },
      passed: nothing,
      hold: 300,
    },
    {
      says: "For what has no date: things to buy.",
      does: async (h) => {
        await h.tap("New task list");
        await sheetOpen(h);
        await h.type("Name", "Groceries");
      },
      hold: 600,
    },
    {
      says: "With a face of its own.",
      does: async (h) => {
        await h.tap(/^Emoji/);
        await h.wait(1500);
        await h.type("Search emoji", "nothing like it");
        await h.wait(1300);
        await h.type("Search emoji", "apple");
        await h.wait(900);
        await h.tap(/^red apple$/i);
        await h.wait(700);
        // Those that were taken before come first the next time.
        await h.tap(/^Emoji/);
        await h.find("Search emoji");
        await h.wait(1500);
        await h.closeTop();
        await submit(h);
        await h.until(gone('[role="dialog"]'));
      },
      passed: async (h) => {
        await submit(h);
        await h.until(gone('[role="dialog"]'));
      },
      hold: 1400,
    },
    {
      says: "Nothing in it, for a moment.",
      does: async (h) => {
        await h.tap(/^Open Groceries/);
        await sheetOpen(h);
      },
      hold: 1500,
    },
    {
      says: "Then three things.",
      does: async (h) => {
        for (const thing of ["Oat milk", "Lemons", "Olive oil"]) {
          await h.type("Task name", thing);
          await h.tap("Add");
          await h.wait(350);
        }
        await h.wait(700);
        await shut(h);
      },
      hold: 1200,
    },
    {
      part: "A first goal",
      says: "No goals, no dates, no birthdate.",
      does: async (h) => {
        await h.go("goals");
        await h.read();
      },
      passed: (h) => h.go("goals"),
      hold: 800,
    },
    {
      says: "A list for them, too.",
      does: async (h) => {
        await h.tap("New goal list");
        await sheetOpen(h);
        await h.type("Name", "Health");
        await submit(h);
        await h.until(gone('[role="dialog"]'));
        await h.wait(700);
        await h.tap(/^Open Health/);
        await sheetOpen(h);
      },
      hold: 1700,
    },
    {
      says: "Something to reach for, counted.",
      does: async (h) => {
        await h.tap("New goal");
        await sheetOpen(h);
        await submit(h);
        await h.until(says("Give the goal a name."));
        await h.wait(1100);
        await h.type({ css: '[data-testid="goal-sheet"] input' }, "Swim across the lake");
        await h.leave();
        await h.tap(/^Progress/);
        await h.wait(700);
        await submit(h);
      },
      hold: 1900,
    },
    {
      says: "It wants to know how many.",
      does: async (h) => {
        await h.type("Total", "20");
        await h.type(/^Unit/, "laps");
        await h.leave();
        await submit(h);
        await h.until(gone('[data-testid="goal-sheet"]'));
        await h.wait(900);
        await h.tap("Increase Swim across the lake");
        await h.wait(1500);
        await shut(h);
      },
      hold: 900,
    },
    {
      says: "Done or not done, after all? That would forget how far you are.",
      does: async (h) => {
        await h.tap(/^Open Health/);
        await sheetOpen(h);
        await h.tap({
          css: '[data-testid="goal-row"] button:not([role="checkbox"]):not([aria-label^="Reorder"])',
        });
        await sheetOpen(h);
        await h.tap(/^Todo/);
        await h.wait(2200);
        await shut(h);
        await shut(h);
      },
      passed: nothing,
      hold: 500,
    },
    {
      part: "A date",
      says: "Something to look forward to.",
      does: async (h) => {
        await h.tap("New event");
        await sheetOpen(h);
        await h.type("Name", "Lisbon trip");
        await h.leave();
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
      hold: 2000,
    },
    {
      part: "A habit",
      says: "Nothing in orbit.",
      does: async (h) => {
        await h.go("routines");
        await h.wait(1100);
        await h.tap(/^Manage routines/);
        await h.wait(500);
        await lookAt(h, '[data-testid="manage-routines"] h3, [data-testid="manage-routines"] p');
      },
      hold: 1500,
    },
    {
      says: "Every few days, on some weekdays, or every day.",
      does: async (h) => {
        await h.tap("New routine");
        await sheetOpen(h);
        await submit(h);
        await h.until(says("Give the routine a name."));
        await h.wait(1100);
        await h.type("Name", "Stretch");
        await h.leave();
        await h.tap("Progress");
        await submit(h);
        await h.until(says("Enter a daily total above zero."));
        await h.wait(1300);
        await h.tap("Todo");
        await h.tap("Every N days");
        await h.wait(1300);
        await h.tap("Weekdays");
        await h.wait(1300);
        await h.tap("Every day");
        await h.wait(500);
        await submit(h);
        await h.until(gone('[data-testid="routine-sheet"]'));
      },
      hold: 1500,
    },
    {
      says: "It begins later this week, and today is free.",
      does: async (h) => {
        h.edit("sp_routines", (rows) =>
          rows.map((r) => ({ ...r, start_date: addDays(currentToday(), 3) })),
        );
        await h.wait(400);
        await h.top();
      },
      hold: 1800,
    },
    {
      part: "Time to focus",
      says: "No sessions yet, and nothing to keep away.",
      does: async (h) => {
        await h.go("focus");
        await h.read();
      },
      passed: (h) => h.go("focus"),
      hold: 800,
    },
    {
      says: "A list of what distracts you.",
      does: async (h) => {
        await h.tap("Edit lists");
        await sheetOpen(h);
        await h.wait(700);
        await h.tap("New block list");
        await sheetOpen(h);
        await h.type("Name", "News");
        await submit(h);
        await h.until(() => document.querySelectorAll('[role="dialog"]').length < 2);
      },
      hold: 900,
    },
    {
      says: "Nothing in it. Then a site, and the same one once more.",
      does: async (h) => {
        const field = { css: '[data-testid="block-list"] textarea' };
        if (!document.querySelector(field.css))
          await h.tap({ css: '[data-testid="block-list"] button' });
        await h.wait(1500);
        for (let i = 0; i < 2; i++) {
          await h.type(field, "news.example.com");
          await h.leave();
          await h.tap("Add");
          await h.wait(1300);
        }
      },
      hold: 1700,
    },
  ],
};

export const opening: Journey = {
  name: "Opening the app",
  about: "From the icon on your phone into your own galaxy, and around in it.",
  at: "/",
  moments: [
    {
      part: "Its icon",
      says: "You press its icon.",
      atOnce: true,
      does: (h) => opens(h.signal),
      hold: 1200,
    },
    { part: "Your day", says: "Your day, over your galaxy.", does: (h) => h.read(), hold: 900 },
    {
      part: "Your galaxy",
      says: "It turns under your hand.",
      does: async (h) => {
        const sky = { css: "[data-universe-stage]" };
        await h.sky();
        await h.drag(sky, 190, 40, { ms: 1100 });
        await h.wait(1100);
        await h.drag(sky, -130, -70, { ms: 1000 });
      },
      hold: 1500,
    },
    { says: "Nearer, and farther.", does: (h) => h.zoom(), hold: 1600 },
    {
      says: "Out to the neighbours, and to everything.",
      does: async (h) => {
        for (const reach of ["Neighbours", "Everything", "Galaxy"]) {
          await h.tap(reach);
          await h.wait(2700);
        }
      },
      hold: 500,
    },
    {
      part: "From page to page",
      says: "Each has the sky from another side.",
      does: async (h) => {
        for (const page of [
          "tasks",
          "goals",
          "routines",
          "focus",
          "routines",
          "tasks",
          "",
        ] as const) {
          await h.go(page);
          await h.wait(600);
        }
      },
      hold: 1200,
    },
    {
      part: "Keeping it",
      says: "In Safari it says, once, how to keep it.",
      only: "phone",
      does: () => say(MESSAGES.home()),
      hold: 3400,
    },
    {
      part: "By the keyboard",
      says: "The / key goes to any page, and takes down a task.",
      only: "computer",
      does: async (h) => {
        await search(h);
        await h.wait(1500);
        await h.type({ css: '[role="dialog"] input' }, "dentist");
      },
      hold: 1700,
    },
    {
      says: "What isn’t there yet can be written down at once.",
      only: "computer",
      does: async (h) => {
        await h.type({ css: '[role="dialog"] input' }, "Water the ferns tomorrow");
        await h.wait(1600);
        await h.tap(/^Add task/);
        await h.until(() => !useUi.getState().commandOpen);
        await h.until(says("Added for today."));
      },
      hold: 700,
    },
  ],
};

const RIGHT = async (h: Hands) => {
  h.unload("coming");
  useSync.setState({ fresh: true });
  h.world({ tables: "here", trickle: 420 });
  await h.passcode(DEMO_PASSCODE);
  await h.until(() => !window.location.pathname.endsWith("/lock"));
};
export const newDevice: Journey = {
  name: "On a new device",
  about: "The passcode, with all its surprises, and the first flight home.",
  at: "/lock",
  world: { passkeys: true },
  moments: [
    {
      part: "The keys",
      says: "Only your galaxy, and the keys to it.",
      does: (h) => h.sky(),
      hold: 2600,
    },
    {
      part: "Not that one",
      says: "A wrong one.",
      does: async (h) => {
        await h.passcode("111111");
        await h.until(says("Not that one."));
      },
      hold: 1900,
    },
    {
      says: "Somebody tries too often, and has to wait.",
      does: async (h) => {
        h.world({ attempts: 1, lockSeconds: 6 });
        await h.passcode("222222");
        await h.until(says(/Too many tries/));
        await h.until(() => !/Too many tries/.test(document.body.innerText), 12_000);
      },
      hold: 800,
    },
    {
      part: "No answer",
      says: "Your server is away for a moment.",
      does: async (h) => {
        h.world({ silent: true });
        await h.passcode("123456");
        await h.until(says("isn’t answering"));
        h.world({ silent: false });
      },
      hold: 2200,
    },
    { part: "The right one", says: "It opens.", does: RIGHT, hold: 300 },
    {
      part: "The flight home",
      says: "The first time here: your universe comes in.",
      atOnce: true,
      does: async (h) => {
        await h.wait(700);
        await h.until(gone('[data-testid="homecoming"]'), 30_000);
        h.world({ trickle: 0 });
      },
      hold: 1500,
    },
    { part: "Home", says: "Everything is here.", does: (h) => h.read(), hold: 1500 },
  ],
};
