import { addDays } from "@stellar/shared";
import { emitCosmic } from "@stellar/universe/bus";
import { currentToday } from "@/lib/client/data/core";
import {
  answer,
  does,
  gone,
  LONG_NAME,
  lookAt,
  nothing,
  phone,
  row,
  search,
  sheetOpen,
  shut,
  there,
} from "./about";
import type { Hands, Journey } from "./journeys";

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
const OPEN_TASK = '[data-testid="today-tab"] [role="checkbox"][aria-checked="false"]';

export const tasks: Journey = {
  name: "A day of tasks",
  about: "Writing things down, getting them done, and changing your mind.",
  at: "/tasks",
  moments: [
    { part: "Today", says: "What today asks of you.", does: (h) => h.read(), hold: 700 },
    {
      part: "Writing it down",
      says: "A new task becomes a star.",
      does: async (h) => {
        await h.sky();
        await h.type("Task name", "Look at the stars tonight");
        await h.leave();
        await h.tap("Add");
      },
      hold: 2800,
    },
    {
      says: "One with a day and a time.",
      does: async (h) => {
        await h.type("Task name", "Pick up the prints");
        await h.leave();
        await h.tap(/^Due date/);
        await h.wait(1500);
        await h.tap("Add time");
        await h.wait(1800);
        await h.closeTop();
      },
      hold: 500,
    },
    {
      says: "And a note to go with it.",
      does: async (h) => {
        await h.tap({
          css: '[data-testid="quick-add"] button[aria-haspopup="dialog"]:not([aria-label])',
        });
        await h.wait(900);
        await h.type({ css: '[role="dialog"] textarea' }, "They close at six.");
        await h.tap("Save");
        await h.until(gone('[role="dialog"]'));
        await h.wait(500);
        await h.tap("Add");
      },
      hold: 1600,
    },
    {
      says: "Or straight into a list, without a day.",
      does: async (h) => {
        await h.type("Task name", "Oat crackers");
        await h.leave();
        await h.tap("List");
        await h.wait(1300);
        await h.tap(/Groceries$/);
        await h.wait(1100);
        await h.tap("Add");
      },
      hold: 1800,
    },
    {
      part: "Getting it done",
      says: "What was left of yesterday moves to today.",
      does: (h) => h.tap("Move all to today"),
      hold: 3400,
    },
    {
      says: "A swipe, and it is done.",
      only: "phone",
      does: (h) => h.drag(row("Reply to the landlord"), 150, 0),
      hold: 3000,
    },
    {
      says: "Done: its star goes out in a blaze.",
      does: (h) => h.tap(does("Review pull requests")),
      hold: 3400,
    },
    {
      says: "Not done after all.",
      does: async (h) => {
        await openDone(h);
        await h.tap(/^Edit Morning pages/);
        await sheetOpen(h);
        await h.wait(900);
        await h.tap("Mark as not done");
        await h.until(gone('[role="dialog"]'));
      },
      hold: 2200,
    },
    {
      part: "Another day",
      says: "A swipe the other way: another day, or away.",
      only: "phone",
      does: async (h) => {
        await h.drag(row("Morning pages"), -170, 0);
        await h.wait(1500);
        await h.tap(/^Reschedule/);
        await h.wait(1700);
        await h.closeTop();
      },
      hold: 700,
    },
    {
      part: "Another day",
      says: "The other mouse button has a menu.",
      only: "computer",
      does: async (h) => {
        await h.menu(row("Morning pages"));
        await h.wait(1700);
        await h.tap({ css: '[role="menu"] [role="menuitem"]:nth-of-type(3)' });
        await h.wait(1700);
        await h.closeTop();
      },
      hold: 700,
    },
    {
      says: "Swiped all the way, it is deleted.",
      only: "phone",
      does: (h) => h.drag(row("Morning pages"), -290, 0, { ms: 1100 }),
      hold: 2800,
    },
    {
      part: "All about one",
      says: "Everything a task can have.",
      does: async (h) => {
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
      says: "Its sheet can be pulled away.",
      only: "phone",
      does: async (h) => {
        await h.tap(/^Edit Plan the week/);
        await sheetOpen(h);
        await h.wait(700);
        await h.drag({ css: "[data-sheet-grabber]" }, 0, 420, { ms: 620 });
        // Where a script can't make a touch (WebKit on a computer) it is still there.
        if (!(await h.comes(gone('[role="dialog"]'), 1500))) await shut(h);
      },
      hold: 900,
    },
    {
      says: "Deleted, and brought back.",
      does: async (h) => {
        await h.tap(/^Edit Pick up the prints/);
        await sheetOpen(h);
        await h.wait(500);
        await h.tap("Delete");
        await h.wait(2400);
        await h.tap("Undo");
      },
      hold: 2200,
    },
    {
      says: "A name with no room for all of it, held to be read.",
      only: "phone",
      does: async (h) => {
        rename(h, "Call the dentist");
        await h.wait(600);
        await h.drag({ css: `[data-task^="Call the insurance"] button:has(.sp-row__name)` }, 0, 0, {
          hold: 900,
        });
      },
      hold: 2600,
    },
    {
      says: "A name with no room for all of it, under the mouse.",
      only: "computer",
      does: async (h) => {
        rename(h, "Call the dentist");
        await h.wait(600);
        await h.hover({ css: `[data-task^="Call the insurance"] .truncate` });
        await h.until(there(".sp-tip"));
      },
      hold: 2800,
    },
    {
      part: "All of it",
      says: "One after the other, until nothing is left.",
      does: async (h) => {
        for (let i = 0; i < 8 && document.querySelector(OPEN_TASK); i++) {
          await h.tap({ css: OPEN_TASK });
          await h.wait(1400);
        }
      },
      hold: 4600,
    },
  ],
};

export const planning: Journey = {
  name: "Planning ahead",
  about: "The whole list, the calendar, and lists of your own.",
  at: "/tasks",
  moments: [
    {
      part: "Everything",
      says: "All of it, by when it is due.",
      does: async (h) => {
        await h.tap("All");
        await h.wait(1200);
        await h.read();
      },
      hold: 700,
    },
    {
      part: "The month",
      says: "The month, and the one after it.",
      does: async (h) => {
        await h.tap("Calendar");
        await h.wait(1600);
        await h.tap("Next month");
        await h.wait(1300);
        await h.tap("Previous month");
      },
      hold: 1300,
    },
    {
      says: "The week, closer.",
      only: "computer",
      does: async (h) => {
        await h.tap("Week");
        await h.wait(1900);
        await h.tap("Month");
      },
      hold: 1000,
    },
    {
      says: "A task is taken to another day.",
      only: "computer",
      does: async (h) => {
        const pill = '[data-testid="calendar-pill"]';
        const cell = (await h.find({ css: pill })).closest('[role="gridcell"]');
        await h.drag({ css: pill }, (cell?.getBoundingClientRect().width ?? 120) * 2, 0, {
          ms: 1100,
        });
      },
      hold: 1700,
    },
    {
      part: "Lists",
      says: "Lists, for everything without a date.",
      does: async (h) => {
        if (phone()) await h.tap("Lists");
        else await lookAt(h, '[data-testid="task-lists"]');
      },
      hold: 1600,
    },
    {
      says: "In the order you want them.",
      does: async (h) => {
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
      part: "One of them",
      says: "What is in it.",
      does: async (h) => {
        await h.tap(/^Open Groceries/);
        await sheetOpen(h);
        await h.wait(900);
        await h.tap(does("Lemons"));
      },
      hold: 1900,
    },
    {
      says: "In a list a task has no date.",
      does: async (h) => {
        await h.tap(/^Edit Oat milk/);
        await sheetOpen(h);
        await h.wait(1700);
        await shut(h);
      },
      passed: nothing,
      hold: 500,
    },
    {
      says: "Another name for it.",
      does: async (h) => {
        await h.tap("Edit list");
        await sheetOpen(h);
        await h.type("Name", "The market");
        await h.leave();
        await h.tap("Save");
        await h.wait(900);
      },
      hold: 1000,
    },
    {
      part: "Without it",
      says: "Gone with everything in it: that is asked first.",
      does: async (h) => {
        await h.tap("Edit list");
        await sheetOpen(h);
        await h.tap("Delete");
        await answer(h, "Delete");
      },
      hold: 2600,
    },
  ],
};

export const goals: Journey = {
  name: "Reaching for something",
  about: "Dates to count down to, goals that grow, and what happens when one is reached.",
  at: "/goals",
  moments: [
    {
      part: "Time",
      says: "Your day, your year, your life.",
      does: (h) => h.read(),
      hold: 700,
    },
    {
      part: "A date",
      says: "The next one you look forward to.",
      does: async (h) => {
        await h.tap({ css: '[data-testid="event-featured"], [data-testid="event-item"]' });
        await sheetOpen(h);
        await h.wait(1500);
        await shut(h);
      },
      hold: 500,
    },
    {
      says: "And when it is here.",
      does: async (h) => {
        await h.top();
        await h.sky();
        const next = h.rows("sp_events")[0]!;
        const here = (days: number) => ({
          date: addDays(currentToday(), -days),
          // A whole day: it says "Today" for as long as that is.
          time: null,
        });
        h.edit("sp_events", (rows) =>
          rows.map((e) => (e.id === next.id ? { ...e, ...here(0) } : e)),
        );
        emitCosmic({ type: "event_arrived", id: next.id });
        await h.wait(5200);
        // The day after it is one that has passed, and another one is next.
        h.edit("sp_events", (rows) =>
          rows.map((e) => (e.id === next.id ? { ...e, ...here(1) } : e)),
        );
        await lookAt(h, '[data-testid="event-item"]:last-of-type');
      },
      passed: nothing,
      hold: 2600,
    },
    {
      part: "A list of goals",
      says: "What you want to reach, and how far you are.",
      does: async (h) => {
        await h.tap(/^Open Health/);
        await sheetOpen(h);
      },
      hold: 1700,
    },
    {
      says: "One of them, looked at closely.",
      does: async (h) => {
        await h.tap({
          css: '[data-testid="goal-row"] button:not([role="checkbox"]):not([aria-label^="Reorder"])',
        });
        await sheetOpen(h);
        await h.wait(1500);
        await shut(h);
      },
      passed: nothing,
      hold: 400,
    },
    {
      says: "And the list itself.",
      does: async (h) => {
        await h.tap("Edit goal list");
        await sheetOpen(h);
        await h.wait(1500);
        await shut(h);
        await shut(h);
      },
      hold: 500,
    },
    {
      part: "A step",
      says: "A step, and another one.",
      does: async (h) => {
        await h.tap(/^Open Learning/);
        await sheetOpen(h);
        await h.tap("Increase Read 12 books");
        await h.wait(1600);
        await h.tap("Increase Read 12 books");
      },
      hold: 2300,
    },
    {
      says: "And past it: the bar begins another round.",
      does: async (h) => {
        for (const current_amount of [15, 27, 39]) {
          h.edit("sp_goals", (rows) =>
            rows.map((g) => (g.name === "Read 12 books" ? { ...g, current_amount } : g)),
          );
          await h.wait(2000);
        }
      },
      passed: nothing,
      hold: 900,
    },
    {
      part: "Reached",
      says: "Reached: two galaxies become one.",
      does: (h) => h.tap(does("Give a talk")),
      hold: 12_500,
    },
  ],
};

export const routines: Journey = {
  name: "Every day a little",
  about: "Habits, their streaks, and a day that is whole.",
  at: "/routines",
  ready: (h) => h.edit("sp_routine_logs", (rows) => rows.filter((l) => l.date !== currentToday())),
  moments: [
    { part: "Today", says: "Today, and the month so far.", does: (h) => h.read(), hold: 700 },
    {
      part: "One done",
      says: "The first one of the day.",
      does: async (h) => {
        await h.sky();
        await h.tap(/^Complete “.*Meditate”/);
      },
      hold: 2500,
    },
    {
      says: "Some are counted: tap by tap, or typed.",
      does: async (h) => {
        await h.tap(/^Increase .*Drink water/);
        await h.wait(700);
        await h.tap(/^Increase .*Drink water/);
        await h.wait(900);
        await h.tap(/^Drink water: .*Tap to type a value/);
        await h.wait(700);
        await h.type({ css: 'main [data-testid="day-panel"] input' }, "8");
        await h.key("Enter");
      },
      hold: 2100,
    },
    {
      part: "A whole day",
      says: "The last one: the day is whole.",
      does: async (h) => {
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
      part: "Yesterday",
      says: "Another day, to look back or to put right.",
      does: async (h) => {
        await h.day(-1);
        await h.wait(2000);
        if (document.querySelector('[role="dialog"]')) await h.closeTop();
      },
      passed: nothing,
      hold: 600,
    },
    {
      says: "Tomorrow, and what it will bring.",
      does: async (h) => {
        await h.day(1);
        await h.wait(2200);
        if (document.querySelector('[role="dialog"]')) await h.closeTop();
      },
      passed: nothing,
      hold: 600,
    },
    {
      part: "All of them",
      says: "Every routine you have.",
      does: (h) => h.tap(/^Manage routines/),
      hold: 1500,
    },
    {
      says: "More water, from now on.",
      does: async (h) => {
        await h.tap("Edit Drink water");
        await sheetOpen(h);
        await h.wait(700);
        await h.type("Daily total", "10");
        await h.leave();
      },
      hold: 700,
    },
    {
      says: "Or none at all? No.",
      does: async (h) => {
        await h.tap("Delete");
        await answer(h, "Stay");
        await h.wait(500);
        await h.tap("Save");
        await h.until(gone('[role="dialog"]'));
      },
      hold: 1200,
    },
  ],
};

export const focus: Journey = {
  name: "Time to focus",
  about: "One timer for every device, with the galaxy gathered around it.",
  at: "/focus",
  moments: [
    {
      part: "The timer",
      says: "The timer, and how it has been going.",
      does: (h) => h.read(),
      hold: 700,
    },
    {
      says: "Thirty days of it.",
      only: "computer",
      does: async (h) => {
        await h.tap({ css: '[aria-label="Chart range"] [role="radio"]:last-of-type' });
        await h.wait(1400);
      },
      passed: nothing,
      hold: 900,
    },
    {
      says: "How long, and how often.",
      does: async (h) => {
        await h.top();
        await h.tap("Timer settings");
        await sheetOpen(h);
        await h.wait(700);
        await h.read();
        await shut(h);
      },
      passed: nothing,
      hold: 500,
    },
    {
      part: "Kept away",
      says: "Two lists: for while you focus, and for always.",
      does: async (h) => {
        await lookAt(h, '[data-testid="nuclear-list"]');
        await h.wait(1300);
        await h.tap("Edit sites, Nuclear block list");
        await sheetOpen(h);
        await h.wait(1500);
        await h.type({ css: '[data-testid="sites-editor"] textarea' }, "games.example.com");
        await h.leave();
        await h.tap("Add");
        await h.wait(1300);
        await h.tap("Remove games.example.com");
        await h.wait(900);
        await shut(h);
      },
      passed: nothing,
      hold: 500,
    },
    {
      says: "Switched off, it keeps its sites and blocks none.",
      does: async (h) => {
        await h.tap("Nuclear block list");
        await h.wait(1900);
        await h.tap("Nuclear block list");
      },
      passed: nothing,
      hold: 900,
    },
    {
      says: "Not every word is a site.",
      does: async (h) => {
        await h.tap("Edit sites, Focus block list");
        await sheetOpen(h);
        await h.wait(700);
        await h.type({ css: '[data-testid="sites-editor"] textarea' }, "not a site");
        await h.leave();
        await h.tap("Add");
        await h.wait(2000);
        await h.type({ css: '[data-testid="sites-editor"] textarea' }, "news.example.com");
        await h.leave();
        await h.tap("Add");
        await h.wait(1300);
        if (document.querySelector('[role="dialog"]')) await h.closeTop();
        await h.top();
      },
      passed: async (h) => {
        if (document.querySelector('[role="dialog"]')) await h.closeTop();
      },
      hold: 500,
    },
    {
      part: "It begins",
      says: "Light gathers, and it begins.",
      does: async (h) => {
        await h.sky();
        await h.tap("Start focus");
      },
      hold: 3500,
    },
    { says: "A pause: the light draws back.", does: (h) => h.tap("Pause"), hold: 2700 },
    { says: "And on again.", does: (h) => h.tap("Resume"), hold: 2000 },
    {
      says: "From the keyboard, too: / finds the timer.",
      only: "computer",
      does: async (h) => {
        for (const [word, command] of [
          ["pause", /^Pause focus/],
          ["resume", /^Resume focus/],
        ] as const) {
          await search(h);
          await h.wait(500);
          await h.type({ css: '[role="dialog"] input' }, word);
          await h.wait(900);
          await h.tap(command);
          await h.until(gone('[role="dialog"]'));
          await h.wait(1500);
        }
      },
      passed: nothing,
      hold: 700,
    },
    {
      says: "The focus list switched off, its sites stay open.",
      does: async (h) => {
        await lookAt(h, '[data-testid="focus-list"]');
        await h.wait(900);
        await h.tap("Focus block list");
        await h.wait(2200);
        await h.tap("Focus block list");
      },
      passed: nothing,
      hold: 1400,
    },
    {
      part: "Only the timer",
      says: "Left alone, everything else steps aside.",
      does: async (h) => {
        await h.until(there("html[data-cinema]"), 14_000);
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
      says: "Or it has the whole screen.",
      does: async (h) => {
        await h.tap("Fullscreen");
        await h.wait(3000);
        await h.tap("Exit fullscreen");
      },
      passed: nothing,
      hold: 1000,
    },
    {
      part: "The end of it",
      says: "The last seconds, and the end.",
      does: async (h) => {
        await h.top();
        h.timer({ left: 7 });
        await h.until(there('[data-status="awaiting"]'), 14_000);
      },
      hold: 4000,
    },
    {
      says: "A break: light settles like snow.",
      does: (h) => h.tap("Start short break"),
      hold: 3500,
    },
    {
      says: "The break is over.",
      does: async (h) => {
        h.timer({ left: 4, phase: "short_break", phase_total_ms: 300_000 });
        await h.wait(5200);
      },
      hold: 1500,
    },
    {
      part: "Round after round",
      says: "The next one, skipped.",
      does: async (h) => {
        await h.tap("Start focus");
        await h.wait(1800);
        await h.tap("Skip phase");
      },
      hold: 1800,
    },
    {
      says: "After four of them, the long break.",
      does: async (h) => {
        h.timer({ left: 2, round: 4 });
        await h.wait(3600);
        await h.tap("Start long break");
      },
      hold: 2500,
    },
    {
      says: "Enough for today: embers.",
      only: "phone",
      does: (h) => h.tap("End session"),
      hold: 3500,
    },
    {
      says: "Enough for today: embers.",
      only: "computer",
      does: async (h) => {
        await search(h);
        await h.type({ css: '[role="dialog"] input' }, "end");
        await h.wait(900);
        await h.tap(/^End focus session/);
        await h.until(gone('[role="dialog"]'));
      },
      hold: 3500,
    },
    {
      part: "On another page",
      says: "Begun, and off to look at the day.",
      does: async (h) => {
        await h.tap("Start focus");
        await h.wait(1500);
        await h.go("");
        await h.sky();
        emitCosmic({ type: "focus_started" });
      },
      hold: 3000,
    },
    {
      says: "Its end reaches you there, too.",
      does: async (h) => {
        h.timer({ left: 3 });
        await h.wait(3400);
      },
      hold: 4600,
    },
    {
      says: "And so does the break.",
      does: () => emitCosmic({ type: "focus_break" }),
      hold: 3400,
    },
  ],
};
