import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { available, asUser, createUser, dropUser, open } from "./support/helpers.ts";

describe.skipIf(!available)("database behaviour", () => {
  let db: pg.Client;
  const users: string[] = [];
  const newUser = async (tz = "UTC") => {
    const u = await createUser(db, tz);
    users.push(u);
    return u;
  };
  beforeAll(async () => {
    db = await open();
  });
  afterAll(async () => {
    for (const u of users) await dropUser(db, u);
    await db.end();
  });

  describe("row level security", () => {
    it("hides every row from other users and from anon", async () => {
      const a = await newUser();
      const b = await newUser();
      await asUser(db, a, async (q) => {
        const [list] = await q<{ id: string }>(
          "insert into sp_task_lists (name) values ('Private') returning id",
        );
        await q("insert into sp_tasks (name, list_id) values ('In list', $1)", [list!.id]);
        await q("insert into sp_tasks (name, due_date) values ('Dated', '2026-01-01')");
        const [gl] = await q<{ id: string }>(
          "insert into sp_goal_lists (name) values ('Goals') returning id",
        );
        await q("insert into sp_goals (name, list_id) values ('Goal', $1)", [gl!.id]);
        const [r] = await q<{ id: string }>(
          "insert into sp_routines (name, start_date) values ('Routine', '2026-01-01') returning id",
        );
        await q(
          "insert into sp_routine_logs (routine_id, date, completed) values ($1, '2026-01-02', true)",
          [r!.id],
        );
        await q("insert into sp_blocked_sites (list, pattern) values ('nuclear', 'example.com')");
        await q("insert into sp_quotes (text, author) values ('Mine', 'Me')");
        await q("insert into sp_events (name, date) values ('Launch', '2027-03-01')");
        await q("select sp_timer_action('start', 0)");
      });
      const tables = [
        "sp_task_lists",
        "sp_tasks",
        "sp_goal_lists",
        "sp_goals",
        "sp_routines",
        "sp_routine_logs",
        "sp_blocked_sites",
        "sp_events",
        "sp_focus_state",
        "sp_focus_settings",
        "sp_focus_sessions",
        "sp_settings",
        "sp_devices",
        "sp_auth_events",
        "sp_push_subscriptions",
        "sp_tombstones",
      ];
      await asUser(db, a, async (q) => {
        for (const t of ["sp_tasks", "sp_goals", "sp_routines", "sp_focus_state", "sp_settings"]) {
          const [row] = await q<{ n: number }>(`select count(*)::int as n from ${t}`);
          expect(row!.n, `${t} visible to owner`).toBeGreaterThan(0);
        }
      });
      await asUser(db, b, async (q) => {
        for (const t of tables) {
          const [row] = await q<{ n: number }>(
            `select count(*)::int as n from ${t} where user_id <> $1`,
            [b],
          );
          expect(row!.n, `${t} leaked`).toBe(0);
        }
        const [quotes] = await q<{ n: number }>(
          "select count(*)::int as n from sp_quotes where not is_builtin",
        );
        expect(quotes!.n).toBe(0);
        const upd = await q("update sp_tasks set name = 'hacked' where user_id = $1 returning id", [
          a,
        ]);
        expect(upd).toEqual([]);
      });
      await expect(asUser(db, null, (q) => q("select * from sp_tasks"))).rejects.toThrow(
        /permission denied/,
      );
      await expect(asUser(db, null, (q) => q("select sp_today()"))).rejects.toThrow(
        /permission denied/,
      );
    });

    it("stops users from writing rows for someone else or touching timer state directly", async () => {
      const a = await newUser();
      const b = await newUser();
      await expect(
        asUser(db, a, (q) => q("insert into sp_tasks (name, user_id) values ('x', $1)", [b])),
      ).rejects.toThrow(/row-level security/);
      await expect(
        asUser(db, a, (q) => q("update sp_focus_state set status = 'running'")),
      ).rejects.toThrow(/permission denied/);
      await expect(
        asUser(db, a, (q) => q("select sp__timer_apply($1, 'start', 0, now())", [b])),
      ).rejects.toThrow(/permission denied/);
      await expect(asUser(db, a, (q) => q("select sp_scheduler_tick()"))).rejects.toThrow(
        /permission denied/,
      );
      await expect(
        asUser(db, a, (q) => q("update sp_quotes set text = 'x' where is_builtin returning id")),
      ).resolves.toEqual([]);
    });
  });

  describe("tasks", () => {
    it("enforces the date rules and clears dates when moved into a list", async () => {
      const u = await newUser();
      await asUser(db, u, async (q) => {
        const [list] = await q<{ id: string }>(
          "insert into sp_task_lists (name, emoji) values ('  Groceries ', '🛒') returning id, name",
        );
        expect((list as unknown as { name: string }).name).toBe("Groceries");
        const [t] = await q<{ id: string; due_time: string }>(
          "insert into sp_tasks (name, due_date, due_time) values ('Call', '2026-05-01', '15:00') returning id, due_time",
        );
        expect(t!.due_time).toBe("15:00:00");
        const [moved] = await q<{ due_date: string | null; due_time: string | null }>(
          "update sp_tasks set list_id = $2 where id = $1 returning due_date, due_time",
          [t!.id, list!.id],
        );
        expect(moved).toEqual({ due_date: null, due_time: null });
        const [cleared] = await q<{ due_time: string | null }>(
          "insert into sp_tasks (name, due_time) values ('Time only', '09:00') returning due_time",
        );
        expect(cleared!.due_time).toBeNull();
      });
      await expect(
        asUser(db, u, (q) => q("insert into sp_tasks (name) values ('   ')")),
      ).rejects.toThrow(/sp_tasks_name_chk/);
    });

    it("maintains completed_at and default ordering", async () => {
      const u = await newUser();
      await asUser(db, u, async (q) => {
        const [a] = await q<{ id: string; sort_order: number }>(
          "insert into sp_tasks (name) values ('A') returning id, sort_order",
        );
        const [b] = await q<{ sort_order: number }>(
          "insert into sp_tasks (name) values ('B') returning sort_order",
        );
        expect(b!.sort_order).toBeGreaterThan(a!.sort_order);
        const [done] = await q<{ completed_at: string | null }>(
          "update sp_tasks set completed = true where id = $1 returning completed_at",
          [a!.id],
        );
        expect(done!.completed_at).not.toBeNull();
        const [undone] = await q<{ completed_at: string | null }>(
          "update sp_tasks set completed = false where id = $1 returning completed_at",
          [a!.id],
        );
        expect(undone!.completed_at).toBeNull();
      });
    });

    it("serves the Today, All, Calendar and List views in the owner's time zone", async () => {
      const u = await newUser("Pacific/Auckland");
      await asUser(db, u, async (q) => {
        const [{ today }] = (await q<{ today: string }>(
          "select to_char(sp_today(), 'YYYY-MM-DD') as today",
        )) as [{ today: string }];
        const utcToday = new Date().toISOString().slice(0, 10);
        expect(today >= utcToday).toBe(true);
        const [list] = await q<{ id: string }>(
          "insert into sp_task_lists (name) values ('List') returning id",
        );
        await q(
          `insert into sp_tasks (name, due_date, due_time, list_id) values
            ('overdue-late', sp_today() - 1, '18:00', null),
            ('overdue-early', sp_today() - 3, null, null),
            ('today-untimed', sp_today(), null, null),
            ('today-morning', sp_today(), '08:00', null),
            ('tomorrow', sp_today() + 1, null, null),
            ('undated', null, null, null),
            ('in-list', null, null, $1)`,
          [list!.id],
        );
        await q(
          "insert into sp_tasks (name, due_date, completed) values ('done-today', sp_today(), true)",
        );
        await q("update sp_tasks set deleted_at = now() where name = 'tomorrow' and false");

        const names = async (sql: string, params?: unknown[]) =>
          (await q<{ name: string }>(sql, params)).map((r) => r.name);
        expect(await names("select name from sp_tasks_view('today')")).toEqual([
          "overdue-early",
          "overdue-late",
          "today-morning",
          "today-untimed",
        ]);
        expect(
          await names("select name from sp_tasks_view('today', null, null, null, true)"),
        ).toContain("done-today");
        expect(await names("select name from sp_tasks_view('all')")).toEqual([
          "overdue-early",
          "overdue-late",
          "today-morning",
          "today-untimed",
          "tomorrow",
          "undated",
        ]);
        expect(
          await names(
            "select name from sp_tasks_view('calendar', null, sp_today(), sp_today() + 1)",
          ),
        ).toEqual(["today-morning", "today-untimed", "tomorrow"]);
        expect(await names("select name from sp_tasks_view('list', $1)", [list!.id])).toEqual([
          "in-list",
        ]);
      });
      await expect(asUser(db, u, (q) => q("select * from sp_tasks_view('nope')"))).rejects.toThrow(
        /Unknown view/,
      );
    });

    it("postpones overdue tasks to today, keeps times, and can undo", async () => {
      const u = await newUser();
      await asUser(db, u, async (q) => {
        const [list] = await q<{ id: string }>(
          "insert into sp_task_lists (name) values ('List') returning id",
        );
        await q(
          `insert into sp_tasks (name, due_date, due_time, completed, list_id) values
            ('a', sp_today() - 4, '10:30', false, null),
            ('b', sp_today() - 1, null, false, null),
            ('done', sp_today() - 2, null, true, null),
            ('today', sp_today(), null, false, null),
            ('listed', null, null, false, $1)`,
          [list!.id],
        );
        const [{ res }] = (await q<{
          res: { count: number; moved: { id: string; due_date: string }[] };
        }>("select sp_postpone_overdue_to_today() as res")) as [
          { res: { count: number; moved: { id: string; due_date: string }[] } },
        ];
        expect(res.count).toBe(2);
        const after = await q<{ name: string; is_today: boolean; due_time: string | null }>(
          "select name, due_date = sp_today() as is_today, due_time from sp_tasks where name in ('a', 'b', 'done') order by name",
        );
        expect(after).toEqual([
          { name: "a", is_today: true, due_time: "10:30:00" },
          { name: "b", is_today: true, due_time: null },
          { name: "done", is_today: false, due_time: null },
        ]);
        const [{ n }] = (await q<{ n: number }>("select sp_restore_due_dates($1::jsonb) as n", [
          JSON.stringify(res.moved),
        ])) as [{ n: number }];
        expect(n).toBe(2);
        const restored = await q<{ d: number }>(
          "select (sp_today() - due_date)::int as d from sp_tasks where name in ('a', 'b') order by name",
        );
        expect(restored.map((r) => r.d)).toEqual([4, 1]);
        const [{ res: none }] = (await q<{ res: { count: number } }>(
          "select sp_postpone_overdue_to_today() as res",
        )) as [{ res: { count: number } }];
        expect(none.count).toBe(2);
      });
    });

    it("soft-deleting a list hides its tasks and undo restores exactly those", async () => {
      const u = await newUser();
      await asUser(db, u, async (q) => {
        const [list] = await q<{ id: string }>(
          "insert into sp_task_lists (name) values ('List') returning id",
        );
        await q("insert into sp_tasks (name, list_id) values ('keep', $1), ('gone-before', $1)", [
          list!.id,
        ]);
        await q(
          "update sp_tasks set deleted_at = now() - interval '1 day' where name = 'gone-before'",
        );
        await q("update sp_task_lists set deleted_at = now() where id = $1", [list!.id]);
        const [{ n }] = (await q<{ n: number }>(
          "select count(*)::int as n from sp_tasks where list_id = $1 and deleted_at is null",
          [list!.id],
        )) as [{ n: number }];
        expect(n).toBe(0);
        await q("update sp_task_lists set deleted_at = null where id = $1", [list!.id]);
        const live = await q<{ name: string }>(
          "select name from sp_tasks where list_id = $1 and deleted_at is null",
          [list!.id],
        );
        expect(live.map((r) => r.name)).toEqual(["keep"]);
      });
    });
  });

  describe("goals", () => {
    it("derives completion for progress goals and supports increments", async () => {
      const u = await newUser();
      await asUser(db, u, async (q) => {
        const [list] = await q<{ id: string }>(
          "insert into sp_goal_lists (name, emoji) values ('Health', '💪') returning id",
        );
        const [g] = await q<{ id: string; completed: boolean }>(
          "insert into sp_goals (list_id, name, type, total_amount, unit, completed) values ($1, 'Read', 'progress', 20, 'books', true) returning id, completed",
          [list!.id],
        );
        expect(g!.completed).toBe(false);
        const inc = async (d: number) =>
          (
            await q<{
              g: { current_amount: number; completed: boolean; completed_at: string | null };
            }>("select to_jsonb(sp_goal_increment($1, $2)) as g", [g!.id, d])
          )[0]!.g;
        expect(await inc(5)).toMatchObject({
          current_amount: 5,
          completed: false,
          completed_at: null,
        });
        const full = await inc(15);
        expect(full.completed).toBe(true);
        expect(full.completed_at).not.toBeNull();
        expect(await inc(-30)).toMatchObject({
          current_amount: 0,
          completed: false,
          completed_at: null,
        });
        await q(
          "insert into sp_goals (list_id, name, completed) values ($1, 'Todo done', true), ($1, 'Todo open', false)",
          [list!.id],
        );
        // An increment that carries an operation id is applied once, however
        // often it is replayed, and a goal that is gone answers null instead of raising.
        const op = "7d0e1c9a-58a3-4c0e-9a55-0d6b6a3f2c11";
        const once = async () =>
          (
            await q<{ a: number | null }>(
              "select (sp_goal_increment($1, 3, $2::uuid)).current_amount::int as a",
              [g!.id, op],
            )
          )[0]!.a;
        expect(await once()).toBe(3);
        expect(await once()).toBe(3);
        expect(await once()).toBe(3);
        await inc(-3);
        expect(
          (
            await q<{ gone: boolean }>(
              "select sp_goal_increment('00000000-0000-4000-8000-000000000000', 1, gen_random_uuid()) is null as gone",
            )
          )[0]!.gone,
        ).toBe(true);
        expect(
          (
            await q<{ gone: boolean }>(
              "select sp_routine_log_set('00000000-0000-4000-8000-000000000000', current_date, true) is null as gone",
            )
          )[0]!.gone,
        ).toBe(true);
        await inc(10);
        const [p] = await q<{ total: number; complete: number; fraction: string }>(
          "select total, complete, fraction from sp_goal_list_progress()",
        );
        expect(p!.total).toBe(3);
        expect(p!.complete).toBe(1);
        expect(Number(p!.fraction)).toBeCloseTo((0.5 + 1 + 0) / 3);
      });
      await expect(
        asUser(db, u, (q) =>
          q(
            "insert into sp_goals (list_id, name, type) select id, 'No total', 'progress' from sp_goal_lists",
          ),
        ),
      ).rejects.toThrow(/sp_goals_total_chk/);
    });
  });

  describe("routines", () => {
    it("validates rules and rejects logs on unscheduled days", async () => {
      const u = await newUser();
      await expect(
        asUser(db, u, (q) =>
          q(
            "insert into sp_routines (name, start_date, frequency) values ('x', '2026-03-02', 'weekdays')",
          ),
        ),
      ).rejects.toThrow(/sp_routines_weekdays_chk/);
      await expect(
        asUser(db, u, (q) =>
          q(
            "insert into sp_routines (name, start_date, frequency, interval_days) values ('x', '2026-03-02', 'interval', 1)",
          ),
        ),
      ).rejects.toThrow(/sp_routines_interval_chk/);
      await expect(
        asUser(db, u, (q) =>
          q(
            "insert into sp_routines (name, start_date, end_date) values ('x', '2026-03-02', '2026-03-01')",
          ),
        ),
      ).rejects.toThrow(/sp_routines_dates_chk/);
      await asUser(db, u, async (q) => {
        const [r] = await q<{ id: string; weekdays: number[] }>(
          "insert into sp_routines (name, start_date, frequency, weekdays) values ('MWF', '2026-03-02', 'weekdays', '{5,1,3,1}') returning id, weekdays",
        );
        expect(r!.weekdays).toEqual([1, 3, 5]);
        await q("select sp_routine_log_set($1, '2026-03-04', true)", [r!.id]);
      });
      await expect(
        asUser(db, u, (q) =>
          q("select sp_routine_log_set(id, '2026-03-03', true) from sp_routines"),
        ),
      ).rejects.toThrow(/not scheduled/);
    });

    it("computes day instances, percentages and progress completion", async () => {
      const u = await newUser();
      await asUser(db, u, async (q) => {
        await q(
          `insert into sp_routines (name, type, total_amount, unit, start_date, frequency, weekdays, interval_days, sort_order) values
            ('Meditate', 'todo', null, null, '2026-03-01', 'daily', null, null, 1),
            ('Water', 'progress', 8, 'glasses', '2026-03-01', 'daily', null, null, 2),
            ('Stretch', 'todo', null, null, '2026-03-01', 'interval', null, 2, 3)`,
        );
        await q(
          "select sp_routine_log_set(id, '2026-03-01', true) from sp_routines where name = 'Meditate'",
        );
        const [w] = await q<{ l: { completed: boolean; amount: number } }>(
          "select to_jsonb(sp_routine_log_set(id, '2026-03-01', null, 4)) as l from sp_routines where name = 'Water'",
        );
        expect(w!.l).toMatchObject({ completed: false, amount: 4 });
        const [{ days }] = (await q<{
          days: {
            date: string;
            percent: number;
            instances: { name: string; progress: number }[];
          }[];
        }>("select sp_routine_days('2026-03-01', '2026-03-02') as days")) as [
          {
            days: {
              date: string;
              percent: number;
              instances: { name: string; progress: number }[];
            }[];
          },
        ];
        expect(days).toHaveLength(2);
        expect(days[0]!.date).toBe("2026-03-01");
        expect(days[0]!.instances.map((i) => i.name)).toEqual(["Meditate", "Water", "Stretch"]);
        expect(days[0]!.percent).toBe(50);
        expect(days[1]!.instances.map((i) => i.name)).toEqual(["Meditate", "Water"]);
        expect(days[1]!.percent).toBe(0);
        const [full] = await q<{ l: { completed: boolean } }>(
          "select to_jsonb(sp_routine_log_set(id, '2026-03-01', null, 9)) as l from sp_routines where name = 'Water'",
        );
        expect(full!.l.completed).toBe(true);
      });
      await expect(
        asUser(db, u, (q) => q("select sp_routine_days('2026-01-01', '2028-01-01')")),
      ).rejects.toThrow(/too large/);
    });

    it("rewrites history on edit: drops unscheduled days, resets on type change", async () => {
      const u = await newUser();
      await asUser(db, u, async (q) => {
        const [r] = await q<{ id: string }>(
          "insert into sp_routines (name, start_date) values ('Daily', '2026-03-02') returning id",
        );
        for (const d of ["2026-03-02", "2026-03-03", "2026-03-04", "2026-03-05", "2026-03-06"]) {
          await q("select sp_routine_log_set($1, $2::date, true)", [r!.id, d]);
        }
        await q("update sp_routines set name = 'Renamed' where id = $1", [r!.id]);
        expect(
          (await q("select 1 from sp_routine_logs where routine_id = $1 and completed", [r!.id]))
            .length,
        ).toBe(5);

        await q(
          "update sp_routines set frequency = 'weekdays', weekdays = '{1,3,5}' where id = $1",
          [r!.id],
        );
        const kept = await q<{ d: string }>(
          "select to_char(date, 'YYYY-MM-DD') as d from sp_routine_logs where routine_id = $1 order by date",
          [r!.id],
        );
        expect(kept.map((k) => k.d)).toEqual(["2026-03-02", "2026-03-04", "2026-03-06"]);

        await q("update sp_routines set start_date = '2026-03-04' where id = $1", [r!.id]);
        expect(
          (await q("select 1 from sp_routine_logs where routine_id = $1", [r!.id])).length,
        ).toBe(2);

        await q("update sp_routines set type = 'progress', total_amount = 10 where id = $1", [
          r!.id,
        ]);
        const reset = await q<{ completed: boolean; amount: string }>(
          "select completed, amount from sp_routine_logs where routine_id = $1",
          [r!.id],
        );
        expect(reset).toEqual([
          { completed: false, amount: "0" },
          { completed: false, amount: "0" },
        ]);
      });
    });

    it("hard-deletes a routine with all of its history and leaves tombstones", async () => {
      const u = await newUser();
      const id = await asUser(db, u, async (q) => {
        const [r] = await q<{ id: string }>(
          "insert into sp_routines (name, start_date) values ('Gone', '2026-03-02') returning id",
        );
        await q("select sp_routine_log_set($1, '2026-03-02', true)", [r!.id]);
        await q("delete from sp_routines where id = $1", [r!.id]);
        expect(
          (await q("select 1 from sp_routine_logs where routine_id = $1", [r!.id])).length,
        ).toBe(0);
        const stones = await q<{ table_name: string }>(
          "select table_name from sp_tombstones order by table_name",
        );
        expect(stones.map((s) => s.table_name)).toEqual(["sp_routine_logs", "sp_routines"]);
        return r!.id;
      });
      expect(id).toBeTruthy();
    });
  });

  describe("universe", () => {
    // The galaxy is generated in the browser and its events come from the app: the
    // database holds nothing for it and writes nothing about it.
    it("has no ledger, snapshot, scoring triggers or era functions left", async () => {
      const r = await db.query(
        `select to_regclass('public.sp_universe_events') as ledger,
                (select count(*)::int from pg_trigger where not tgisinternal and tgname ~ '^sp_.*_score$') as triggers,
                (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public'
                    and (p.proname ~ '^sp_.*_score$'
                         or p.proname in ('sp__award', 'sp__goal_list_sync', 'sp__routine_day_sync',
                                          'sp__day_fraction', 'sp_eras', 'sp_era_index', 'sp__era_json',
                                          'sp_universe_snapshot'))) as functions`,
      );
      expect(r.rows[0]).toEqual({ ledger: null, triggers: 0, functions: 0 });
    });
  });

  describe("focus and blocking", () => {
    it("returns server time, enforces versions, and exposes blocking state", async () => {
      const u = await newUser();
      await asUser(db, u, async (q) => {
        await q(
          "insert into sp_blocked_sites (list, pattern) values ('focus', 'https://www.YouTube.com/feed'), ('focus', 'reddit.com'), ('nuclear', 'x.com')",
        );
        const [get] = await q<{
          r: {
            state: { status: string; version: number };
            settings: { focus_min: number };
            server_time: string;
          };
        }>("select sp_focus_get() as r");
        expect(get!.r.state).toMatchObject({ status: "idle", version: 0 });
        expect(get!.r.settings.focus_min).toBe(25);
        expect(Math.abs(Date.parse(get!.r.server_time) - Date.now())).toBeLessThan(60_000);
        const [idle] = await q<{ b: { active: boolean; patterns: string[]; always: string[] } }>(
          "select sp_blocking_state() as b",
        );
        expect(idle!.b).toMatchObject({ active: false, always: ["x.com"] });
        const [start] = await q<{
          r: { ok: boolean; server_time: string; state: { status: string } };
        }>("select sp_timer_action('start', 0) as r");
        expect(start!.r.ok).toBe(true);
        expect(start!.r.server_time).toBeTruthy();
        const [stale] = await q<{ r: { ok: boolean; error: string } }>(
          "select sp_timer_action('pause', 0) as r",
        );
        expect(stale!.r).toMatchObject({ ok: false, error: "version_conflict" });
        await q("select sp_timer_action('pause', 1)");
        const blocking = async () =>
          (await q<{ b: Record<string, unknown> }>("select sp_blocking_state() as b"))[0]!.b;
        expect(await blocking()).toMatchObject({
          active: true,
          patterns: ["reddit.com", "youtube.com"],
          always: ["x.com"],
          counts: { focus: 2, nuclear: 1 },
          // For a Stellar Focus from before 1.4.
          lists: [{ name: "Focus block list", emoji: null }],
        });
        // Switched off, a list keeps its sites and blocks none of them. The other one goes on.
        await q("update sp_focus_settings set nuclear_list_on = false");
        expect(await blocking()).toMatchObject({
          patterns: ["reddit.com", "youtube.com"],
          always: [],
          counts: { focus: 2, nuclear: 1 },
        });
        await q("update sp_focus_settings set nuclear_list_on = true, focus_list_on = false");
        expect(await blocking()).toMatchObject({ patterns: [], always: ["x.com"], lists: [] });
      });
      await expect(asUser(db, u, (q) => q("select sp_timer_action('explode', 0)"))).rejects.toThrow(
        /Unknown action/,
      );
      await expect(
        asUser(db, u, (q) =>
          q("insert into sp_blocked_sites (list, pattern) values ('focus', 'not a site')"),
        ),
      ).rejects.toThrow(/Invalid website/);
      await expect(
        asUser(db, u, (q) =>
          q("insert into sp_blocked_sites (list, pattern) values ('social', 'example.com')"),
        ),
      ).rejects.toThrow(/sp_blocked_sites_list_chk/);
      // The same site twice in one list is one; in both lists it is in both.
      await expect(
        asUser(db, u, (q) =>
          q(
            "insert into sp_blocked_sites (list, pattern) values ('focus', 'a.com'), ('nuclear', 'a.com'), ('focus', 'https://a.com/b')",
          ),
        ),
      ).rejects.toThrow(/sp_blocked_sites_uniq/);
    });

    it("scheduler tick advances due timers and reports each phase end once", async () => {
      const u = await newUser();
      await db.query("select sp__timer_apply($1, 'start', 0, now() - interval '26 minutes')", [u]);
      const first = await db.query("select sp_scheduler_tick() as t");
      const mine = (
        first.rows[0].t as {
          user_id: string;
          completed_phase: string;
          next_phase: string;
          status: string;
          stale: boolean;
        }[]
      ).filter((n) => n.user_id === u);
      expect(mine).toMatchObject([
        { completed_phase: "focus", next_phase: "short_break", status: "awaiting", stale: false },
      ]);
      const second = await db.query("select sp_scheduler_tick() as t");
      expect((second.rows[0].t as { user_id: string }[]).filter((n) => n.user_id === u)).toEqual(
        [],
      );
      const s = await db.query(
        "select count(*)::int as n from sp_focus_sessions where user_id = $1 and completed",
        [u],
      );
      expect(s.rows[0].n).toBe(1);
      const stats = await asUser(
        db,
        u,
        async (q) =>
          (
            await q<{ s: { today_minutes: number; streak_days: number; days: unknown[] } }>(
              "select sp_focus_stats(7) as s",
            )
          )[0]!.s,
      );
      expect(stats).toMatchObject({ today_minutes: 25, streak_days: 1 });
      expect(stats.days).toHaveLength(7);
    });
  });

  describe("maintenance", () => {
    it("bootstraps singleton rows once", async () => {
      const id = await newUser();
      await db.query("delete from sp_settings where user_id = $1", [id]);
      const boot = await asUser(
        db,
        id,
        async (q) =>
          (
            await q<{
              b: {
                settings: { timezone: string; week_start: number };
                focus_state: { status: string };
                schema_version: number;
              };
            }>("select sp_bootstrap('Europe/Berlin', 0::smallint) as b")
          )[0]!.b,
      );
      expect(boot.settings).toMatchObject({ timezone: "Europe/Berlin", week_start: 0 });
      expect(boot.focus_state.status).toBe("idle");
      expect(boot.schema_version).toBeGreaterThanOrEqual(8);
      const again = await asUser(
        db,
        id,
        async (q) =>
          (
            await q<{ b: { settings: { timezone: string } } }>(
              "select sp_bootstrap('Asia/Tokyo') as b",
            )
          )[0]!.b,
      );
      expect(again.settings.timezone).toBe("Europe/Berlin");
      await expect(
        asUser(db, id, (q) => q("update sp_settings set timezone = 'Mars/Olympus'")),
      ).rejects.toThrow(/Unknown time zone/);
    });

    it("purges soft-deleted rows after 30 days", async () => {
      const u = await newUser();
      await asUser(db, u, async (q) => {
        await q(
          "insert into sp_tasks (name, deleted_at) values ('old', now() - interval '31 days'), ('recent', now() - interval '2 days'), ('live', null)",
        );
      });
      await db.query("select sp_purge_deleted()");
      const left = await db.query("select name from sp_tasks where user_id = $1 order by name", [
        u,
      ]);
      expect(left.rows.map((r) => r.name)).toEqual(["live", "recent"]);
    });

    it("rebalances sort order", async () => {
      const u = await newUser();
      await asUser(db, u, async (q) => {
        await q(
          "insert into sp_task_lists (name, sort_order) values ('a', 1), ('b', 1.0000001), ('c', 1.0000002)",
        );
        await q("select sp_rebalance('sp_task_lists')");
        const rows = await q<{ name: string; sort_order: number }>(
          "select name, sort_order from sp_task_lists order by sort_order",
        );
        expect(rows).toEqual([
          { name: "a", sort_order: 1024 },
          { name: "b", sort_order: 2048 },
          { name: "c", sort_order: 3072 },
        ]);
      });
      await expect(asUser(db, u, (q) => q("select sp_rebalance('auth.users')"))).rejects.toThrow(
        /cannot be rebalanced/,
      );
    });

    it("exports everything and imports it into another account", async () => {
      const a = await newUser("Europe/Paris");
      await asUser(db, a, async (q) => {
        const [list] = await q<{ id: string }>(
          "insert into sp_task_lists (name) values ('List') returning id",
        );
        await q("insert into sp_tasks (name, list_id) values ('listed', $1)", [list!.id]);
        await q(
          "insert into sp_tasks (name, due_date, completed) values ('done', '2026-02-02', true)",
        );
        const [gl] = await q<{ id: string }>(
          "insert into sp_goal_lists (name) values ('G') returning id",
        );
        await q("insert into sp_goals (list_id, name, completed) values ($1, 'goal', true)", [
          gl!.id,
        ]);
        const [r] = await q<{ id: string }>(
          "insert into sp_routines (name, start_date) values ('R', '2026-03-01') returning id",
        );
        await q("select sp_routine_log_set($1, '2026-03-01', true)", [r!.id]);
        await q(
          "insert into sp_blocked_sites (list, pattern) values ('focus', 'example.com'), ('nuclear', 'example.com')",
        );
        await q("insert into sp_quotes (text, author) values ('Stay curious.', 'Me')");
        await q(
          "insert into sp_events (name, emoji, date, time) values ('  Marathon ', '🏃', '2027-04-18', '09:30')",
        );
      });
      const dump = await asUser(
        db,
        a,
        async (q) => (await q<{ d: Record<string, unknown> }>("select sp_export() as d"))[0]!.d,
      );
      expect(dump.format).toBe("stellar-planner-export");
      expect(dump).not.toHaveProperty("universe_events");
      // Exports made before migration 0011 still carry the ledger; it is ignored.
      dump.universe_events = [
        { id: randomUUID(), kind: "task_completed", ref_id: null, ref_date: null, points: 10 },
      ];
      expect(JSON.stringify(dump)).not.toContain(a);

      const b = await newUser();
      // Ids are global, so remove the source rows before importing the copy elsewhere.
      await dropUser(db, a);
      const res = await asUser(
        db,
        b,
        async (q) =>
          (
            await q<{ r: { ok: boolean; imported: Record<string, number> } }>(
              "select sp_import($1::jsonb) as r",
              [JSON.stringify(dump)],
            )
          )[0]!.r,
      );
      expect(res.ok).toBe(true);
      expect(res.imported).toMatchObject({
        tasks: 2,
        task_lists: 1,
        goals: 1,
        routines: 1,
        routine_logs: 1,
        blocked_sites: 2,
        quotes: 1,
        events: 1,
      });
      expect(res.imported).not.toHaveProperty("universe_events");
      // The event came across whole: trimmed name, emoji, date and time.
      const ev = await db.query(
        "select name, emoji, date::text as date, time::text as time from sp_events where user_id = $1",
        [b],
      );
      expect(ev.rows).toEqual([
        { name: "Marathon", emoji: "🏃", date: "2027-04-18", time: "09:30:00" },
      ]);
      const tz = await db.query("select timezone from sp_settings where user_id = $1", [b]);
      expect(tz.rows[0].timezone).toBe("Europe/Paris");
      await asUser(db, b, (q) => q("select sp_import($1::jsonb)", [JSON.stringify(dump)]));
      const n = await db.query("select count(*)::int as n from sp_tasks where user_id = $1", [b]);
      expect(n.rows[0].n).toBe(2);
      await expect(
        asUser(db, b, (q) => q('select sp_import(\'{"format":"other"}\'::jsonb)')),
      ).rejects.toThrow(/not a Stellar export/);
    });

    it("takes the many block lists of an older file together", async () => {
      const u = await newUser();
      const [social, news, gone] = [randomUUID(), randomUUID(), randomUUID()];
      const site = (block_list_id: string, pattern: string) => ({
        id: randomUUID(),
        block_list_id,
        pattern,
      });
      const file = {
        format: "stellar-planner-export",
        format_version: 1,
        block_lists: [
          { id: social, name: "Social", deleted_at: null },
          { id: news, name: "News" },
          { id: gone, name: "Gone", deleted_at: "2026-01-01T00:00:00Z" },
        ],
        block_list_sites: [
          site(social, "x.com"),
          site(social, "reddit.com"),
          site(news, "reddit.com"),
          site(gone, "gone.com"),
        ],
        focus_settings: {
          focus_min: 40,
          short_break_min: 5,
          long_break_min: 15,
          rounds_before_long: 4,
          auto_start_breaks: false,
          auto_start_focus: false,
          active_block_list_ids: [] as string[],
        },
      };
      const take = () =>
        asUser(db, u, async (q) => {
          const [got] = await q<{ r: { imported: Record<string, number> } }>(
            "select sp_import($1::jsonb) as r",
            [JSON.stringify(file)],
          );
          const rows = await q<{ s: string }>(
            "select list || ' ' || pattern as s from sp_blocked_sites order by 1",
          );
          const [set] = await q<{ on: boolean }>(
            'select focus_list_on as "on" from sp_focus_settings',
          );
          return [got!.r.imported.blocked_sites, rows.map((r) => r.s), set!.on];
        });
      expect(await take()).toEqual([2, ["focus reddit.com", "focus x.com"], false]);
      file.focus_settings.active_block_list_ids = [social];
      // It knows nothing of the nuclear list, whose switch stays as it is.
      await asUser(db, u, (q) => q("update sp_focus_settings set nuclear_list_on = false"));
      expect(await take()).toEqual([0, ["focus reddit.com", "focus x.com"], true]);
      const [kept] = await asUser(db, u, (q) =>
        q<{ n: boolean }>("select nuclear_list_on as n from sp_focus_settings"),
      );
      expect(kept!.n).toBe(false);
    });
  });

  describe("nothing goes unseen", () => {
    it("takes nothing into a list that was deleted, and leaves what is in it alone", async () => {
      const u = await newUser();
      await asUser(db, u, async (q) => {
        for (const [lists, rows] of [
          ["sp_task_lists", "sp_tasks"],
          ["sp_goal_lists", "sp_goals"],
        ]) {
          const [list] = await q<{ id: string }>(
            `insert into ${lists} (name) values ('Gone') returning id`,
          );
          await q(`insert into ${rows} (name, list_id) values ('In it', $1)`, [list!.id]);
          await q(`update ${lists} set deleted_at = now() where id = $1`, [list!.id]);
          await q("savepoint before");
          await expect(
            q(`insert into ${rows} (name, list_id) values ('Late', $1)`, [list!.id]),
          ).rejects.toThrow(/list not found/);
          await q("rollback to savepoint before");
          // Undo brings the list and all that was in it back.
          await q(`update ${lists} set deleted_at = null where id = $1`, [list!.id]);
          expect(
            await q(`select name from ${rows} where list_id = $1 and deleted_at is null`, [
              list!.id,
            ]),
          ).toEqual([{ name: "In it" }]);
        }
      });
    });

    it("lets a timer that was pressed with no signal run from when it was pressed", async () => {
      const u = await newUser();
      await asUser(db, u, async (q) => {
        const act = async (action: string, version: number, ago: number) =>
          (
            await q<{ r: { ok: boolean; state: Record<string, unknown> } }>(
              "select sp_timer_action($1, $2, clock_timestamp() - make_interval(secs => $3)) as r",
              [action, version, ago],
            )
          )[0]!.r;
        await q("select sp_focus_get()");
        const [{ version }] = (await q<{ version: string }>(
          "select version from sp_focus_state",
        )) as [{ version: string }];
        await q("update sp_focus_settings set focus_min = 1, auto_start_breaks = false");
        const begun = await act("start", Number(version), 300);
        expect(begun).toMatchObject({ ok: true, state: { status: "running" } });
        const over = await act("advance", Number(begun.state.version), 238);
        expect(over).toMatchObject({ ok: true, state: { status: "awaiting" } });
        const [session] = await q<{ actual_seconds: number; ago: number }>(
          "select actual_seconds, extract(epoch from now() - ended_at)::int as ago from sp_focus_sessions",
        );
        expect(session!.actual_seconds).toBe(60);
        expect(session!.ago).toBeGreaterThan(230);
        // A press from before that can't undo it, and one from the future is now.
        const next = await act("start", Number(over.state.version), 10_000);
        expect(Date.parse(String(next.state.phase_started_at))).toBeGreaterThanOrEqual(
          Date.parse(String(over.state.last_completed_at)),
        );
      });
    });

    it("takes presses that waited in one go, and gives back a phase that was paused before it ran out", async () => {
      const u = await newUser();
      const seconds = (ago: number) => new Date(Date.now() - ago * 1000).toISOString();
      const press = (action: string, version: number, ago: number) => ({
        action,
        version,
        at: seconds(ago),
      });
      type Row = { status: string; phase: string; paused_remaining_ms: number; version: string };
      await asUser(db, u, async (q) => {
        await q("select sp_focus_get()");
        await q("update sp_focus_settings set focus_min = 1, auto_start_breaks = false");
        const state = async () => (await q<Row>("select * from sp_focus_state"))[0]!;
        const replay = async (...presses: object[]) =>
          (
            await q<{ r: { ok: boolean } }>("select sp_timer_replay($1::jsonb) as r", [
              JSON.stringify(presses),
            ])
          )[0]!.r;
        const v = Number((await state()).version);
        // Paused 20 seconds in, an hour ago.
        expect(await replay(press("start", v, 3600), press("pause", v + 1, 3580))).toMatchObject({
          ok: true,
        });
        expect((await state()).status).toBe("paused");
        expect(Math.round((await state()).paused_remaining_ms / 1000)).toBe(40);
        await replay(press("end", v + 2, 3500));
        const sessions = async () => (await q("select 1 from sp_focus_sessions")).length;
        const before = await sessions();

        // Begun here and paused with no signal; the server saw it run out.
        await replay(press("start", v + 3, 300));
        await q("select sp_timer_action('advance', $1)", [v + 4]);
        expect(await state()).toMatchObject({ status: "awaiting", phase: "short_break" });
        const late = await replay(press("pause", v + 4, 290), press("resume", v + 5, 100));
        expect(late.ok).toBe(true);
        expect(await state()).toMatchObject({ status: "running", phase: "focus" });
        expect(Number((await state()).version)).toBeGreaterThan(v + 5);
        expect(await sessions()).toBe(before);

        // Of what another device has gone on with, nothing is taken.
        expect((await replay(press("pause", v, 60))).ok).toBe(false);
      });
    });

    it("counts a tick from when it was made, and an older number not over a newer one", async () => {
      const u = await newUser();
      await asUser(db, u, async (q) => {
        const [task] = await q<{ id: string }>(
          "insert into sp_tasks (name) values ('Read') returning id",
        );
        const done = async (at: string) => {
          await q("update sp_tasks set completed = false where id = $1", [task!.id]);
          const [row] = await q<{ ago: number }>(
            `update sp_tasks set completed = true, completed_at = ${at} where id = $1
             returning extract(epoch from now() - completed_at)::int as ago`,
            [task!.id],
          );
          return row!.ago;
        };
        expect(await done("now() - interval '3 hours'")).toBe(3 * 3600);
        expect(await done("now() + interval '3 hours'")).toBe(0);
        expect(await done("null")).toBe(0);

        const [routine] = await q<{ id: string }>(
          "insert into sp_routines (name, type, total_amount, start_date, frequency) values ('Water', 'progress', 8, '2026-01-01', 'daily') returning id",
        );
        const log = async (amount: number, at: string) =>
          Number(
            (
              await q<{ amount: string }>(
                `select amount from sp_routine_log_set($1, '2026-03-01', null, $2, ${at})`,
                [routine!.id, amount],
              )
            )[0]!.amount,
          );
        expect(await log(6, "null")).toBe(6);
        expect(await log(3, "now() - interval '1 minute'")).toBe(6);
        expect(await log(7, "now() + interval '1 second'")).toBe(7);
      });
    });

    it("counts only what an import has changed", async () => {
      const u = await newUser();
      await asUser(db, u, async (q) => {
        const [list] = await q<{ id: string }>(
          "insert into sp_goal_lists (name) values ('Goals') returning id",
        );
        await q("insert into sp_goals (name, list_id, completed) values ('Done', $1, true)", [
          list!.id,
        ]);
        await q("insert into sp_tasks (name, due_date) values ('Dated', '2026-01-01')");
        const [{ dump }] = (await q<{ dump: Record<string, unknown> }>(
          "select sp_export() as dump",
        )) as [{ dump: Record<string, unknown> }];
        const bring = async () => {
          const [{ r }] = (await q<{ r: { imported: Record<string, number> } }>(
            "select sp_import($1::jsonb) as r",
            [JSON.stringify(dump)],
          )) as [{ r: { imported: Record<string, number> } }];
          return Object.values(r.imported).reduce((a, b) => a + b, 0);
        };
        expect(await bring()).toBe(0);
        await q("update sp_tasks set name = 'Another'");
        expect(await bring()).toBe(1);
      });
    });
  });
});
