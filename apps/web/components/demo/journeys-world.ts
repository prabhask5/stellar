import type { Task } from "@stellar/db";
import { addDays } from "@stellar/shared";
import { emitCosmic } from "@stellar/universe/bus";
import { keys, queryClient } from "@/lib/client/cache";
import { currentToday } from "@/lib/client/data/core";
import { DEMO_PASSCODE } from "@/lib/client/demo-server";
import { keep } from "@/lib/client/kept";
import { MESSAGES, say } from "@/lib/client/messages";
import { beginAnew } from "@/lib/client/anew";
import {
  does,
  gone,
  named,
  nothing,
  now,
  openPage,
  phone,
  says,
  sheetOpen,
  shut,
  there,
} from "./about";
import type { Hands, Journey } from "./journeys";
import { onItsWay } from "./opens";

let refused: Task | undefined;
/** Enough for the weeks ahead that the list is longer than any screen. */
const AHEAD = [
  "Order the new lenses",
  "Water the lemon tree",
  "Return the library books",
  "Ask Mum about the recipe",
  "Service the bike",
  "Print the photos",
  "Pay the club",
  "Sort the attic",
  "Book the dentist for spring",
  "Write to Ines",
  "Repair the lamp",
  "Plan the garden",
];
const plan = (h: Hands) =>
  h.edit("sp_tasks", (rows) => [
    ...rows,
    ...AHEAD.map((name, i) => ({
      ...rows.find(named("Plan the week"))!,
      id: crypto.randomUUID(),
      name,
      description: null,
      due_date: addDays(currentToday(), 9 + i),
    })),
  ]);

export const devices: Journey = {
  name: "All your devices at once",
  about: "You only watch. Everything here is done on your iPhone and in your browser’s extension.",
  at: "/",
  moments: [
    {
      part: "It comes in",
      says: "Your iPhone comes into the sky.",
      does: async (h) => {
        type List = { data: { id: string }[] };
        const all = queryClient.getQueryData<List>(keys.devices);
        const without = all && { ...all, data: all.data.filter((d) => d.id !== "demo-1") };
        if (without) queryClient.setQueryData(keys.devices, without);
        await h.sky();
        await h.wait(900);
        if (all) queryClient.setQueryData(keys.devices, all);
        await h.wait(300);
        emitCosmic({ type: "device_joined", device: "demo-1" });
      },
      hold: 3000,
    },
    {
      part: "Tasks",
      says: "It writes one down.",
      does: async (h) => {
        const like = h.rows("sp_tasks").find(named("Plan the week"))!;
        await h.made("sp_tasks", { ...like, name: "Bring the umbrella", description: null });
      },
      hold: 2800,
    },
    {
      says: "It gives it another name.",
      does: (h) =>
        h.afar("sp_tasks", named("Bring the umbrella"), { name: "Bring the big umbrella" }),
      hold: 2600,
    },
    {
      says: "It does one: light falls on the row.",
      does: (h) =>
        h.afar("sp_tasks", named("Call the dentist"), { completed: true, completed_at: now() }),
      hold: 3200,
    },
    {
      says: "And the extension another, at the same time.",
      does: async (h) => {
        const done = { completed: true, completed_at: now() };
        await h.afar("sp_tasks", named("Review pull requests"), done, 2);
        await h.wait(350);
        await h.afar("sp_tasks", named("Bring the big umbrella"), done);
      },
      hold: 3400,
    },
    {
      says: "It takes one back, moves one, deletes one.",
      does: async (h) => {
        await h.go("tasks");
        const open = { completed: false, completed_at: null };
        await h.afar("sp_tasks", named("Morning pages"), open);
        await h.wait(2300);
        const today = { due_date: currentToday() };
        await h.afar("sp_tasks", named("Reply to the landlord"), today);
        await h.wait(3000);
        await h.afar("sp_tasks", named("Morning pages"), { deleted_at: now() });
      },
      hold: 2800,
    },
    {
      says: "Further down in the list, nothing moves: it is only said.",
      does: async (h) => {
        plan(h);
        await h.tap("All");
        await h.wait(900);
        await h.down(700);
        const [first] = document.querySelectorAll<HTMLElement>('main [data-testid="task-row"]');
        await h.afar("sp_tasks", named(first?.dataset.task ?? ""), { description: "From afar." });
        await h.until(says("Changed on another device."));
        await h.wait(2200);
        await h.tap("Show");
      },
      passed: nothing,
      hold: 2200,
    },
    {
      part: "Goals",
      says: "It moves a goal on.",
      does: async (h) => {
        await h.go("goals");
        await h.tap(/^Open Learning/);
        await sheetOpen(h);
        await h.afar("sp_goals", named("Read 12 books"), { current_amount: 9 });
      },
      hold: 2600,
    },
    {
      says: "It reaches one.",
      does: async (h) => {
        await shut(h);
        // The page steps aside for whoever only looks on, not for a hand that was just here.
        const left = performance.now();
        await h.until(() => performance.now() - left > 4200);
        await h.afar("sp_goals", named("Give a talk"), { completed: true, completed_at: now() });
      },
      hold: 12_500,
    },
    {
      part: "Routines",
      says: "It ticks off a routine.",
      does: async (h) => {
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
      hold: 2600,
    },
    {
      part: "The timer",
      says: "The extension starts the timer.",
      does: async (h) => {
        await h.go("focus");
        await h.sky();
        h.timer({ left: 25 * 60, changed_by: "demo-2" });
      },
      hold: 3200,
    },
    {
      says: "The iPhone pauses it, and goes on.",
      does: async (h) => {
        h.timer({
          status: "paused",
          phase_ends_at: null,
          paused_remaining_ms: 25 * 60_000 - 4000,
          changed_by: "demo-1",
        });
        await h.wait(2800);
        h.timer({ left: 25 * 60 - 4, changed_by: "demo-1" });
      },
      hold: 2400,
    },
    {
      part: "And the rest",
      says: "Whatever is set there is set here.",
      does: async (h) => {
        await h.go("");
        await h.elsewhere(1, "settings");
        await h.wait(1500);
        await h.elsewhere(2, "focus-settings");
      },
      hold: 2600,
    },
  ],
};

const toKept = async (h: Hands) => {
  await h.tap("Look");
  await h.until(() => window.location.hash === "#kept");
  await h.wait(1700);
};
export const train: Journey = {
  name: "On a train",
  about: "Without a signal everything goes on. What you do waits, and nothing is lost.",
  at: "/tasks",
  moments: [
    {
      part: "No signal",
      says: "The signal goes. It says so once.",
      does: async (h) => {
        await h.sky();
        h.sync({ online: false, signal: false });
      },
      hold: 5200,
    },
    {
      part: "Meanwhile",
      says: "What you do is marked, and counted.",
      does: async (h) => {
        await h.tap(does("Plan the week"));
        await h.wait(900);
        await h.tap(does("Review pull requests"));
        await h.wait(900);
        await h.type("Task name", "Written on a train");
        await h.leave();
        await h.tap("Add");
      },
      hold: 2400,
    },
    {
      says: "Settings says the same, in one sentence.",
      does: async (h) => {
        await h.go("settings");
        await openPage(h, "Connection");
        await h.until(says("No signal. What you do is kept here"));
        await h.wait(2400);
        await h.go("tasks");
      },
      passed: nothing,
      hold: 300,
    },
    {
      part: "Back",
      says: "Back: one light after another goes up.",
      does: async (h) => {
        h.sync({ online: true, signal: true });
        await h.wait(900);
        h.sync({ pending: 0, waiting: new Set() });
      },
      hold: 4400,
    },
    {
      says: "The live updates come back a moment later.",
      only: "computer",
      does: async (h) => {
        h.sync({ realtime: "disconnected" });
        await h.wait(2400);
        h.sync({ realtime: "connected" });
      },
      hold: 900,
    },
    {
      part: "Twice",
      says: "Meanwhile the same words were changed on your iPhone.",
      does: async (h) => {
        const task = h.rows("sp_tasks").find(named("Call the dentist"))!;
        await h.afar("sp_tasks", named("Call the dentist"), {
          name: "Call the dentist about Thursday",
        });
        keep({
          id: "demo-twice",
          kind: "twice",
          at: Date.now(),
          what: "A task",
          table: "sp_tasks",
          row: task.id,
          column: "name",
          stands: "Call the dentist about Thursday",
          other: "Call the dentist before noon",
          mine: true,
        });
        h.say("both");
      },
      hold: 2800,
    },
    {
      says: "Both are kept, and you say which.",
      does: async (h) => {
        await toKept(h);
        await h.tap("Take the kept one");
        await h.wait(1500);
        await h.go("tasks");
      },
      hold: 1600,
    },
    {
      says: "One you deleted was changed there after that. It stays.",
      does: () => say(MESSAGES.stays("Water the plants")),
      hold: 3200,
    },
    {
      part: "Not taken",
      says: "Your server says no to one of them.",
      does: async (h) => {
        // What was not taken is not in the planner, either.
        h.edit("sp_tasks", (rows) => {
          refused = rows.find(named("Written on a train"));
          return rows.filter((task) => task !== refused);
        });
        keep({
          id: "demo-refused",
          kind: "refused",
          at: Date.now(),
          what: "A task",
          words: "Written on a train",
          why: 'new row violates check constraint "sp_tasks_list_no_dates_chk"',
          item: {
            id: "demo-refused",
            at: Date.now(),
            op: { kind: "insert", table: "sp_tasks", row: { ...refused } },
          },
        });
        h.say("refused");
        await h.wait(2600);
        await toKept(h);
      },
      hold: 1600,
    },
    {
      says: "Sent again, or thrown away. Nothing is, before you say so.",
      does: async (h) => {
        await h.tap("Throw it away");
        await h.find({ css: '[role="alertdialog"]' });
        await h.wait(1900);
        await h.tap({ css: '[role="alertdialog"] button:last-of-type' });
        await h.until(gone('[role="alertdialog"]'));
        await h.wait(700);
        await h.tap("Send it again");
        h.edit("sp_tasks", (rows) => (refused ? [...rows, refused] : rows));
      },
      hold: 1800,
    },
    {
      part: "No answer",
      says: "There is signal, and your server says nothing.",
      does: async (h) => {
        h.sync({ pending: 0, waiting: new Set() });
        await h.go("tasks");
        h.sync({ online: false });
        await h.until(says("Your server isn’t answering."), 9000);
      },
      hold: 2600,
    },
    {
      says: "It keeps trying. So can you.",
      does: async (h) => {
        await h.tap("Try now");
        await h.wait(1300);
        h.sync({ online: true });
      },
      hold: 3000,
    },
    {
      part: "Signed out",
      says: "Your iPhone has signed this one out. All of it can still be read.",
      does: async (h) => {
        h.sync({ signedOut: true, pending: 2 });
        await h.wait(2600);
        await h.go("goals");
      },
      hold: 2600,
    },
    {
      says: "Signed in again, the rest is sent.",
      does: async (h) => {
        await h.tap("Sign in");
        await h.until(there('[data-testid="keypad"]'));
        await h.wait(900);
        await h.passcode(DEMO_PASSCODE);
        await h.until(() => !window.location.pathname.endsWith("/lock"));
        h.sync({ signedOut: false, pending: 0 });
      },
      hold: 2400,
    },
  ],
};
const site = "www.youtube.com/watch";
const always = "www.reddit.com/r/all";
const keyIn = async (h: Hands, digits: string) => {
  for (const digit of digits) await h.inside(digit);
};
export const browser: Journey = {
  name: "In your browser",
  about: "The extension: the same timer in the toolbar, and no way to the sites you block.",
  at: "/focus",
  only: "computer",
  moments: [
    {
      part: "Its place",
      says: "Stellar Focus lives in the toolbar.",
      does: async (h) => {
        h.world({ silent: true, attempts: 1, lockSeconds: 4 });
        h.browser({ address: "planner.example.com/focus", fresh: true });
        await h.wait(900);
        await h.tap("Stellar Focus, in the toolbar");
      },
      hold: 1700,
    },
    {
      part: "Finding you",
      says: "It asks where your planner is. Nobody answers yet.",
      does: async (h) => {
        await h.inside("input", "planner.example.com");
        await h.inside("Connect");
      },
      hold: 2400,
    },
    {
      says: "Found. Now the passcode: once wrong, once too often.",
      does: async (h) => {
        h.world({ silent: false });
        await h.inside("Connect");
        await h.wait(1300);
        await keyIn(h, "111111");
        await h.wait(5600);
      },
      hold: 500,
    },
    {
      says: "And the right one.",
      does: (h) => keyIn(h, DEMO_PASSCODE),
      hold: 2800,
    },
    {
      part: "The same timer",
      says: "Started here, it runs there, and the icon counts along.",
      does: async (h) => {
        h.timer({ left: 14 * 60 });
      },
      hold: 2800,
    },
    {
      says: "Paused, waiting for the break, on a break.",
      does: async (h) => {
        const left = { status: "paused", phase_ends_at: null } as const;
        h.timer({ left: 14 * 60, ...left, paused_remaining_ms: 14 * 60_000 });
        await h.wait(2300);
        h.timer({
          status: "awaiting",
          phase: "short_break",
          phase_started_at: null,
          phase_ends_at: null,
          phase_total_ms: 300_000,
        });
        await h.wait(2300);
        h.timer({ left: 200, phase: "short_break", phase_total_ms: 300_000 });
      },
      hold: 2300,
    },
    {
      says: "With no signal it goes on counting.",
      does: async (h) => {
        h.timer({ left: 3 * 60 });
        h.extension({ "sp.status": "offline" });
        await h.wait(2600);
        h.extension({ "sp.status": "connected" });
      },
      hold: 900,
    },
    {
      part: "Its settings",
      says: "What it is connected to, and what it blocks.",
      does: (h) => h.inside('[aria-label="Settings"]'),
      hold: 2600,
    },
    {
      part: "A site you block",
      says: "Off to a site that you keep away from.",
      does: async (h) => {
        await h.tap("Stellar Focus, in the toolbar");
        h.timer({ left: 14 * 60 });
        h.browser({ address: site, blocked: true });
        await h.wait(900);
      },
      hold: 2800,
    },
    {
      says: "It stays closed while you pause.",
      does: (h) =>
        h.timer({
          left: 14 * 60,
          status: "paused",
          phase_ends_at: null,
          paused_remaining_ms: 14 * 60_000,
        }),
      hold: 2400,
    },
    {
      part: "Open again",
      says: "The light bursts, and it opens.",
      does: async (h) => {
        h.timer({ left: 6 });
        await h.wait(7000);
      },
      hold: 2600,
    },
    {
      part: "Always closed",
      says: "A site on the nuclear list, with no timer at all.",
      does: async (h) => {
        h.timer({ status: "idle", phase: "focus", phase_ends_at: null, phase_total_ms: null });
        h.browser({ address: always, blocked: true });
        await h.wait(900);
      },
      hold: 4200,
    },
    {
      says: "Taken off the list on another device, it opens.",
      does: async (h) => {
        h.edit("sp_blocked_sites", (rows) => rows.filter((r) => r.pattern !== "reddit.com"));
        await h.wait(2600);
      },
      hold: 1800,
    },
  ],
};

const TABS = ["All", "Calendar", "Lists"] as const;
export const broken: Journey = {
  name: "When something goes wrong",
  about: "A slow start, no answer, a wrong address, and the last resort.",
  at: "/",
  world: { tables: "coming" },
  ready: (h) => h.unload("coming"),
  moments: [
    {
      part: "A slow start",
      says: "The whole app takes its time.",
      atOnce: true,
      does: (h) => onItsWay(4200, h.signal),
      hold: 200,
    },
    {
      part: "Dust",
      says: "Then the page, in the shape it will have.",
      does: async (h) => {
        await h.wait(2600);
        h.world({ tables: "here" });
      },
      hold: 2000,
    },
    {
      says: "Every page has one of its own.",
      does: async (h) => {
        const wait = async (ms: number) => {
          await h.wait(ms);
          h.world({ tables: "here" });
          await h.wait(1500);
        };
        for (const page of ["tasks", "goals", "routines", "focus"] as const) {
          h.next(() => h.unload("coming"));
          await h.go(page);
          await wait(1700);
          if (page !== "tasks") continue;
          for (const tab of TABS) {
            if (tab === "Lists" && !phone()) continue;
            await h.tap(tab);
            h.unload("coming");
            await wait(1300);
          }
        }
      },
      passed: (h) => h.world({ tables: "here" }),
      hold: 500,
    },
    {
      part: "No answer",
      says: "Nothing comes: the comet burns out.",
      does: async (h) => {
        h.next(() => h.unload("coming"));
        await h.go("");
        await h.wait(1700);
        h.world({ tables: "lost" });
        await h.until(says("Your server isn’t answering."), 9000);
      },
      passed: nothing,
      hold: 2400,
    },
    {
      says: "You can still look around.",
      does: async (h) => {
        for (const page of ["tasks", "goals", "routines", "focus", "tasks"] as const) {
          await h.go(page);
          await h.wait(900);
        }
      },
      passed: nothing,
      hold: 300,
    },
    {
      says: "An answer, after all.",
      does: async (h) => {
        h.world({ tables: "here" });
        await h.tap("Try now");
        await h.until(() => !says("Your server isn’t answering.")());
      },
      passed: nothing,
      hold: 2600,
    },
    {
      part: "A new version",
      says: "Your server has a new Stellar. It waits for you.",
      does: async (h) => {
        say(MESSAGES.version(() => beginAnew()));
        // (Another message has its time first.)
        await h.until(says("A new version is ready."), 12_000);
      },
      passed: nothing,
      hold: 2900,
    },
    {
      says: "When you say so, it comes.",
      does: async (h) => {
        await h.tap("Reload");
        await h.until(gone(".sp-message"));
        await h.until(there("main h1"));
      },
      passed: nothing,
      hold: 1400,
    },
    {
      part: "A wrong address",
      says: "An address that leads nowhere.",
      does: async (h) => {
        await h.visit("/nowhere");
        await h.find("Go home");
      },
      passed: nothing,
      hold: 3200,
    },
    {
      says: "There is a way out.",
      does: async (h) => {
        await h.tap("Go home");
        await h.until(there('[data-testid="today-card"]'));
      },
      passed: nothing,
      hold: 1000,
    },
    {
      part: "A page that breaks",
      says: "A page breaks, and takes only itself along.",
      does: async (h) => {
        const rows = h.rows("sp_routines");
        h.edit("sp_routines", () => [null as never]);
        await h.go("routines");
        await h.find("Try again");
        await h.wait(2400);
        h.edit("sp_routines", () => rows);
      },
      passed: nothing,
      hold: 600,
    },
    {
      says: "Tried again, it is back.",
      does: async (h) => {
        await h.tap("Try again");
        await h.until(gone('[data-testid="picture-broke"]'));
      },
      passed: nothing,
      hold: 1500,
    },
    {
      part: "The last resort",
      says: "The app itself breaks. A reload brings it back.",
      does: async (h) => {
        const mend = await h.breakApp();
        await h.wait(3000);
        mend();
        await h.tap("Reload");
        await h.until(there("main [data-testid], main h1"));
      },
      hold: 1200,
    },
    { says: "Everything is where it was.", does: (h) => h.read(), hold: 1800 },
  ],
};
