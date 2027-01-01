// What the web app makes of the same things: `node ios/Tests/Core/golden.mjs` writes golden.jsonl, which RulesTests.swift
// holds the app on the iPhone to. Run again after a change of a rule in packages/shared.
import { writeFileSync } from "node:fs";
import * as f from "../../../packages/shared/src/fixtures.ts";
import * as dates from "../../../packages/shared/src/dates.ts";
import * as progress from "../../../packages/shared/src/progress.ts";
import * as recurrence from "../../../packages/shared/src/recurrence.ts";
import * as timer from "../../../packages/shared/src/timer.ts";
import * as views from "../../../packages/shared/src/task-views.ts";
import { hash32, seededRandom } from "../../../packages/shared/src/hash.ts";
import { countdown, countdownUnits } from "../../../packages/shared/src/countdown.ts";
import { normalizeSitePattern } from "../../../packages/shared/src/normalize.ts";

const random = seededRandom(20261231);
const int = (from, to) => from + Math.floor(random() * (to - from + 1));
const pick = (all) => all[int(0, all.length - 1)];
const day = (from = "2024-01-01", days = 1500) => dates.addDays(from, int(0, days));
const clock = () => `${String(int(0, 23)).padStart(2, "0")}:${String(int(0, 59)).padStart(2, "0")}`;
const zones = ["Europe/London", "America/New_York", "Asia/Kolkata", "Pacific/Auckland", "UTC"];
const times = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const moment = () =>
  Date.UTC(
    int(2024, 2028),
    int(0, 11),
    int(1, 28),
    int(0, 23),
    int(0, 59),
    int(0, 59),
    int(0, 999),
  );

// Every step of every timer, as the web app has the state after it.
const EPOCH = Date.UTC(2026, 0, 5, 9);
const timers = f.TIMER_FIXTURES.map((one) => {
  let state = timer.IDLE_TIMER_STATE;
  return {
    name: one.name,
    settings: one.settings,
    steps: one.steps.map((step) => {
      const now = EPOCH + step.at * 1000;
      const seen = step.expectedVersion ?? state.version;
      const r = timer.applyTimerAction(state, one.settings, step.action, seen, now, {
        newSessionId: () => "sitting",
      });
      state = r.state;
      return {
        action: step.action,
        now,
        seen,
        ok: r.ok,
        error: r.error ?? null,
        state,
        session: r.session,
      };
    }),
  };
});

const tasks = times(160, (i) => {
  const list = random() < 0.2 ? pick(["a", "b"]) : null;
  const due = list || random() < 0.15 ? null : dates.addDays("2026-12-31", int(-5, 9));
  const completed = random() < 0.3;
  return {
    id: `t${String(i).padStart(3, "0")}`,
    name: `Task ${i}`,
    due_date: due,
    due_time: due && random() < 0.4 ? clock() : null,
    list_id: list,
    completed,
    completed_at: completed ? "2026-12-31T09:00:00Z" : null,
    sort_order: (i + 1) * 1024,
    deleted_at: null,
    created_at: `2026-12-01T00:${String(i % 60).padStart(2, "0")}:00Z`,
  };
});
const ids = (all) => all.map((t) => t.id);
const today = views.todayView(tasks, "2026-12-31");

const goals = times(60, () =>
  times(int(0, 6), () => {
    const type = pick(["todo", "progress"]);
    return {
      type,
      completed: random() < 0.5,
      current_amount: int(0, 30),
      total_amount: type === "todo" ? null : int(1, 20),
    };
  }),
);
const frequencies = [
  { frequency: "daily", weekdays: null, interval_days: null },
  { frequency: "interval", weekdays: null, interval_days: 3 },
  ...[[1, 2, 3, 4, 5], [0, 6], [0, 1, 2, 3, 4, 5, 6], [], [1, 3, 5], [0, 2], [6]].map(
    (weekdays) => ({
      frequency: "weekdays",
      weekdays,
      interval_days: null,
    }),
  ),
];
const sites = [
  ...f.SITE_FIXTURES.map((s) => s.input),
  "müller.de",
  "bücher.example",
  "例え.jp",
  "ftp://files.example.com",
  "a..b",
  "youtube",
  "x".repeat(260) + ".com",
  "https://a:b@www.example.org:443/x@y?z",
  "example.com:80",
  "ex ample.com",
  "WWW.Example.COM.",
];

const golden = {
  recurrence: f.RECURRENCE_FIXTURES,
  streaks: f.STREAK_FIXTURES,
  timers,
  sites: sites.map((input) => {
    const r = normalizeSitePattern(input);
    return { input, value: r.ok ? r.value : null, message: r.ok ? null : r.message };
  }),
  next: times(40, () => {
    const start_date = day();
    const routine = {
      start_date,
      end_date: random() < 0.4 ? dates.addDays(start_date, int(0, 60)) : null,
      ...pick(frequencies),
    };
    const from = dates.addDays(start_date, int(-10, 40));
    return { routine, from, dates: recurrence.nextScheduledDates(routine, from, 14) };
  }),
  frequencies: frequencies.map((it) => ({ ...it, said: recurrence.scheduleSummary(it) })),
  months: times(40, () => {
    const date = day();
    const n = int(-40, 40);
    const weekStart = pick([0, 1]);
    const { year, month } = dates.parts(date);
    return {
      date,
      n,
      weekStart,
      added: dates.addMonths(date, n),
      week: dates.startOfWeek(date, weekStart),
      grid: dates.monthGrid(year, month, weekStart).map((w) => w.map((c) => c.date)),
    };
  }),
  spans: times(80, () => {
    const now = moment();
    const zone = pick(zones);
    const weekStart = pick([0, 1]);
    const birthdate = random() < 0.2 ? null : day("1950-01-01", 20000);
    return {
      now,
      zone,
      weekStart,
      birthdate,
      years: 80,
      ...progress.timeProgress(now, zone, weekStart, birthdate, 80),
    };
  }),
  countdowns: times(200, () => {
    const now = moment();
    const zone = pick(zones);
    const here = dates.zonedParts(now, zone).date;
    const event = {
      date: dates.addDays(here, pick([0, 0, 1, int(-3, 3), int(0, 40), int(0, 900)])),
      time: random() < 0.4 ? null : clock(),
    };
    const it = countdown(now, event, zone);
    return { now, zone, event, it, units: countdownUnits(it) };
  }),
  goals: goals.map((all) => ({
    goals: all.map((g) => ({
      ...g,
      share: progress.goalProgress(g),
      over: progress.goalOver(g),
      reached: progress.isGoalComplete(g),
    })),
    list: progress.listProgress(all),
  })),
  percents: [0, 0.004, 0.005, 0.334, 0.995, 0.9999, 1, 1.4].map((n) => [n, progress.toPercent(n)]),
  amounts: [
    0, 1, 2.5, 12, 12.345, 999, 1000, 12000, 1234567.891, 0.004, 0.0456, 0.1, 0.05, -3, -1234.5,
    1.2e12, 2.5e13, 1.25e15, 3e18,
  ].map((n) => [n, progress.formatAmount(n)]),
  durations: [0, 1, 45, 60, 75, 59.6, 600].map((n) => [n, progress.formatDuration(n)]),
  clocks: [0, 1, 999, 1000, 59_001, 1_377_000, 3_600_000, 3_723_000].map((n) => [
    n,
    timer.formatClock(n),
  ]),
  days: times(40, () => {
    const date = dates.addDays(
      "2026-12-31",
      pick([-1, 0, 1, int(2, 8), int(-60, 60), int(-900, 900)]),
    );
    return {
      date,
      relative: dates.relativeDayName(date, "2026-12-31"),
      long: dates.formatLongDate(date),
    };
  }),
  times: ["00:00", "00:05", "09:30", "12:00", "12:59", "23:59"].map((t) => [
    t,
    dates.formatTime(t),
  ]),
  hashes: ["", "a", "1e2f3a4b-0000-4000-8000-000000000001", "ünï"].map((t) => [
    t,
    hash32(t),
    hash32(t, 2),
  ]),
  tasks,
  today: { overdue: ids(today.overdue), today: ids(today.today) },
  all: [false, true].map((done) =>
    views.allView(tasks, "2026-12-31", done).map((g) => ({ key: g.key, ids: ids(g.tasks) })),
  ),
  lists: [false, true].map((done) => ids(views.listView(tasks, "a", done))),
  due: tasks.slice(0, 60).map((t) => [t.id, views.dueLabel(t, "2026-12-31")]),
};
writeFileSync(new URL("golden.jsonl", import.meta.url), JSON.stringify(golden) + "\n");
