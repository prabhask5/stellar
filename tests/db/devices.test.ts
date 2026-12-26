import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { available, createUser, dropUser, open, type Q } from "./support/helpers.ts";

describe.skipIf(!available)("devices: who changed what, and sp_sync", () => {
  let db: pg.Client;
  const users: string[] = [];
  beforeAll(async () => {
    db = await open();
  });
  afterAll(async () => {
    for (const u of users) await dropUser(db, u);
    await db.end();
  });

  const newUser = async () => {
    const u = await createUser(db);
    users.push(u);
    return u;
  };
  const addDevice = async (user: string, kind = "web") => {
    const session = randomUUID();
    const r = await db.query(
      "insert into sp_devices (user_id, name, kind, auth_session_id) values ($1, $2, $2, $3) returning id, star",
      [user, kind, session],
    );
    return { id: r.rows[0].id as string, star: r.rows[0].star as number, session };
  };
  /** One transaction with a real session's claims, as PostgREST sets them. */
  const as = async <R>(user: string, session: string | null, fn: (q: Q) => Promise<R>) => {
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: user, role: "authenticated", session_id: session ?? undefined }),
      ]);
      await db.query("set local role authenticated");
      const out = await fn(async (s, p) => (await db.query(s, p as never[])).rows as never);
      await db.query("commit");
      return out;
    } catch (err) {
      await db.query("rollback");
      throw err;
    }
  };

  it("gives every device the lowest free star, and a revoked one's star to the next", async () => {
    const u = await newUser();
    const a = await addDevice(u);
    const b = await addDevice(u, "pwa");
    const c = await addDevice(u, "extension");
    expect([a.star, b.star, c.star]).toEqual([0, 1, 2]);
    await db.query("update sp_devices set revoked_at = now() where id = $1", [b.id]);
    expect((await addDevice(u, "ios")).star).toBe(1);
    // Signed in again on the device whose star is taken now: it gets the next free one.
    const r = await db.query(
      "update sp_devices set revoked_at = null where id = $1 returning star",
      [b.id],
    );
    expect(r.rows[0].star).toBe(3);
    // Being seen moves nothing.
    const seen = await db.query(
      "update sp_devices set last_seen_at = now() where id = $1 returning star",
      [a.id],
    );
    expect(seen.rows[0].star).toBe(0);
  });

  it("keeps API tokens from everyone but the server, and one of each hash", async () => {
    const u = await newUser();
    const add =
      "insert into sp_api_tokens (user_id, name, token_hash, hint) values ($1, $2, $3, 'sp_1234')";
    const hash = randomUUID();
    await db.query(add, [u, "Script", hash]);
    await expect(db.query(add, [u, "Again", hash])).rejects.toThrow(/sp_api_tokens_hash_uniq/);
    await expect(db.query(add, [u, "  ", randomUUID()])).rejects.toThrow(/name_chk/);
    for (const statement of [
      "select id from sp_api_tokens",
      "insert into sp_api_tokens (name, token_hash, hint) values ('x', 'x', 'x')",
      "delete from sp_api_tokens",
    ])
      await expect(as(u, null, (q) => q(statement))).rejects.toThrow(/permission denied/);
  });

  it("sp_live has another mark after every change a sync answers with, and only then", async () => {
    const u = await newUser();
    const other = await newUser();
    const live = async (user = u) => {
      const r = await db.query("select sp_live($1) as r", [user]);
      return r.rows[0].r as { server_time: string; mark: string };
    };
    const id = Object.fromEntries(
      ["list", "task", "goals", "goal", "routine", "event", "block", "site", "quote", "device"].map(
        (name) => [name, randomUUID()],
      ),
    ) as Record<string, string>;
    const steps: [string, string[]][] = [
      ["update sp_settings set week_start = 0 where user_id = $1", [u]],
      [
        "insert into sp_task_lists (user_id, id, name, emoji) values ($1, $2, 'L', 'x')",
        [u, id.list!],
      ],
      ["insert into sp_tasks (user_id, id, name) values ($1, $2, 'T')", [u, id.task!]],
      ["update sp_tasks set completed = true where id = $1", [id.task!]],
      ["update sp_tasks set deleted_at = now() where id = $1", [id.task!]],
      [
        "insert into sp_goal_lists (user_id, id, name, emoji) values ($1, $2, 'G', 'x')",
        [u, id.goals!],
      ],
      [
        "insert into sp_goals (user_id, id, list_id, name, type) values ($1, $2, $3, 'G', 'todo')",
        [u, id.goal!, id.goals!],
      ],
      [
        "insert into sp_routines (user_id, id, name, type, frequency, start_date) values ($1, $2, 'R', 'todo', 'daily', '2026-01-01')",
        [u, id.routine!],
      ],
      [
        "insert into sp_routine_logs (user_id, routine_id, date, completed) values ($1, $2, '2026-01-02', true)",
        [u, id.routine!],
      ],
      ["delete from sp_routine_logs where routine_id = $1", [id.routine!]],
      ["delete from sp_routines where id = $1", [id.routine!]],
      [
        "insert into sp_events (user_id, id, name, date) values ($1, $2, 'E', '2027-01-01')",
        [u, id.event!],
      ],
      ["delete from sp_events where id = $1", [id.event!]],
      ["insert into sp_block_lists (user_id, id, name) values ($1, $2, 'B')", [u, id.block!]],
      [
        "insert into sp_block_list_sites (user_id, id, block_list_id, pattern) values ($1, $2, $3, 'example.com')",
        [u, id.site!, id.block!],
      ],
      ["delete from sp_block_list_sites where id = $1", [id.site!]],
      ["insert into sp_quotes (user_id, id, text) values ($1, $2, 'Q')", [u, id.quote!]],
      ["delete from sp_quotes where id = $1", [id.quote!]],
      ["insert into sp_focus_settings (user_id) values ($1)", [u]],
      ["insert into sp_focus_state (user_id) values ($1)", [u]],
      ["update sp_focus_state set status = status where user_id = $1", [u]],
      [
        "insert into sp_focus_sessions (user_id, phase, round, planned_seconds, actual_seconds, completed, started_at, ended_at) values ($1, 'focus', 1, 60, 60, true, now(), now())",
        [u],
      ],
      [
        "insert into sp_devices (user_id, id, name, kind) values ($1, $2, 'iPhone', 'ios')",
        [u, id.device!],
      ],
      ["update sp_devices set name = 'My iPhone' where id = $1", [id.device!]],
      ["update sp_devices set revoked_at = now() where id = $1", [id.device!]],
    ];
    let was = await live();
    for (const [statement, values] of steps) {
      await db.query(statement, values);
      const now = await live();
      expect(now.mark, statement).not.toBe(was.mark);
      expect(Date.parse(now.server_time)).toBeGreaterThanOrEqual(Date.parse(was.server_time));
      was = now;
    }
    // Being seen, somebody else's, and time passing are not changes.
    await db.query("update sp_devices set last_seen_at = now() where id = $1", [id.device]);
    await db.query("insert into sp_tasks (user_id, name) values ($1, 'Theirs')", [other]);
    expect((await live()).mark).toBe(was.mark);
    expect((await live(other)).mark).not.toBe(was.mark);
    await expect(as(u, null, (q) => q("select sp_live($1)", [u]))).rejects.toThrow(
      /permission denied/,
    );
  });

  it("stamps each change with the device of its session, whatever the client claims", async () => {
    const u = await newUser();
    const mac = await addDevice(u);
    const phone = await addDevice(u, "ios");
    const id = randomUUID();
    const insert = await as(u, mac.session, (q) =>
      q<{ changed_by: string }>(
        "insert into sp_tasks (id, name, due_date, changed_by) values ($1, 'Call', '2026-12-24', $2) returning changed_by",
        [id, phone.id],
      ),
    );
    expect(insert[0]!.changed_by).toBe(mac.id);
    const update = await as(u, phone.session, (q) =>
      q<{ changed_by: string }>(
        "update sp_tasks set completed = true where id = $1 returning changed_by",
        [id],
      ),
    );
    expect(update[0]!.changed_by).toBe(phone.id);
    // No session behind it (the server's own work): nobody.
    const nobody = await as(u, null, (q) =>
      q<{ changed_by: string | null }>(
        "update sp_tasks set name = 'Call back' where id = $1 returning changed_by",
        [id],
      ),
    );
    expect(nobody[0]!.changed_by).toBeNull();
    // A revoked device is nobody too.
    await db.query("update sp_devices set revoked_at = now() where id = $1", [phone.id]);
    const revoked = await as(u, phone.session, (q) =>
      q<{ changed_by: string | null }>(
        "update sp_tasks set name = 'Call' where id = $1 returning changed_by",
        [id],
      ),
    );
    expect(revoked[0]!.changed_by).toBeNull();
  });

  it("says who changed a setting, a quote or a block list, and who deleted a row for good", async () => {
    const u = await newUser();
    const phone = await addDevice(u);
    const out = await as(u, phone.session, async (q) => {
      await q("select sp_bootstrap()");
      type By = { changed_by: string };
      const rows = [
        await q<By>("update sp_settings set week_start = 0 returning changed_by"),
        await q<By>("update sp_focus_settings set focus_min = 30 returning changed_by"),
        await q<By>("insert into sp_quotes (text) values ('Look up') returning changed_by"),
        await q<By>("insert into sp_block_lists (name) values ('News') returning changed_by"),
      ];
      await q("delete from sp_quotes where user_id = $1", [u]);
      rows.push(await q<By>("select changed_by from sp_tombstones where table_name = 'sp_quotes'"));
      return rows.map((r) => r[0]!.changed_by);
    });
    expect(out).toEqual(Array(5).fill(phone.id));
    const { rows } = await db.query(
      "select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'sp_tombstones'",
    );
    expect(rows).toHaveLength(1);
  });

  it("stamps the changes made through functions: the timer, goal steps, routine days", async () => {
    const u = await newUser();
    const d = await addDevice(u, "extension");
    const out = await as(u, d.session, async (q) => {
      await q("select sp_bootstrap()");
      await q("select sp_timer_action('start', 0)");
      const [list] = await q<{ id: string }>(
        "insert into sp_goal_lists (name) values ('Goals') returning id",
      );
      const [goal] = await q<{ id: string }>(
        "insert into sp_goals (name, list_id, type, total_amount) values ('Read', $1, 'progress', 10) returning id",
        [list!.id],
      );
      const [step] = await q<{ changed_by: string }>(
        "select changed_by from sp_goal_increment($1, 2, gen_random_uuid())",
        [goal!.id],
      );
      const [routine] = await q<{ id: string }>(
        "insert into sp_routines (name, start_date) values ('Walk', '2026-12-01') returning id",
      );
      const [log] = await q<{ changed_by: string }>(
        "select changed_by from sp_routine_log_set($1, '2026-12-02', true)",
        [routine!.id],
      );
      const [timer] = await q<{ changed_by: string }>("select changed_by from sp_focus_state");
      return [step, log, timer].map((r) => r!.changed_by);
    });
    expect(out).toEqual([d.id, d.id, d.id]);
  });

  interface Sync {
    reset: boolean;
    server_time: string;
    device_id: string | null;
    settings: Record<string, unknown>;
    devices: { id: string; star: number }[];
    tables: Record<string, { data: Record<string, unknown>[]; deleted_ids: string[] }>;
  }
  const sync = (u: string, session: string | null, since: string | null) =>
    as(u, session, async (q) => (await q<{ s: Sync }>("select sp_sync($1) as s", [since]))[0]!.s);

  it("answers with everything first, then only with what changed and what is gone", async () => {
    const u = await newUser();
    const d = await addDevice(u, "ios");
    const [keep, soft, hard] = [randomUUID(), randomUUID(), randomUUID()];
    await as(u, d.session, async (q) => {
      await q("select sp_bootstrap()");
      await q(
        "insert into sp_tasks (id, name, due_date) values ($1, 'Keep', '2026-12-24'), ($2, 'Gone', '2026-12-24')",
        [keep, soft],
      );
      await q("insert into sp_events (id, name, date) values ($1, 'Trip', '2027-01-01')", [hard]);
    });
    const first = await sync(u, d.session, null);
    expect(first.reset).toBe(true);
    expect(first.device_id).toBe(d.id);
    expect(first.devices).toMatchObject([{ id: d.id, star: 0 }]);
    expect(first.settings).toMatchObject({ sky_neighbours: true, sky_remote: true });
    expect(first.tables.tasks!.data.map((t) => t.id).sort()).toEqual([keep, soft].sort());
    expect(first.tables.tasks!.data[0]).not.toHaveProperty("user_id");
    expect(first.tables.quotes!.data.length).toBeGreaterThan(0);

    // Long enough ago that the overlap of a few seconds does not send everything again.
    await db.query("alter table sp_tasks disable trigger user");
    await db.query(
      "update sp_tasks set updated_at = now() - interval '1 hour' where user_id = $1",
      [u],
    );
    await db.query("alter table sp_tasks enable trigger user");
    const mark = new Date(Date.now() - 60_000).toISOString();
    await as(u, d.session, async (q) => {
      await q("update sp_tasks set deleted_at = now() where id = $1", [soft]);
      await q("delete from sp_events where id = $1", [hard]);
    });
    const next = await sync(u, d.session, mark);
    expect(next.reset).toBe(false);
    expect(next.tables.tasks).toEqual({ data: [], deleted_ids: [soft] });
    expect(next.tables.events).toEqual({ data: [], deleted_ids: [hard] });
  });

  it("starts over when the last sync is older than deleted rows are kept", async () => {
    const u = await newUser();
    const d = await addDevice(u, "ios");
    await as(u, d.session, (q) =>
      q("insert into sp_tasks (name, due_date) values ('Still here', '2026-12-24')"),
    );
    const old = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const s = await sync(u, d.session, old);
    expect(s.reset).toBe(true);
    expect(s.tables.tasks!.data).toHaveLength(1);
  });

  it("shows nobody else's rows", async () => {
    const a = await newUser();
    const b = await newUser();
    await as(a, null, (q) =>
      q("insert into sp_tasks (name, due_date) values ('Private', '2026-12-24')"),
    );
    const s = await sync(b, null, null);
    expect(s.tables.tasks!.data).toEqual([]);
    expect(s.devices).toEqual([]);
  });
});
