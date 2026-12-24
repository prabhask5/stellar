/**
 * What a page is laid out with while its data loads. Nobody sees it (see `.sp-ink`), but the
 * dust on the screen is measured from it, so a page that loads already has the shape of a
 * page that is full. Invented, and only as much as fills the first screen.
 */
import type {
  BlockList,
  BlockListSite,
  CountdownEvent,
  FocusSession,
  FocusSettings,
  FocusState,
  Goal,
  GoalList,
  Routine,
  Task,
  TaskList,
} from "@stellar/db";
import { addDays, type DateStr } from "@stellar/shared";
import type { FocusTotals } from "./focus-stats";

const base = {
  user_id: "",
  created_at: "",
  updated_at: "",
  deleted_at: null,
};
const id = (kind: string, n: number) => `sample-${kind}-${n}`;

const list = (kind: string) => (row: [emoji: string, name: string], i: number) => ({
  ...base,
  id: id(kind, i),
  emoji: row[0],
  name: row[1],
  sort_order: i,
});

export const SAMPLE_LISTS = (
  [
    ["🛒", "Groceries"],
    ["📚", "Reading list"],
    ["✈️", "Trip to Lisbon"],
  ] as [string, string][]
).map(list("list")) as TaskList[];

const task = (n: number, name: string, more: Partial<Task> = {}): Task => ({
  ...base,
  id: id("task", n),
  name,
  description: null,
  due_date: null,
  due_time: null,
  list_id: null,
  completed: false,
  completed_at: null,
  sort_order: n,
  ...more,
});

export const sampleTasks = (today: DateStr): Task[] => [
  task(1, "Reply to the landlord", { due_date: addDays(today, -1) }),
  task(2, "Call the dentist", { due_date: today, due_time: "15:30" }),
  task(3, "Plan the week", { due_date: today, description: "Three outcomes, not thirty tasks." }),
  task(4, "Review pull requests", { due_date: today }),
  ...[3, 1, 2].flatMap((open, l) =>
    Array.from({ length: open }, (_, i) =>
      task(10 * (l + 1) + i, "Something", { list_id: id("list", l) }),
    ),
  ),
];

export const SAMPLE_GOAL_LISTS = (
  [
    ["💪", "Get strong"],
    ["🧠", "Learn"],
    ["🚲", "Bike fund"],
  ] as [string, string][]
).map(list("goals")) as GoalList[];

export const SAMPLE_GOALS = [
  [0, 262, 300],
  [0, 7, 10],
  [1, 17, 24],
  [1, 4, 12],
  [2, 9, 12],
].map(([l, at, of], i) => ({
  ...base,
  id: id("goal", i),
  list_id: id("goals", l!),
  name: "Something to reach",
  description: null,
  type: "progress",
  current_amount: at,
  total_amount: of,
  unit: null,
  completed: false,
  completed_at: null,
  sort_order: i,
})) as Goal[];

export const sampleEvents = (today: DateStr): CountdownEvent[] =>
  (
    [
      ["🏃", "Half marathon", 11],
      ["✈️", "Lisbon trip", 47],
      ["🎓", "Thesis deadline", 163],
    ] as [string, string, number][]
  ).map(([emoji, name, days], i) => ({
    ...base,
    id: id("event", i),
    emoji,
    name,
    date: addDays(today, days),
    time: "09:00:00",
  }));

export const sampleRoutines = (today: DateStr): Routine[] =>
  (
    [
      ["🧘", "Meditate", null, null],
      ["💧", "Drink water", 8, "glasses"],
      ["🏋️", "Strength training", null, null],
      ["📖", "Read", 20, "pages"],
    ] as [string, string, number | null, string | null][]
  ).map(([emoji, name, total, unit], i) => ({
    ...base,
    id: id("routine", i),
    emoji,
    name,
    description: null,
    type: total ? "progress" : "todo",
    total_amount: total,
    unit,
    start_date: addDays(today, -60),
    end_date: null,
    frequency: "daily",
    weekdays: null,
    interval_days: null,
    sort_order: i,
  })) as Routine[];

export const SAMPLE_FOCUS = {
  state: {
    ...base,
    status: "idle",
    phase: "focus",
    round: 1,
    phase_started_at: null,
    phase_ends_at: null,
    paused_remaining_ms: null,
    phase_total_ms: null,
    session_id: null,
    version: 0,
    last_completed_phase: null,
    last_completed_at: null,
    notified_phase_end_at: null,
  } as FocusState,
  settings: {
    ...base,
    focus_min: 25,
    short_break_min: 5,
    long_break_min: 15,
    rounds_before_long: 4,
    auto_start_breaks: false,
    auto_start_focus: false,
    active_block_list_ids: [id("block", 0), id("block", 1)],
  } as FocusSettings,
};

export const SAMPLE_BLOCKING = {
  lists: [id("block", 0), id("block", 1)].map((id, sort_order) => ({
    ...base,
    id,
    name: "Social",
    emoji: "💬",
    enabled: true,
    sort_order,
  })) as unknown as BlockList[],
  sites: [] as BlockListSite[],
};

export const sampleStats = (today: DateStr): FocusTotals => ({
  today,
  today_minutes: 50,
  total_minutes: 4310,
  streak_days: 2,
  days: [25, 50, 25, 100, 8, 75, 50].map((minutes, i) => ({
    date: addDays(today, i - 6),
    minutes,
  })),
});

export const sampleSessions = (today: DateStr): FocusSession[] =>
  Array.from({ length: 4 }, (_, i) => ({
    ...base,
    id: id("session", i),
    phase: "focus",
    completed: true,
    started_at: `${today}T09:00:00Z`,
    ended_at: `${today}T09:25:00Z`,
    planned_seconds: 1500,
    actual_seconds: 1500,
  })) as unknown as FocusSession[];
