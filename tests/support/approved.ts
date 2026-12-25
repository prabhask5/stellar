// The design the owner approved (tests/approved), and the planner filled with what that design
// shows. The two can then be put side by side: see e2e/approved.spec.ts.
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import type pg from "pg";
import { fromRoot } from "./paths.ts";

export const APPROVED = "http://approved.test/";

/** Serves the approved design to this page, with the app's own copy of its typeface. */
export async function serveApproved(page: Page): Promise<void> {
  const types: Record<string, string> = {
    html: "text/html",
    js: "text/javascript",
    css: "text/css",
  };
  await page.route(`${APPROVED}**`, (route) => {
    const path = new URL(route.request().url()).pathname.slice(1) || "index.html";
    if (path.endsWith(".woff2"))
      return route.fulfill({
        contentType: "font/woff2",
        body: readFileSync(fromRoot("packages/ui-tokens/fonts/inter-latin.woff2")),
      });
    // Without a sky both take their light from the same place: where the starfield is brightest.
    // And before five in the morning the app says good night (`greetingFor`), which moves the letters.
    const body = readFileSync(fromRoot(`tests/approved/${path}`), "utf8")
      .replace("core = { x: 0.5, y: 0.3 }", "core = { x: 0.62, y: 0.3 }")
      .replace('h < 5 ? "Good evening"', 'h < 5 ? "Good night"');
    return route.fulfill({
      contentType: types[path.split(".").pop() ?? ""] ?? "text/plain",
      body,
    });
  });
}

/** How far each day of the month was kept, as the approved calendar shows it. */
const DAYS = [
  0.5, 0.75, 1, 1, 1, 0.38, 0.88, 1, 1, 0.62, 0.75, 1, 1, 1, 1, 0.4, 0.9, 1, 1, 0.7, 0.25, 1, 1,
  0.85, 1, 1, 0.5, 1, 1, 1, 0.75,
];
/** Minutes of focus on the last seven days, today last. */
const WEEK = [25, 50, 25, 100, 8, 75, 50];

/** Fills the owner's planner with the data of the approved design. Times are relative to now. */
export async function seedApproved(db: pg.Client, owner: string): Promise<void> {
  const q = async (text: string, params: unknown[] = []): Promise<string> =>
    (await db.query<{ id: string }>(text, params)).rows[0]?.id ?? "";
  const now = new Date();
  const day = (offset: number): string => {
    const d = new Date(now);
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  // ── tasks ──
  const task = (
    name: string,
    order: number,
    more: { due?: string; time?: string; note?: string; list?: string; done?: boolean } = {},
  ) =>
    q(
      `insert into sp_tasks (user_id, name, description, due_date, due_time, list_id, completed, completed_at, sort_order)
       values ($1, $2, $3, $4, $5, $6, $7, case when $7 then now() end, $8) returning id`,
      [
        owner,
        name,
        more.note ?? null,
        more.due ?? null,
        more.time ?? null,
        more.list ?? null,
        more.done ?? false,
        order,
      ],
    );
  await task("Reply to the landlord", 1, { due: day(-1) });
  await task("Call the dentist", 2, { due: day(0), time: "15:30" });
  await task("Plan the week", 3, { due: day(0), note: "Three outcomes, not thirty tasks." });
  await task("Review pull requests", 4, { due: day(0) });
  await task("Water the plants", 5, { due: day(0), done: true });
  const lists: [string, string, [string, boolean?][]][] = [
    ["🛒", "Groceries", [["Oat milk", true], ["Coffee beans"], ["Tomatoes"], ["Basil"]]],
    ["📚", "Reading list", [["The Overstory", true], ["Piranesi", true], ["Exhalation"]]],
    [
      "✈️",
      "Trip to Lisbon",
      [["Renew passport", true], ["Book the train"], ["Find a place in Alfama"]],
    ],
  ];
  for (const [i, [emoji, name, items]] of lists.entries()) {
    const list = await q(
      "insert into sp_task_lists (user_id, name, emoji, sort_order) values ($1, $2, $3, $4) returning id",
      [owner, name, emoji, i + 1],
    );
    for (const [n, [item, done]] of items.entries()) await task(item, n + 1, { list, done });
  }

  // ── goals and events ──
  const goals: [string, string, [string, number, number, string][]][] = [
    [
      "💪",
      "Get strong",
      [
        ["Run 300 km", 262, 300, "km"],
        ["10 pull-ups", 7, 10, "in a row"],
      ],
    ],
    [
      "🧠",
      "Learn",
      [
        ["Read 24 books", 17, 24, "books"],
        ["Finish the synth course", 4, 12, "lessons"],
      ],
    ],
    ["🚲", "Bike fund", [["Save for the bike", 9, 12, "months"]]],
  ];
  for (const [i, [emoji, name, items]] of goals.entries()) {
    const list = await q(
      "insert into sp_goal_lists (user_id, name, emoji, sort_order) values ($1, $2, $3, $4) returning id",
      [owner, name, emoji, i + 1],
    );
    for (const [n, [goal, at, of, unit]] of items.entries())
      await q(
        `insert into sp_goals (user_id, list_id, name, type, current_amount, total_amount, unit, sort_order)
         values ($1, $2, $3, 'progress', $4, $5, $6, $7)`,
        [owner, list, goal, at, of, unit, n + 1],
      );
  }
  for (const [emoji, name, offset, time] of [
    ["🏃", "Half marathon", 11, "09:00"],
    ["✈️", "Lisbon trip", 47, null],
    ["🎓", "Thesis deadline", 163, null],
  ] as const)
    await q(
      "insert into sp_events (user_id, name, emoji, date, time) values ($1, $2, $3, $4, $5)",
      [owner, name, emoji, day(offset), time],
    );
  await q("insert into sp_quotes (user_id, text, author) values ($1, $2, $3)", [
    owner,
    "Somewhere, something incredible is waiting to be known.",
    "Carl Sagan",
  ]);

  // ── routines: a day's share is spread over the four of them ──
  const start = day(-60);
  const routines: { id: string; of: number }[] = [];
  for (const [i, [emoji, name, of, unit]] of (
    [
      ["🧘", "Meditate", 1, null],
      ["💧", "Drink water", 8, "glasses"],
      ["🏋️", "Strength training", 1, null],
      ["📖", "Read", 20, "pages"],
    ] as const
  ).entries())
    routines.push({
      of,
      id: await q(
        `insert into sp_routines (user_id, name, emoji, type, total_amount, unit, start_date, frequency, sort_order)
         values ($1, $2, $3, $4, $5, $6, $7, 'daily', $8) returning id`,
        [owner, name, emoji, of > 1 ? "progress" : "todo", of > 1 ? of : null, unit, start, i + 1],
      ),
    });
  const log = (routine: number, date: string, amount: number) => {
    const r = routines[routine]!;
    return q(
      `insert into sp_routine_logs (user_id, routine_id, date, amount, completed)
       values ($1, $2, $3, $4, $5)`,
      [owner, r.id, date, amount, amount >= r.of],
    );
  };
  for (let d = 1; d < now.getDate(); d++) {
    const date = day(d - now.getDate());
    let left = DAYS[d - 1]! * 4;
    for (const r of [0, 2]) {
      const whole = left >= 1 ? 1 : 0;
      left -= whole;
      if (whole) await log(r, date, 1);
    }
    for (const r of [3, 1]) {
      const part = Math.min(1, left);
      left -= part;
      if (part > 0.001) await log(r, date, Math.round(part * routines[r]!.of * 100) / 100);
    }
  }
  await log(1, day(0), 5);
  await log(2, day(0), 1);
  await log(3, day(0), 5);

  // ── focus ──
  const session = (
    offset: number,
    hour: number,
    minute: number,
    minutes: number,
    done: boolean,
  ) => {
    const at = new Date(now);
    at.setDate(at.getDate() + offset);
    at.setHours(hour, minute, 0, 0);
    return q(
      `insert into sp_focus_sessions (user_id, phase, planned_seconds, actual_seconds, completed, started_at, ended_at)
       values ($1, 'focus', 1500, $2, $3, $4, $5)`,
      [owner, minutes * 60, done, at, new Date(+at + minutes * 60_000)],
    );
  };
  await session(0, 0, 5, 25, true);
  await session(0, 0, 40, 25, true);
  await session(-1, 11, 5, 63, true);
  await session(-1, 16, 40, 12, false);
  for (const [i, minutes] of WEEK.slice(0, 5).entries()) await session(i - 6, 9, 0, minutes, true);
  const active: string[] = [];
  for (const [i, [emoji, name, n]] of (
    [
      ["💬", "Social", 4],
      ["📰", "News", 6],
    ] as const
  ).entries()) {
    const list = await q(
      "insert into sp_block_lists (user_id, name, emoji, sort_order) values ($1, $2, $3, $4) returning id",
      [owner, name, emoji, i + 1],
    );
    active.push(list);
    for (let s = 0; s < n; s++)
      await q(
        "insert into sp_block_list_sites (user_id, block_list_id, pattern) values ($1, $2, $3)",
        [owner, list, `${name.toLowerCase()}${s}.example.com`],
      );
  }
  await q("update sp_focus_settings set active_block_list_ids = $2 where user_id = $1", [
    owner,
    active,
  ]);
  const life = new Date(now);
  life.setDate(life.getDate() - Math.round(0.36 * 85 * 365.25));
  await q(
    "update sp_settings set birthdate = $2, lifespan_years = 85, timezone = 'UTC' where user_id = $1",
    [owner, life.toISOString().slice(0, 10)],
  );
}
