/**
 * Every screen, state, animation and message of the app, by name. What can be reached by
 * tapping around is here as well, so that going through this list once is having seen it all.
 *
 * A scene starts from freshly made sample data and a good day (`GOOD_DAY` in demo-server.ts);
 * `world` says what is different, `at` which page it plays on, and `play` does what is needed
 * for it to be seen. `boot` opens the app anew for it. A new screen, state or animation of the
 * app gets a scene here (tests/e2e/demo-scenes.spec.ts plays them all).
 */
import { emitCosmic } from "@stellar/universe/bus";
import { addDays } from "@stellar/shared";
import { currentToday } from "@/lib/client/data/core";
import { timerAction } from "@/lib/client/data/focus";
import { DEMO_PIN, type Boot, type World } from "@/lib/client/demo-server";
import { keys, queryClient } from "@/lib/client/cache";
import { toast, toastError } from "@/lib/client/toast";
import { useUi } from "@/lib/client/ui-store";
import type { Hands, What } from "./hands";

export interface Scene {
  id: string;
  name: string;
  /** What to look at, or what to do. */
  note?: string;
  /** The page, by the app's own path. */
  at: string;
  world?: Partial<World>;
  boot?: Boot;
  /** Where it is to be seen, when that is not everywhere. */
  on?: "phone" | "computer";
  /** How long it is looked at in the film (film.ts), when its group's time is not right. */
  hold?: number;
  play?: (h: Hands) => Promise<void> | undefined | void;
}
export interface Group {
  name: string;
  scenes: Scene[];
}

const PAGES = [
  ["home", "Home", "/"],
  ["tasks", "Tasks, Today", "/tasks"],
  ["tasks-all", "Tasks, All", "/tasks?tab=all"],
  ["tasks-calendar", "Tasks, Calendar", "/tasks?tab=calendar"],
  ["tasks-lists", "Tasks, Lists", "/tasks?tab=lists"],
  ["goals", "Goals", "/goals"],
  ["routines", "Routines", "/routines"],
  ["focus", "Focus", "/focus"],
  ["settings", "Settings", "/settings"],
] as const;

/** Taps one control after another, with a breath in between for what each one opens. */
const taps =
  (...what: What[]) =>
  async (h: Hands) => {
    for (const each of what) {
      await h.tap(each);
      await h.wait(420);
    }
  };
const scrollTo = (css: string) => async (h: Hands) => {
  (await h.find({ css })).scrollIntoView({ block: "start", behavior: "instant" });
  window.scrollBy(0, -90);
};
const phone = () => window.innerWidth < 768;
export const fits = ({ on }: Scene): boolean => !on || (on === "phone") === phone();
const task = (name: string) => (t: { name: string }) => t.name === name;

// ── opening ─────────────────────────────────────────────────────────────────
const opening: Scene[] = [
  {
    id: "launch-picture",
    name: "The launch picture",
    note: "What iOS shows for a moment when the installed app starts.",
    at: "/",
    play: (h) => h.show({ kind: "splash" }),
  },
  {
    id: "first-open",
    name: "Opening, with nothing here yet",
    note: "The page keeps its shape in dust until the first answer, then the comet bursts.",
    at: "/",
    boot: { world: { tables: "coming" } },
    play: async (h) => {
      await h.wait(4200);
      h.world({ tables: "here" });
    },
  },
  {
    id: "homecoming",
    name: "The flight home",
    note: "Once per device, the first time it has everything to bring. Any touch ends it.",
    at: "/",
    boot: { world: { tables: "coming" }, fresh: true },
    play: async (h) => {
      await h.wait(1800);
      h.world({ tables: "here" });
      await h.until(() => !document.querySelector('[data-testid="homecoming"]'), 30_000);
    },
  },
  {
    id: "open-again",
    name: "Opening again",
    note: "Every later time: what was stored is there from the first frame.",
    at: "/",
    boot: {},
  },
];

// ── lock ────────────────────────────────────────────────────────────────────
const lock: Scene[] = [
  {
    id: "lock",
    name: "The PIN screen",
    note: `The demo's PIN is ${DEMO_PIN}. Any other is wrong.`,
    at: "/lock",
  },
  {
    id: "lock-right",
    name: "The right PIN",
    note: "The dots hop, and you fly past the card into the app.",
    at: "/lock",
    play: async (h) => {
      await h.sky();
      await h.pin(DEMO_PIN);
      await h.until(() => document.querySelector('[data-testid="today-card"]') !== null);
    },
  },
  {
    id: "lock-wrong",
    name: "A wrong PIN",
    at: "/lock",
    play: (h) => h.pin("999999"),
  },
  {
    id: "lock-out",
    name: "Too many attempts",
    note: "It counts down, then takes a PIN again.",
    at: "/lock",
    world: { attempts: 1, lockSeconds: 15 },
    play: (h) => h.pin("999999"),
  },
  {
    id: "lock-slow",
    name: "A server that takes its time",
    at: "/lock",
    world: { ms: 6000 },
    play: (h) => h.pin(DEMO_PIN),
  },
  {
    id: "lock-silent",
    name: "No answer from the server",
    at: "/lock",
    world: { silent: true },
    play: (h) => h.pin(DEMO_PIN),
  },
  {
    id: "lock-inactivity",
    name: "Locked after inactivity",
    note: `Over the page you were on. ${DEMO_PIN} opens it again.`,
    at: "/tasks",
    play: async (h) => {
      await h.wait(900);
      useUi.getState().setLocked(true);
      await h.find({ css: '[data-testid="inactivity-lock"] h1' });
    },
  },
  {
    id: "lock-inactivity-back",
    name: "Back after inactivity",
    at: "/tasks",
    play: async (h) => {
      useUi.getState().setLocked(true);
      await h.find({ css: '[data-testid="inactivity-lock"] h1' });
      await h.wait(900);
      await h.pin(DEMO_PIN);
      await h.until(() => !useUi.getState().locked);
    },
  },
];

// ── setup ───────────────────────────────────────────────────────────────────
const connect = async (h: Hands) => {
  await h.tap("Get started");
  await h.type("Address", "https://database.example.com");
  await h.type("Public key", "eyJhbGciOiJIUzI1NiJ9.anon.demo");
  await h.type("Secret key", "eyJhbGciOiJIUzI1NiJ9.service.demo");
  await h.wait(500);
  await h.tap("Check and continue");
};
const twice = async (h: Hands, first: string, second: string) => {
  await h.pin(first);
  await h.until(() => document.querySelector("h1")?.textContent === "Enter it again");
  await h.wait(400);
  await h.pin(second);
};
const setup: Scene[] = [
  {
    id: "setup-start",
    name: "Welcome",
    note: "From here you can walk through all of setup: any address and keys will do.",
    at: "/setup",
  },
  {
    id: "setup-start-env",
    name: "Welcome, with a key of your own",
    at: "/setup",
    world: { env: true },
  },
  { id: "setup-slow", name: "While it looks how far you are", at: "/setup", world: { ms: 5000 } },
  { id: "setup-silent", name: "Setup can't start", at: "/setup", world: { silent: true } },
  { id: "setup-connect", name: "Connect your Supabase", at: "/setup", play: taps("Get started") },
  {
    id: "setup-connect-env",
    name: "Connect, with the keys in the environment",
    at: "/setup",
    world: { env: true },
    play: taps("Get started"),
  },
  {
    id: "setup-connected",
    name: "The keys work",
    note: "The checks pass, the galaxy comes closer, and the tables are made.",
    at: "/setup",
    world: { ms: 420 },
    play: async (h) => {
      await connect(h);
      await h.until(() => document.querySelector('[data-testid="db-ready"]') !== null, 30_000);
    },
  },
  {
    id: "setup-wrong-key",
    name: "A wrong key",
    at: "/setup",
    world: { keys: "wrong" },
    play: connect,
  },
  {
    id: "setup-unreachable",
    name: "Supabase can't be reached",
    at: "/setup",
    world: { keys: "unreachable" },
    play: connect,
  },
  {
    id: "setup-tables",
    name: "Making the tables",
    at: "/setup",
    world: { setup: "connected", ms: 900 },
  },
  {
    id: "setup-tables-failed",
    name: "A table can't be made",
    at: "/setup",
    world: { setup: "connected", migrate: "fails" },
  },
  {
    id: "setup-tables-dropped",
    name: "The connection drops",
    at: "/setup",
    world: { setup: "connected", migrate: "drops" },
  },
  {
    id: "setup-by-hand",
    name: "The SQL by hand",
    at: "/setup",
    world: { setup: "connected", migrate: "by-hand" },
  },
  {
    id: "setup-by-hand-missing",
    name: "The SQL has not been run yet",
    at: "/setup",
    world: { setup: "connected", migrate: "by-hand", verified: false },
    play: taps("Verify"),
  },
  {
    id: "setup-by-hand-done",
    name: "The SQL has been run",
    at: "/setup",
    world: { setup: "connected", migrate: "by-hand" },
    play: taps("Verify"),
  },
  { id: "setup-pin", name: "Create your PIN", at: "/setup", world: { setup: "tables" } },
  {
    id: "setup-pin-again",
    name: "Enter it again",
    at: "/setup",
    world: { setup: "tables" },
    play: (h) => h.pin("482915"),
  },
  {
    id: "setup-pin-mismatch",
    name: "Those didn't match",
    at: "/setup",
    world: { setup: "tables" },
    play: (h) => twice(h, "482915", "482916"),
  },
  {
    id: "setup-pin-reset",
    name: "A new PIN after RESET_PIN",
    at: "/setup",
    world: { setup: "reset" },
  },
  {
    id: "setup-profile",
    name: "About you",
    at: "/setup",
    world: { setup: "tables" },
    play: (h) => twice(h, "482915", "482915"),
  },
  {
    id: "setup-done",
    name: "You're all set",
    note: "Enter your universe leads into the demo.",
    at: "/setup?step=done",
    world: { setup: "complete" },
  },
  {
    id: "setup-done-reset",
    name: "All set, with RESET_PIN still there",
    at: "/setup?step=done",
    world: { setup: "complete", resetPin: true },
  },
];

// ── waiting for data ────────────────────────────────────────────────────────
const waiting: Scene[] = [
  ...PAGES.map(([id, name, at]): Scene => ({
    id: `waiting-${id}`,
    name: `${name}: the wait and the burst`,
    at,
    world: { tables: "coming" },
    play: async (h) => {
      await h.wait(4200);
      h.world({ tables: "here" });
    },
  })),
  ...PAGES.map(([id, name, at]): Scene => ({
    id: `lost-${id}`,
    name: `${name}: no answer`,
    note: "The comet burns out and the shapes stay. Try now, or wait: it goes on trying.",
    at,
    world: { tables: "coming" },
    play: async (h) => {
      await h.wait(1500);
      h.world({ tables: "lost" });
      await h.find("Try now");
    },
  })),
  {
    id: "lost-healed",
    name: "An answer after all",
    at: "/tasks",
    world: { tables: "coming" },
    play: async (h) => {
      await h.wait(1500);
      h.world({ tables: "lost" });
      await h.find("Try now");
      await h.wait(2200);
      h.world({ tables: "here" });
      await h.tap("Try now");
      await h.until(() => !document.querySelector('[data-testid="data-failed"]'));
    },
  },
];

// ── the pages ───────────────────────────────────────────────────────────────
const pages: Scene[] = [
  ...PAGES.map(([id, name, at]): Scene => ({ id: `page-${id}`, name, at })),
  {
    id: "page-list",
    name: "A task list",
    at: "/tasks?tab=lists",
    play: taps(/^Open Groceries/),
  },
  { id: "page-goal-list", name: "A goal list", at: "/goals", play: taps(/^Open Health/) },
  {
    id: "page-week",
    name: "The calendar as a week",
    at: "/tasks?tab=calendar",
    note: "Where there is room for it. A phone has the month.",
    on: "computer",
    play: taps("Week"),
  },
  {
    id: "transitions",
    name: "From page to page",
    note: "There and back through every page, then up and down between the tabs of Tasks.",
    at: "/",
    play: async (h) => {
      await h.sky();
      const there = ["tasks", "goals", "routines", "focus"];
      for (const page of [...there, "routines", "goals", "tasks", "demo"]) {
        await h.tap({ css: `nav[aria-label="Main"] a[href$="/${page}"]` });
        await h.wait(1500);
      }
    },
  },
  {
    id: "transitions-tabs",
    name: "Between the tabs of Tasks",
    at: "/tasks",
    play: async (h) => {
      for (const name of ["All", "Calendar", ...(phone() ? ["Lists"] : []), "Today"]) {
        await h.tap(name);
        await h.wait(1300);
      }
    },
  },
  {
    id: "compact-title",
    name: "The title, scrolled away",
    at: "/settings",
    play: async (h) => {
      await h.wait(400);
      window.scrollTo({ top: 420, behavior: "smooth" });
      await h.wait(700);
    },
  },
  {
    id: "looking-around",
    name: "Looking further out",
    note: "Your galaxy, its neighbours, and everything.",
    at: "/",
    play: async (h) => {
      await h.sky();
      const group = '[aria-label="How far to look"] [role="radio"]';
      const steps = [...document.querySelectorAll<HTMLElement>(group)].filter(
        (el) => el.getClientRects().length > 0,
      );
      for (const step of [...steps.slice(1), steps[0]]) {
        step?.click();
        await h.wait(2600);
      }
    },
  },
];

// ── what you do, in the sky ─────────────────────────────────────────────────
const tick = (name: string): What => `Complete “${name}”`;
const sky: Scene[] = [
  {
    id: "task-created",
    name: "A task is added",
    at: "/tasks",
    play: async (h) => {
      await h.sky();
      await h.type("Task name", "Look at the stars tonight");
      await h.wait(500);
      await h.tap("Add");
    },
  },
  {
    id: "task-completed",
    name: "A task is done",
    at: "/tasks",
    play: async (h) => (await h.sky(), h.tap(tick("Plan the week"))),
  },
  {
    id: "task-uncompleted",
    name: "A task is not done after all",
    at: "/tasks",
    play: async (h) => {
      await h.sky();
      if (!document.querySelector('[aria-label^="Mark “Morning pages"]')) await h.tap(/^Done · /);
      await h.wait(400);
      await h.tap("Mark “Morning pages” as not done");
    },
  },
  {
    id: "task-deleted",
    name: "A task is deleted",
    note: "Undo brings it back.",
    at: "/tasks",
    play: async (h) => {
      await h.sky();
      await h.tap(/^Edit Review pull requests/);
      await h.wait(900);
      await h.tap("Delete");
    },
  },
  {
    id: "tasks-cleared",
    name: "The last task of the day",
    at: "/tasks",
    play: async (h) => {
      h.edit("sp_tasks", (rows) =>
        rows.filter(
          (t) =>
            t.completed || !t.due_date || t.due_date > currentToday() || t.name === "Plan the week",
        ),
      );
      await h.sky();
      await h.tap(tick("Plan the week"));
    },
  },
  {
    id: "overdue-postponed",
    name: "Everything overdue moves to today",
    at: "/tasks",
    play: async (h) => (await h.sky(), h.tap("Move all to today")),
  },
  {
    id: "goal-progress",
    name: "A step towards a goal",
    at: "/goals",
    play: async (h) => {
      await h.sky();
      await h.tap(/^Open Learning/);
      await h.wait(900);
      await h.tap("Increase Read 12 books");
    },
  },
  {
    id: "goal-completed",
    name: "A goal is reached",
    note: "The page steps aside and you watch. Any touch brings it back.",
    hold: 6500,
    at: "/goals",
    play: async (h) => {
      await h.sky();
      await h.tap(/^Open Learning/);
      await h.wait(900);
      await h.tap(tick("Give a talk"));
    },
  },
  {
    id: "routine-checked",
    name: "A routine is checked",
    at: "/routines",
    play: async (h) => {
      h.edit("sp_routine_logs", (rows) => rows.filter((l) => l.date !== currentToday()));
      await h.sky();
      await h.tap(/^Complete “.*Meditate”/);
    },
  },
  {
    id: "routine-day-complete",
    name: "Every routine of the day",
    at: "/routines",
    play: async (h) => {
      const now = new Date().toISOString();
      h.edit("sp_routine_logs", (rows) => {
        const past = rows.filter((l) => l.date !== currentToday());
        const like = past[0]!;
        const full = h.rows("sp_routines").filter((r) => r.name !== "Meditate");
        return [
          ...past,
          ...full.map((r) => ({
            ...like,
            routine_id: r.id,
            date: currentToday(),
            amount: r.total_amount ?? 0,
            completed: true,
            updated_at: now,
          })),
        ];
      });
      await h.sky();
      await h.tap(/^Complete “.*Meditate”/);
    },
  },
  {
    id: "event-arrived",
    name: "A date you counted down to is here",
    at: "/goals",
    play: async (h) => {
      await h.sky();
      emitCosmic({ type: "event_arrived", id: h.rows("sp_events")[0]!.id });
    },
  },
  ...(
    [
      ["focus_started", "A focus phase begins"],
      ["focus_break", "A break begins"],
      ["focus_completed", "A focus phase is over"],
    ] as const
  ).map(([type, name]): Scene => ({
    id: `home-${type.replace("_", "-")}`,
    name: `${name}, seen from Home`,
    at: "/",
    play: async (h) => (await h.sky(), emitCosmic({ type })),
  })),
];

// ── what a finger does ──────────────────────────────────────────────────────
const row = (name: string): What => ({ css: `[data-testid="task-row"][data-task="${name}"]` });
/** The parts of a gesture come with the first idle moment. */
const settled = async (h: Hands) => (await h.sky(), h.wait(300));
const byHand: Scene[] = [
  {
    id: "swipe-right",
    name: "A swipe to the right does it",
    at: "/tasks",
    on: "phone",
    hold: 2600,
    play: async (h) => (await settled(h), h.drag(row("Plan the week"), 150, 0)),
  },
  {
    id: "swipe-left",
    name: "A swipe to the left",
    note: "Another day, or away. It closes when the page moves.",
    at: "/tasks",
    on: "phone",
    play: async (h) => (await settled(h), h.drag(row("Plan the week"), -170, 0)),
  },
  {
    id: "swipe-away",
    name: "All the way to the left",
    note: "Let go there and it is deleted. Undo brings it back.",
    at: "/tasks",
    on: "phone",
    hold: 2600,
    play: async (h) => (await settled(h), h.drag(row("Plan the week"), -270, 0, { ms: 1000 })),
  },
  {
    id: "pulled-sheet",
    name: "A sheet, pulled away",
    at: "/tasks",
    on: "phone",
    play: async (h) => {
      await h.tap(/^Edit Plan the week/);
      await h.wait(900);
      await h.drag({ css: "[data-sheet-grabber]" }, 0, 420, { ms: 520 });
    },
  },
  {
    id: "lists-reordered",
    name: "Lists in another order",
    note: "Held for a moment, then moved.",
    at: "/tasks?tab=lists",
    play: async (h) => {
      const [one, two] = [...document.querySelectorAll('[data-testid="list-card"]')]
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => el.getBoundingClientRect());
      if (!one || !two) return;
      await h.wait(500);
      // Under a mouse a card has a handle.
      const hold = phone() ? "" : ' [aria-label^="Reorder"]';
      await h.drag(
        { css: `[data-testid="list-card"]${hold}` },
        two.left - one.left,
        two.top - one.top,
        {
          hold: 420,
          ms: 900,
        },
      );
    },
  },
  {
    id: "day-to-day",
    name: "A task onto another day",
    at: "/tasks?tab=calendar",
    on: "computer",
    play: async (h) => {
      const pill = '[data-testid="calendar-pill"]';
      const cell = (await h.find({ css: pill })).closest('[role="gridcell"]');
      await h.wait(500);
      const width = cell?.getBoundingClientRect().width ?? 120;
      await h.drag({ css: pill }, width * 2, 0, { ms: 1000 });
    },
  },
  {
    id: "sky-turned",
    name: "The galaxy, turned by hand",
    note: "It goes on for a while when you let go.",
    at: "/",
    hold: 2200,
    play: async (h) => {
      await h.sky();
      const sky = { css: "[data-universe-stage]" };
      await h.drag(sky, 190, 40, { ms: 900 });
      await h.wait(900);
      await h.drag(sky, -120, -70, { ms: 800 });
    },
  },
  {
    id: "sky-nearer",
    name: "Nearer, and farther",
    note: "Two fingers, or a wheel.",
    at: "/",
    hold: 2200,
    play: async (h) => {
      await h.sky();
      const sky = { css: "[data-universe-stage]" };
      if (window.matchMedia("(pointer: coarse)").matches) {
        await h.drag(sky, 55, 40, { pinch: 55, ms: 1100 });
        await h.wait(900);
        await h.drag(sky, -70, -30, { pinch: 125, ms: 1200 });
        return;
      }
      const stage = await h.find(sky);
      for (let i = 0; i < 40; i++) {
        stage.dispatchEvent(
          new WheelEvent("wheel", { deltaY: i < 24 ? -28 : 40, bubbles: true, cancelable: true }),
        );
        await h.wait(24);
      }
    },
  },
];

// ── what your other devices do ──────────────────────────────────────────────
const afar: Scene[] = [
  {
    id: "afar-joined",
    name: "A device comes into the sky",
    at: "/",
    play: async (h) => {
      const all = queryClient.getQueryData<{ data: { id: string }[] }>(keys.devices);
      if (all)
        queryClient.setQueryData(keys.devices, {
          ...all,
          data: all.data.filter((d) => d.id !== "demo-1"),
        });
      await h.sky();
      await h.wait(1200);
      if (all) queryClient.setQueryData(keys.devices, all);
      await h.wait(300);
      emitCosmic({ type: "device_joined", device: "demo-1" });
    },
  },
  {
    id: "afar-created",
    name: "Your iPhone adds a task",
    at: "/tasks",
    play: async (h) => {
      await h.sky();
      const like = h.rows("sp_tasks").find(task("Plan the week"))!;
      await h.made("sp_tasks", { ...like, name: "Bring the umbrella", description: null });
    },
  },
  {
    id: "afar-completed",
    name: "Your iPhone does a task",
    note: "A light falls out of that device's star onto the row.",
    at: "/tasks",
    play: async (h) => {
      await h.sky();
      const now = new Date().toISOString();
      await h.afar("sp_tasks", task("Call the dentist"), { completed: true, completed_at: now });
    },
  },
  {
    id: "afar-uncompleted",
    name: "Your iPhone takes one back",
    at: "/tasks",
    play: async (h) => {
      await h.sky();
      await h.afar("sp_tasks", task("Morning pages"), { completed: false, completed_at: null });
    },
  },
  {
    id: "afar-deleted",
    name: "Your iPhone deletes a task",
    at: "/tasks",
    play: async (h) => {
      await h.sky();
      const now = new Date().toISOString();
      await h.afar("sp_tasks", task("Review pull requests"), { deleted_at: now });
    },
  },
  {
    id: "afar-postponed",
    name: "Your iPhone moves the overdue ones",
    at: "/tasks",
    play: async (h) => {
      await h.sky();
      await h.afar("sp_tasks", task("Reply to the landlord"), { due_date: currentToday() });
    },
  },
  {
    id: "afar-progress",
    name: "Your iPhone moves a goal on",
    at: "/goals",
    play: async (h) => {
      await h.sky();
      await h.tap(/^Open Learning/);
      await h.wait(1200);
      await h.afar("sp_goals", task("Read 12 books"), { current_amount: 9 });
    },
  },
  {
    id: "afar-goal",
    name: "Your iPhone reaches a goal",
    at: "/goals",
    play: async (h) => {
      await h.sky();
      const now = new Date().toISOString();
      await h.afar("sp_goals", task("Give a talk"), { completed: true, completed_at: now });
    },
  },
  {
    id: "afar-routine",
    name: "Your iPhone checks a routine",
    at: "/routines",
    play: async (h) => {
      const today = currentToday();
      const routine = h.rows("sp_routines")[0]!;
      const mine = (l: { routine_id: string; date: string }) =>
        l.routine_id === routine.id && l.date === today;
      h.edit("sp_routine_logs", (rows) => [
        ...rows.filter((l) => !mine(l)),
        { ...rows[0]!, routine_id: routine.id, date: today, amount: 0, completed: false },
      ]);
      await h.sky();
      await h.afar("sp_routine_logs", mine, { completed: true });
    },
  },
];

// ── focus ───────────────────────────────────────────────────────────────────
const focus: Scene[] = [
  {
    id: "focus-start",
    name: "Start",
    at: "/focus",
    play: async (h) => (await h.sky(), h.tap("Start focus")),
  },
  {
    id: "focus-paused",
    name: "Paused",
    at: "/focus",
    play: async (h) => {
      h.timer({ left: 14 * 60 });
      await h.wait(900);
      await h.tap("Pause");
    },
  },
  {
    id: "focus-resumed",
    name: "And on again",
    at: "/focus",
    play: async (h) => {
      h.timer({ left: 14 * 60 });
      await h.wait(700);
      await h.tap("Pause");
      await h.wait(1200);
      await h.tap("Resume");
    },
  },
  {
    id: "focus-ends",
    name: "The last seconds, and the end",
    note: "The light bursts past the edge, and the timer waits for you.",
    at: "/focus",
    play: async (h) => {
      await h.sky();
      h.timer({ left: 7 });
      await h.wait(9500);
    },
  },
  {
    id: "focus-ends-elsewhere",
    name: "The end, seen from Home",
    at: "/",
    play: async (h) => {
      await h.sky();
      h.timer({ left: 4 });
      await h.wait(6000);
    },
  },
  {
    id: "focus-break",
    name: "A break begins",
    at: "/focus",
    play: async (h) => {
      h.timer({ left: 1 });
      await h.sky();
      await h.wait(1500);
      await h.tap("Start short break");
    },
  },
  {
    id: "focus-long-break",
    name: "The long break",
    at: "/focus",
    play: async (h) => {
      h.timer({ left: 1, round: 4 });
      await h.sky();
      await h.wait(1500);
      await h.tap("Start long break");
    },
  },
  {
    id: "focus-break-ends",
    name: "A break is over",
    at: "/focus",
    play: async (h) => {
      h.timer({ left: 5, phase: "short_break", phase_total_ms: 300_000 });
      await h.wait(7000);
    },
  },
  {
    id: "focus-skip",
    name: "Skipping a phase",
    at: "/focus",
    play: async (h) => {
      h.timer({ left: 14 * 60 });
      await h.wait(1200);
      await h.tap("Skip phase");
    },
  },
  {
    id: "focus-end-session",
    name: "Ending the session",
    at: "/focus",
    play: async (h) => {
      h.timer({ left: 14 * 60 });
      await h.wait(1200);
      await h.tap("End session");
    },
  },
  {
    id: "focus-cinema",
    name: "Left alone",
    note: "After five seconds without a touch everything but the eclipse goes away. The timer can be used there: it is paused and goes on. Touch anything else to end it.",
    at: "/focus",
    play: async (h) => {
      await h.sky();
      h.timer({ left: 14 * 60 });
      await h.until(() => document.documentElement.hasAttribute("data-cinema"), 12_000);
      await h.wait(2200);
      await h.tap("Pause");
      await h.wait(1600);
      await h.tap("Resume");
    },
  },
  {
    id: "focus-fullscreen",
    name: "Fullscreen",
    note: "It covers these controls too. Esc, or its own button, ends it.",
    at: "/focus",
    play: async (h) => {
      h.timer({ left: 14 * 60 });
      await h.wait(600);
      await h.tap("Fullscreen");
    },
  },
  {
    id: "focus-stats",
    name: "The last 30 days",
    at: "/focus",
    note: "A phone has the last seven.",
    on: "computer",
    play: taps({ css: '[aria-label="Chart range"] [role="radio"]:last-of-type' }),
  },
  { id: "focus-settings", name: "Timer settings", at: "/focus", play: taps("Timer settings") },
  { id: "block-lists", name: "Block lists", at: "/focus", play: taps("Edit lists") },
  {
    id: "block-list-sites",
    name: "The sites of a list",
    at: "/focus",
    play: taps("Edit lists", { css: '[data-testid="block-list"] button' }),
  },
  {
    id: "block-list-invalid",
    name: "Something that is not a site",
    at: "/focus",
    play: async (h) => {
      await taps("Edit lists", { css: '[data-testid="block-list"] button' })(h);
      await h.type({ css: '[data-testid="block-list"] textarea' }, "not a site");
      await h.tap("Add");
    },
  },
  {
    id: "block-list-new",
    name: "A new block list",
    at: "/focus",
    play: taps("Edit lists", "New block list"),
  },
];

// ── sheets, menus and pickers ───────────────────────────────────────────────
const sheets: Scene[] = [
  { id: "sheet-task", name: "A task", at: "/tasks", play: taps(/^Edit Plan the week/) },
  {
    id: "sheet-task-date",
    name: "Its due date",
    at: "/tasks",
    play: async (h) => {
      await taps(/^Edit Call the dentist/, /^Due date/)(h);
      // Where there is no room for both, the month has the time's place.
      if (!document.querySelector('[data-testid="time-wheel"]')) await h.tap("3:30 PM");
    },
  },
  {
    id: "sheet-quick-date",
    name: "A date for a new task",
    at: "/tasks",
    play: taps(/^Due date/),
  },
  {
    id: "sheet-quick-time",
    name: "And a time",
    at: "/tasks",
    play: taps(/^Due date/, "Add time"),
  },
  {
    id: "sheet-quick-note",
    name: "A note for a new task",
    at: "/tasks",
    play: taps({
      css: '[data-testid="quick-add"] button[aria-haspopup="dialog"]:not([aria-label])',
    }),
  },
  { id: "sheet-quick-list", name: "A list for a new task", at: "/tasks", play: taps("List") },
  {
    id: "sheet-reschedule",
    name: "Reschedule",
    at: "/tasks",
    play: async (h) => {
      const row = await h.find({ css: '[data-testid="task-row"][data-task="Plan the week"]' });
      const again = row.querySelector<HTMLElement>('[aria-label^="Reschedule"]');
      if (again) again.click();
      else {
        await menu(h, row);
        await h.tap({ css: '[role="menu"] [role="menuitem"]:nth-of-type(3)' });
      }
    },
  },
  {
    id: "menu-task",
    name: "The menu of a row",
    note: "A right click, where there is a mouse. On a phone the same is a swipe to the left.",
    on: "computer",
    at: "/tasks",
    play: async (h) => {
      await menu(h, await h.find({ css: '[data-testid="task-row"][data-task="Plan the week"]' }));
    },
  },
  {
    id: "sheet-list-new",
    name: "A new task list",
    at: "/tasks?tab=lists",
    play: taps("New task list"),
  },
  {
    id: "sheet-list-edit",
    name: "Edit a task list",
    at: "/tasks?tab=lists",
    play: taps(/^Open Groceries/, "Edit list"),
  },
  {
    id: "sheet-list-delete",
    name: "Delete a task list?",
    at: "/tasks?tab=lists",
    play: taps(/^Open Groceries/, "Edit list", "Delete"),
  },
  {
    id: "picker-emoji",
    name: "The emoji picker",
    at: "/tasks?tab=lists",
    play: taps("New task list", /^Emoji/),
  },
  { id: "sheet-goal-list-new", name: "A new goal list", at: "/goals", play: taps("New goal list") },
  {
    id: "sheet-goal-list-edit",
    name: "Edit a goal list",
    at: "/goals",
    play: taps(/^Open Health/, "Edit goal list"),
  },
  {
    id: "sheet-goal-new",
    name: "A new goal",
    at: "/goals",
    play: taps(/^Open Health/, "New goal"),
  },
  {
    id: "sheet-goal-counted",
    name: "A goal that is counted",
    at: "/goals",
    play: taps(/^Open Health/, "New goal", /^Progress/),
  },
  {
    id: "sheet-goal-invalid",
    name: "A goal without a total",
    at: "/goals",
    play: async (h) => {
      await taps(/^Open Health/, "New goal", /^Progress/)(h);
      await h.type({ css: '[data-testid="goal-sheet"] input' }, "Swim across the lake");
      await h.tap({ css: '[data-testid="goal-sheet"] [type="submit"]' });
    },
  },
  {
    id: "sheet-goal-edit",
    name: "Edit a goal",
    at: "/goals",
    play: taps(/^Open Health/, {
      css: '[data-testid="goal-row"] button:not([role="checkbox"]):not([aria-label^="Reorder"])',
    }),
  },
  { id: "sheet-event-new", name: "A new event", at: "/goals", play: taps("New event") },
  {
    id: "sheet-event-edit",
    name: "Edit an event",
    at: "/goals",
    play: taps({ css: '[data-testid="event-featured"], [data-testid="event-item"]' }),
  },
  {
    id: "sheet-day",
    name: "A day of your routines",
    note: "A sheet on a phone; beside the month where there is room.",
    at: "/routines",
    play: async (h) => {
      const day = new Date(`${addDays(currentToday(), -1)}T12:00:00Z`).getUTCDate();
      const cells = [...document.querySelectorAll<HTMLElement>('[role="gridcell"][aria-label]')];
      const cell = cells.find((c) =>
        new RegExp(`\\b${day}\\b`).test(c.getAttribute("aria-label")!),
      );
      (cell ?? cells[0])?.click();
      await h.wait(600);
    },
  },
  {
    id: "sheet-routines",
    name: "Manage routines",
    at: "/routines",
    play: taps(/^Manage routines/),
  },
  {
    id: "sheet-routine-new",
    name: "A new routine",
    at: "/routines",
    play: taps(/^Manage routines/, "New routine"),
  },
  {
    id: "sheet-routine-weekdays",
    name: "On some days of the week",
    at: "/routines",
    play: taps(/^Manage routines/, "New routine", "Weekdays"),
  },
  {
    id: "sheet-routine-interval",
    name: "Every few days",
    at: "/routines",
    play: taps(/^Manage routines/, "New routine", "Every N days"),
  },
  {
    id: "sheet-routine-edit",
    name: "Edit a routine",
    at: "/routines",
    play: taps(/^Manage routines/, "Edit Drink water"),
  },
  {
    id: "sheet-routine-delete",
    name: "Delete a routine?",
    at: "/routines",
    play: taps(/^Manage routines/, "Edit Drink water", "Delete"),
  },
  {
    id: "typing-amount",
    name: "Typing an amount",
    at: "/routines",
    play: taps(/^Drink water: .*Tap to type a value/),
  },
  {
    id: "command-bar",
    name: "The command bar",
    note: "⌘K or Ctrl K, on every page.",
    on: "computer",
    at: "/",
    play: async (h) => {
      useUi.getState().setCommandOpen(true);
      await h.find({ css: '[role="dialog"] input' });
    },
  },
  {
    id: "command-bar-typed",
    name: "The command bar, typed into",
    on: "computer",
    at: "/",
    play: async (h) => {
      useUi.getState().setCommandOpen(true);
      await h.type({ css: '[role="dialog"] input' }, "Water the ferns tomorrow");
    },
  },
];

/** A name that no phone has room for. */
const LONG =
  "Call the insurance company and ask whether the new policy covers the bike when it is parked outside overnight";
const cutOff = (h: Hands) =>
  h.edit("sp_tasks", (rows) =>
    rows.map((t) =>
      t.name === "Call the dentist"
        ? {
            ...t,
            name: LONG,
            description: "Have the policy number at hand, and the photos of the lock.",
          }
        : t,
    ),
  );
const readsOn: Scene[] = [
  {
    id: "text-held",
    name: "A long name, held",
    note: "What ends in … shows in full while you hold it, or on a tap where a tap does nothing else.",
    on: "phone",
    at: "/tasks",
    hold: 3600,
    play: async (h) => {
      cutOff(h);
      await h.wait(500);
      await h.drag({ css: `[data-task^="Call the insurance"] button.flex-1` }, 0, 0, { hold: 900 });
    },
  },
  {
    id: "text-hovered",
    name: "A long name, under the mouse",
    on: "computer",
    at: "/tasks",
    hold: 3600,
    play: async (h) => {
      cutOff(h);
      const el = await h.find({ css: `[data-task^="Call the insurance"] .truncate` });
      el.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
      await h.until(() => document.querySelector(".sp-tip") !== null);
    },
  },
];

async function menu(h: Hands, row: HTMLElement): Promise<void> {
  const r = row.getBoundingClientRect();
  const at = { clientX: r.left + r.width / 3, clientY: r.top + r.height / 2 };
  row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, ...at }));
  await h.wait(400);
}

// ── nothing there ───────────────────────────────────────────────────────────
const none = (h: Hands, ...tables: Parameters<Hands["rows"]>[0][]) => {
  for (const table of tables) h.edit(table, () => []);
};
const empty: Scene[] = [
  {
    id: "empty-home",
    name: "Home, with nothing to do",
    at: "/",
    play: (h) => none(h, "sp_tasks", "sp_events", "sp_routines", "sp_routine_logs"),
  },
  { id: "empty-today", name: "Clear skies", at: "/tasks", play: (h) => none(h, "sp_tasks") },
  { id: "empty-all", name: "An open sky", at: "/tasks?tab=all", play: (h) => none(h, "sp_tasks") },
  {
    id: "empty-calendar",
    name: "A day without tasks",
    at: "/tasks?tab=calendar",
    play: (h) => none(h, "sp_tasks"),
  },
  {
    id: "empty-lists",
    name: "No lists yet",
    at: "/tasks?tab=lists",
    play: (h) => none(h, "sp_task_lists", "sp_tasks"),
  },
  {
    id: "empty-list",
    name: "A list with nothing in it",
    at: "/tasks?tab=lists",
    play: async (h) => {
      h.edit("sp_tasks", (rows) => rows.filter((t) => !t.list_id));
      await h.tap(/^Open Groceries/);
    },
  },
  {
    id: "empty-goals",
    name: "No goals, no dates",
    at: "/goals",
    play: (h) => none(h, "sp_goal_lists", "sp_goals", "sp_events"),
  },
  {
    id: "empty-goal-list",
    name: "A planet waiting to grow",
    at: "/goals",
    play: async (h) => {
      none(h, "sp_goals");
      await h.tap(/^Open Health/);
    },
  },
  {
    id: "empty-birthdate",
    name: "No birthdate",
    at: "/goals",
    play: () => {
      queryClient.setQueryData(keys.settings, (s: object | undefined) => ({
        ...s,
        birthdate: null,
      }));
    },
  },
  {
    id: "empty-routines",
    name: "No routines yet",
    at: "/routines",
    play: async (h) => {
      none(h, "sp_routines", "sp_routine_logs");
      await taps(/^Manage routines/)(h);
    },
  },
  {
    id: "empty-day",
    name: "A free day",
    at: "/routines",
    play: (h) =>
      h.edit("sp_routines", (rows) =>
        rows.map((r) => ({ ...r, start_date: addDays(currentToday(), 3) })),
      ),
  },
  {
    id: "empty-blocks",
    name: "No block lists",
    at: "/focus",
    play: (h) => none(h, "sp_block_lists", "sp_block_list_sites"),
  },
  {
    id: "empty-sessions",
    name: "No focus sessions yet",
    at: "/focus",
    play: (h) => {
      none(h, "sp_focus_sessions");
      queryClient.setQueryData(keys.focusStats(30), (s: { days: object[] } | undefined) => ({
        ...s,
        today_minutes: 0,
        total_minutes: 0,
        streak_days: 0,
        days: (s?.days ?? []).map((d) => ({ ...d, minutes: 0 })),
      }));
    },
  },
];

// ── the connection ──────────────────────────────────────────────────────────
const connection: Scene[] = [
  {
    id: "offline",
    name: "Offline",
    note: "A word when it happens. On a phone a pill stays; in the sidebar the status says so.",
    at: "/tasks",
    play: async (h) => {
      await h.wait(1800);
      h.sync({ online: false });
    },
  },
  {
    id: "offline-waiting",
    name: "Changes that wait",
    note: "What you change now is marked until it can be sent.",
    at: "/tasks",
    play: async (h) => {
      await h.sky();
      h.sync({ online: false });
      await h.wait(1200);
      await h.tap(tick("Plan the week"));
      await h.wait(500);
      await h.type("Task name", "Written on a train");
      await h.tap("Add");
    },
  },
  {
    id: "online-again",
    name: "Back online",
    note: "What waited goes up, one light after another.",
    at: "/tasks",
    play: async (h) => {
      await h.sky();
      h.sync({ online: false });
      await h.wait(1000);
      await h.tap(tick("Plan the week"));
      await h.wait(400);
      await h.tap(tick("Review pull requests"));
      await h.wait(400);
      await h.type("Task name", "Written on a train");
      await h.tap("Add");
      await h.wait(2400);
      h.sync({ online: true });
      await h.wait(900);
      h.sync({ pending: 0, waiting: new Set() });
    },
  },
  {
    id: "reconnecting",
    name: "Reconnecting",
    note: "In the sidebar. A phone shows nothing: everything still works.",
    on: "computer",
    at: "/",
    play: (h) => h.sync({ realtime: "disconnected" }),
  },
  {
    id: "rejected",
    name: "A change the server refused",
    at: "/tasks",
    play: () => void toastError("That change couldn't be saved. Your data has been refreshed."),
  },
  {
    id: "new-version",
    name: "A new version",
    at: "/",
    play: () =>
      void toast("New version available", {
        id: "sw-update",
        duration: 60 * 60 * 1000,
        action: { label: "Reload", run: () => window.location.reload() },
      }),
  },
  {
    id: "install-hint",
    name: "Install on iPhone",
    note: "In Safari on an iPhone, until it is installed or dismissed.",
    on: "phone",
    at: "/",
    play: (h) => h.show({ kind: "install" }),
  },
];

// ── messages ────────────────────────────────────────────────────────────────
const messages: Scene[] = [
  {
    id: "toast-undo",
    name: "With Undo",
    at: "/tasks",
    play: taps(/^Edit Review pull requests/, "Delete"),
  },
  {
    id: "toast-tones",
    name: "Every tone",
    at: "/",
    play: async (h) => {
      toast("Selected. Copy it from here.", { duration: 60_000 });
      await h.wait(500);
      toast("PIN changed", { tone: "success", duration: 60_000 });
      await h.wait(500);
      toast("Could not export your data. Try again.", { tone: "error", duration: 60_000 });
      await h.wait(2600);
      toast("You're offline. Keep going.", { tone: "quiet", duration: 60_000 });
    },
  },
];

// ── settings ────────────────────────────────────────────────────────────────
const section = (id: string) => scrollTo(`#${id}`);
const then =
  (...steps: ((h: Hands) => Promise<void> | void)[]) =>
  async (h: Hands) => {
    for (const step of steps) await step(h);
  };
const settings: Scene[] = [
  {
    id: "settings-jump",
    name: "To a section, and back",
    note: "The page glides there, and the heading lands clear of the bar at the top.",
    at: "/settings",
    play: async (h) => {
      const at = () => document.getElementById("connection")!.getBoundingClientRect().top;
      await h.tap("Connection");
      let was = NaN;
      await h.until(() => {
        const now = at();
        const rests = now === was && now < window.innerHeight / 2;
        was = now;
        return rests;
      });
      await h.wait(900);
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
  },
  {
    id: "settings-devices-many",
    name: "Many devices, some long gone",
    note: "Those that are here are lit.",
    at: "/settings",
    world: { oldDevices: true },
  },
  {
    id: "settings-device",
    name: "Sign out a device?",
    at: "/settings",
    play: taps("Revoke iPhone"),
  },
  {
    id: "settings-devices-only",
    name: "Devices, without a connection string",
    at: "/settings",
    world: { database: false },
  },
  { id: "push-off", name: "Notifications, off", at: "/settings", play: section("notifications") },
  {
    id: "push-on",
    name: "Notifications, on",
    at: "/settings",
    world: { push: "on" },
    play: section("notifications"),
  },
  {
    id: "push-blocked",
    name: "Notifications, blocked",
    at: "/settings",
    world: { push: "blocked" },
    play: section("notifications"),
  },
  {
    id: "push-install",
    name: "Notifications on an iPhone, not installed",
    at: "/settings",
    world: { push: "needs-install" },
    play: section("notifications"),
  },
  {
    id: "push-unsupported",
    name: "Notifications, not supported",
    at: "/settings",
    world: { push: "unsupported" },
    play: section("notifications"),
  },
  ...(
    [
      ["arrives", "A test that arrives"],
      ["outdated", "A test, with an outdated device"],
      ["refused", "A test that is refused"],
    ] as const
  ).map(([pushTest, name]): Scene => ({
    id: `push-test-${pushTest}`,
    name,
    at: "/settings",
    world: { push: "on", pushTest },
    play: then(section("notifications"), taps("Send")),
  })),
  {
    id: "apple-key",
    name: "The key for an iPhone app",
    at: "/settings",
    play: taps(/^iPhone app/),
  },
  {
    id: "apple-key-saved",
    name: "The key, saved",
    at: "/settings",
    world: { apple: true },
    play: taps(/^iPhone app/),
  },
  { id: "pin-change", name: "Change PIN", at: "/settings", play: taps(/^Change PIN/) },
  {
    id: "pin-change-mismatch",
    name: "Change PIN, not the same twice",
    at: "/settings",
    play: async (h) => {
      await taps(/^Change PIN/)(h);
      await h.pin(DEMO_PIN);
      await h.wait(400);
      await h.pin("482915");
      await h.wait(400);
      await h.pin("482916");
    },
  },
  {
    id: "pin-changed",
    name: "PIN changed",
    at: "/settings",
    play: async (h) => {
      await taps(/^Change PIN/)(h);
      await h.pin(DEMO_PIN);
      await h.wait(400);
      await h.pin("482915");
      await h.wait(400);
      await h.pin("482915");
    },
  },
  {
    id: "sign-out-unsynced",
    name: "Sign out with changes waiting",
    at: "/settings",
    play: async (h) => {
      h.sync({ pending: 3 });
      await taps("Sign out")(h);
    },
  },
  {
    id: "sign-out-everywhere",
    name: "Sign out everywhere?",
    at: "/settings",
    play: taps("Sign out everywhere"),
  },
  {
    id: "sign-out",
    name: "Signing out",
    at: "/settings",
    play: async (h) => {
      await taps("Sign out")(h);
      await h.until(() => window.location.pathname.endsWith("/lock"));
    },
  },
  {
    id: "extension-section",
    name: "Where to get the extension",
    at: "/settings",
    play: section("extension"),
  },
  { id: "tokens", name: "API tokens", at: "/settings", play: section("tokens") },
  {
    id: "tokens-none",
    name: "API tokens, none yet",
    at: "/settings",
    world: { tokens: false },
    play: section("tokens"),
  },
  {
    id: "token-made",
    name: "A new token",
    at: "/settings",
    play: async (h) => {
      await h.type({ css: "#token-name" }, "Weekly review script");
      await h.tap("Make a token");
      await h.find("Copy token");
    },
  },
  {
    id: "token-revoke",
    name: "Revoke a token?",
    at: "/settings",
    play: taps("Revoke Morning Shortcut"),
  },
  { id: "connection", name: "The connection", at: "/settings", play: section("connection") },
  {
    id: "connection-tested",
    name: "The connection, tested",
    at: "/settings",
    play: taps("Test connection"),
  },
  {
    id: "connection-gone",
    name: "Supabase can't be reached",
    at: "/settings",
    world: { connection: "gone", keys: "unreachable" },
    play: taps("Test connection"),
  },
  {
    id: "connection-behind",
    name: "Tables to bring up to date",
    at: "/settings",
    world: { connection: "behind" },
    play: scrollTo('[data-testid="connection"]'),
  },
  {
    id: "connection-migrated",
    name: "Up to date",
    at: "/settings",
    world: { ms: 60 },
    play: taps("Run migrations"),
  },
  {
    id: "connection-by-hand",
    name: "The SQL by hand",
    at: "/settings",
    world: { migrate: "by-hand", database: false, ms: 60 },
    play: taps("Run migrations"),
  },
  {
    id: "connection-reset-pin",
    name: "RESET_PIN is still set",
    at: "/settings",
    world: { resetPin: true },
    play: scrollTo('[data-testid="connection"]'),
  },
  { id: "data", name: "Export and import", at: "/settings", play: section("data") },
  {
    id: "import",
    name: "Import a file?",
    at: "/settings",
    play: async (h) => {
      const input = (await h.bring({ css: "#data" })).querySelector<HTMLInputElement>(
        'input[type="file"]',
      )!;
      const files = new DataTransfer();
      const text = JSON.stringify({ format: "stellar-planner-export" });
      files.items.add(new File([text], "stellar-planner.json", { type: "application/json" }));
      input.files = files.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
      await h.find("Cancel");
    },
  },
];

// ── when something breaks ───────────────────────────────────────────────────
const broken: Scene[] = [
  {
    id: "broken-page",
    name: "A page hit a problem",
    note: "Try again brings it back.",
    at: "/routines",
    play: async (h) => {
      const rows = h.rows("sp_routines");
      h.edit("sp_routines", () => [null as never]);
      await h.find("Try again");
      h.edit("sp_routines", () => rows);
    },
  },
  {
    id: "broken-app",
    name: "The app hit a problem",
    note: "The last resort. Reload brings everything back.",
    at: "/",
    play: async (h) => {
      const bad = {};
      Object.defineProperty(bad, "sky_neighbours", {
        enumerable: true,
        get() {
          throw new Error("Made for the demo.");
        },
      });
      queryClient.getQueryCache().find({ queryKey: keys.settings })?.setState({ data: bad });
      await h.find("Reload");
    },
  },
  { id: "not-found", name: "An address that leads nowhere", at: "/nowhere" },
];

// ── extension ───────────────────────────────────────────────────────────────
const popup = (
  id: string,
  name: string,
  with_: { status?: "connected" | "offline" | "needs_pin" | "disconnected"; fetched?: boolean },
  before?: (h: Hands) => void | Promise<void>,
  extra: Partial<Scene> = {},
): Scene => ({
  id: `popup-${id}`,
  name,
  at: "/focus",
  ...extra,
  play: async (h) => {
    await before?.(h);
    h.show({ kind: "extension", page: "popup", ...with_ });
    await h.wait(900);
  },
});
const paused = {
  status: "paused",
  phase_ends_at: null,
  paused_remaining_ms: 14 * 60_000,
} as const;
const blocked = (
  id: string,
  name: string,
  before: (h: Hands) => void,
  after?: (h: Hands) => Promise<void>,
  note?: string,
): Scene => ({
  id: `blocked-${id}`,
  name,
  note,
  at: "/focus",
  play: async (h) => {
    before(h);
    h.show({ kind: "extension", page: "blocked" });
    await h.wait(900);
    await after?.(h);
  },
});
const extension: Scene[] = [
  popup("find", "Connecting it", { status: "disconnected" }, undefined, {
    note: `Any address will do, and the PIN is ${DEMO_PIN}.`,
  }),
  popup("pin", "The PIN is needed again", { status: "needs_pin" }),
  popup("locked", "Too many attempts", { status: "needs_pin" }, undefined, {
    world: { attempts: 1 },
    note: "The next PIN locks it.",
  }),
  popup("silent", "No planner there", { status: "disconnected" }, undefined, {
    world: { silent: true },
    note: "Connect to any address: nobody answers.",
  }),
  popup("fetching", "Fetching the timer", { fetched: false }),
  popup("ready", "Ready", {}, undefined, {
    note: "The same timer as on the Focus page: start it here and look there.",
  }),
  popup("focus", "Focusing", {}, (h) => h.timer({ left: 14 * 60 })),
  popup("paused", "Paused", {}, (h) => h.timer({ left: 14 * 60, ...paused })),
  popup("waiting", "Waiting for the break", {}, async (h) => {
    h.timer({ left: 14 * 60 });
    await h.wait(100);
    timerAction("skip");
  }),
  popup("break", "On a break", {}, (h) =>
    h.timer({ left: 200, phase: "short_break", phase_total_ms: 300_000 }),
  ),
  popup("offline", "Offline", { status: "offline" }, (h) => h.timer({ left: 14 * 60 })),
  popup("no-lists", "Nothing to block", {}, (h) => none(h, "sp_block_lists")),
  {
    ...popup("settings", "Its settings", {}),
    play: async (h) => {
      h.show({ kind: "extension", page: "popup" });
      const inside = () =>
        document
          .querySelector<HTMLIFrameElement>('[data-testid="demo-extension"] iframe')
          ?.contentDocument?.querySelector<HTMLElement>('[aria-label="Settings"]');
      await h.until(() => Boolean(inside()));
      inside()?.click();
      await h.wait(400);
    },
  },
  blocked("closed", "A blocked site", (h) => h.timer({ left: 14 * 60 })),
  blocked("paused", "A blocked site, while paused", (h) => h.timer({ left: 14 * 60, ...paused })),
  blocked(
    "opens",
    "It opens again",
    (h) => h.timer({ left: 8 }),
    (h) => h.wait(9000),
    "The light bursts past the edge. In a browser the site you wanted opens then.",
  ),
  {
    id: "toolbar-icons",
    name: "The icon in the toolbar",
    at: "/focus",
    play: (h) => h.show({ kind: "icons" }),
  },
];

export const GROUPS: Group[] = [
  { name: "Opening the app", scenes: opening },
  { name: "Lock", scenes: lock },
  { name: "Setup", scenes: setup },
  { name: "Waiting for data", scenes: waiting },
  { name: "Pages", scenes: pages },
  { name: "What you do", scenes: sky },
  { name: "By hand", scenes: [...byHand, ...readsOn] },
  { name: "Your other devices", scenes: afar },
  { name: "Focus", scenes: focus },
  { name: "Sheets and pickers", scenes: sheets },
  { name: "Nothing there", scenes: empty },
  { name: "Connection", scenes: connection },
  { name: "Messages", scenes: messages },
  { name: "Settings", scenes: settings },
  // It is in the browser of a computer.
  { name: "Extension", scenes: extension.map((s) => ({ ...s, on: "computer" })) },
  { name: "When something breaks", scenes: broken },
];
export const SCENES: Scene[] = GROUPS.flatMap((g) => g.scenes);
