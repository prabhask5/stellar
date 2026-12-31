import { beforeEach, describe, expect, it, vi } from "vitest";

interface Call {
  table?: string;
  method: string;
  args: unknown[];
  filters: [string, string, unknown][];
}

const calls: Call[] = [];
let failNext: { message: string; code?: string; status?: number } | null = null;
/** Failures served in order, one per call, before anything succeeds. */
const failQueue: { message: string; code?: string; status?: number }[] = [];
/** The next call answers with no row (a guarded update that matched nothing). */
let emptyNext = false;
/** What a row says when it is read. */
let rowNow: Record<string, unknown> | "gone" | null = null;
let now = 1_000_000;

function builder(table: string) {
  const call: Call = { table, method: "", args: [], filters: [] };
  const finish = () => {
    calls.push(call);
    const queued = failQueue.shift();
    if (queued) return Promise.resolve({ data: null, error: queued, status: queued.status ?? 400 });
    if (failNext) {
      const error = failNext;
      failNext = null;
      return Promise.resolve({ data: null, error, status: error.status ?? 400 });
    }
    if (call.method === "select" && rowNow)
      return Promise.resolve({
        data: rowNow === "gone" ? null : rowNow,
        error: null,
        status: 200,
      });
    if (emptyNext) {
      emptyNext = false;
      return Promise.resolve({ data: null, error: null, status: 200 });
    }
    return Promise.resolve({
      data: {
        id:
          (call.args[0] as { id?: string })?.id ??
          call.filters.find((f) => f[1] === "id")?.[2] ??
          "x",
        from: table,
      },
      error: null,
      status: 200,
    });
  };
  const chain = {
    upsert: (row: unknown, opts: unknown) => (
      (call.method = "upsert"),
      (call.args = [row, opts]),
      chain
    ),
    update: (patch: unknown) => ((call.method = "update"), (call.args = [patch]), chain),
    delete: () => ((call.method = "delete"), chain),
    eq: (c: string, v: unknown) => (call.filters.push(["eq", c, v]), chain),
    lte: (c: string, v: unknown) => (call.filters.push(["lte", c, v]), chain),
    select: () => ((call.method ||= "select"), chain),
    maybeSingle: () => finish(),
    then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
      finish().then(resolve, reject),
  };
  return chain;
}

vi.mock("@web/lib/client/supabase", () => ({
  getSupabase: () => ({
    from: (table: string) => builder(table),
    rpc: (fn: string, args: unknown) => {
      calls.push({ method: `rpc:${fn}`, args: [args], filters: [] });
      const queued = failQueue.shift();
      if (queued)
        return Promise.resolve({ data: null, error: queued, status: queued.status ?? 400 });
      if (failNext) {
        const error = failNext;
        failNext = null;
        return Promise.resolve({ data: null, error, status: error.status ?? 400 });
      }
      return Promise.resolve({ data: { ok: true }, error: null, status: 200 });
    },
  }),
  isNetworkError: (err: unknown) => /failed to fetch/i.test((err as Error)?.message ?? ""),
  describeError: (err: unknown) => (err as Error).message,
}));

vi.mock("@web/lib/client/session", () => ({
  getSession: () => Promise.resolve({ userId: "user-1", accessToken: "t" }),
  serverNow: () => now,
  setServerSkew: () => {},
}));

const {
  classifyFailure,
  configureOutbox,
  enqueue,
  flush,
  hasPending,
  hasPendingFor,
  opRowKey,
  pendingOps,
  replayWaiting,
  resetOutbox,
} = await import("@web/lib/client/outbox");
const { merge } = await import("@web/lib/client/merge");
const { readKept } = await import("@web/lib/client/kept");
const { useSync } = await import("@web/lib/client/sync-store");

const settled: string[] = [];
const rejected: string[] = [];
const conflicts: string[] = [];
const twice: { column: string; stands: string; other: string; mine: boolean }[] = [];

async function drain(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    await flush();
    await new Promise((r) => setTimeout(r, 0));
    if (pendingOps().length === 0 && !useSync.getState().syncing) return;
  }
}

beforeEach(() => {
  resetOutbox();
  calls.length = 0;
  settled.length = 0;
  rejected.length = 0;
  conflicts.length = 0;
  twice.length = 0;
  failNext = null;
  failQueue.length = 0;
  emptyNext = false;
  rowNow = null;
  now = 1_000_000;
  configureOutbox({
    onSuccess: (item) => settled.push(item.op.kind),
    onError: (item) => rejected.push(item.op.kind),
    onConflict: (item) => conflicts.push(item.op.kind),
    onTwice: (_, found) =>
      twice.push(
        ...found.map(({ column, stands, other, mine }) => ({ column, stands, other, mine })),
      ),
  });
});

describe("outbox", () => {
  it("sends operations strictly in the order they were made", async () => {
    enqueue({ kind: "insert", table: "sp_tasks", row: { id: "a", name: "A" } });
    enqueue({ kind: "update", table: "sp_tasks", id: "a", patch: { completed: true } });
    enqueue({ kind: "delete", table: "sp_tasks", id: "a" });
    enqueue({ kind: "timer", action: "start", expectedVersion: 3 });
    await drain();
    expect(calls.map((c) => c.method)).toEqual([
      "upsert",
      "update",
      "delete",
      "rpc:sp_timer_replay",
    ]);
    expect(settled).toEqual(["insert", "update", "delete", "timer"]);
    expect(pendingOps()).toHaveLength(0);
    expect(useSync.getState().pending).toBe(0);
  });

  it("makes creates idempotent with client-generated ids", async () => {
    enqueue({ kind: "insert", table: "sp_tasks", row: { id: "client-uuid", name: "A" } });
    await drain();
    expect(calls[0]).toMatchObject({
      table: "sp_tasks",
      method: "upsert",
      args: [
        { id: "client-uuid", name: "A" },
        { onConflict: "id", ignoreDuplicates: true },
      ],
    });
  });

  it("writes over nothing it has not seen: an update says which version of the row it was made on", async () => {
    const base = "2026-12-28T10:00:00.123456+00:00";
    enqueue({ kind: "update", table: "sp_tasks", id: "a", patch: { name: "now" }, base });
    await drain();
    expect(calls[0]?.filters).toEqual([
      ["eq", "id", "a"],
      ["lte", "updated_at", base],
    ]);

    // One from before there was that goes by the time it was made, however late it is sent.
    calls.length = 0;
    failNext = { message: "TypeError: Failed to fetch" };
    enqueue({ kind: "update", table: "sp_tasks", id: "a", patch: { name: "made offline" } });
    await vi.waitFor(() => expect(useSync.getState().online).toBe(false));
    expect(pendingOps()).toHaveLength(1);
    now += 20_000;
    await drain();
    expect(calls.at(-1)?.filters).toEqual([
      ["eq", "id", "a"],
      ["lte", "updated_at", new Date(1_000_000).toISOString()],
    ]);
    expect(useSync.getState().online).toBe(true);
  });

  it("keeps everything queued, in order, while the network is down", async () => {
    failNext = { message: "Failed to fetch" };
    enqueue({ kind: "insert", table: "sp_tasks", row: { id: "a" } });
    enqueue({ kind: "insert", table: "sp_tasks", row: { id: "b" } });
    await vi.waitFor(() => expect(useSync.getState().online).toBe(false));
    expect(pendingOps().map((q) => (q.op.kind === "insert" ? q.op.row.id : null))).toEqual([
      "a",
      "b",
    ]);
    expect(hasPending("sp_tasks:a")).toBe(true);
    expect(useSync.getState().pending).toBe(2);
    await drain();
    expect(
      calls.filter((c) => c.method === "upsert").map((c) => (c.args[0] as { id: string }).id),
    ).toEqual(["a", "a", "b"]);
    expect(hasPending("sp_tasks:a")).toBe(false);
  });

  it("drops an operation the server refuses and reports it, then carries on", async () => {
    failNext = { message: "new row violates check constraint", code: "23514", status: 400 };
    enqueue({ kind: "insert", table: "sp_tasks", row: { id: "bad" } });
    enqueue({ kind: "insert", table: "sp_tasks", row: { id: "good" } });
    await drain();
    expect(rejected).toEqual(["insert"]);
    expect(settled).toEqual(["insert"]);
    expect(pendingOps()).toHaveLength(0);
  });

  it("says when the timer was pressed", async () => {
    enqueue({ kind: "timer", action: "start", expectedVersion: 4 });
    const { at } = pendingOps()[0]!;
    await drain();
    expect(calls[0]).toMatchObject({
      method: "rpc:sp_timer_replay",
      args: [{ p_presses: [{ action: "start", version: 4, at: new Date(at).toISOString() }] }],
    });
  });

  it("sends the presses that waited in one, up to a change of the phases", async () => {
    failNext = { message: "TypeError: Failed to fetch" };
    enqueue({ kind: "timer", action: "start", expectedVersion: 4 });
    enqueue({ kind: "insert", table: "sp_tasks", row: { id: "a" } });
    enqueue({ kind: "timer", action: "pause", expectedVersion: 5 });
    enqueue({ kind: "update_singleton", table: "sp_focus_settings", patch: { focus_min: 30 } });
    enqueue({ kind: "timer", action: "resume", expectedVersion: 6 });
    await vi.waitFor(() => expect(useSync.getState().online).toBe(false));
    calls.length = 0;
    await drain();
    const sent = calls
      .filter((c) => c.method === "rpc:sp_timer_replay")
      .map((c) => (c.args[0] as { p_presses: { action: string }[] }).p_presses);
    expect(sent.map((all) => all.map((p) => p.action))).toEqual([["start", "pause"], ["resume"]]);
    expect(pendingOps()).toHaveLength(0);
  });

  it("keeps the order in which things were done, whatever the clock is set to", async () => {
    failNext = { message: "TypeError: Failed to fetch" };
    enqueue({ kind: "insert", table: "sp_tasks", row: { id: "a" } });
    now -= 6_000;
    enqueue({ kind: "update", table: "sp_tasks", id: "a", patch: { completed: true } });
    const [first, second] = pendingOps();
    expect(second!.seq!).toBeGreaterThan(first!.seq!);
    await drain();
  });

  it("gives a routine's day its time only when it waited, and not behind a write of our own", async () => {
    failNext = { message: "TypeError: Failed to fetch" };
    const log = { kind: "log", routine_id: "r", date: "2026-11-21", completed: null } as const;
    enqueue({ ...log, amount: 1 });
    enqueue({ ...log, amount: 2 });
    await vi.waitFor(() => expect(useSync.getState().online).toBe(false));
    calls.length = 0;
    now += 20_000;
    await drain();
    expect(calls.map((c) => c.args[0])).toEqual([
      expect.objectContaining({ p_amount: 1, p_at: new Date(1_000_000).toISOString() }),
      expect.not.objectContaining({ p_at: expect.anything() }),
    ]);
  });

  it("keeps the rows beside what waits, and puts them back when the app is opened again", async () => {
    const replayed: Record<string, unknown>[] = [];
    configureOutbox({
      onSuccess: () => {},
      onError: () => {},
      snapshot: (rowKeys) => Object.fromEntries(rowKeys.map((k) => [k, { id: k, amount: 1 }])),
      replay: (rows) => void replayed.push(rows),
    });
    failNext = { message: "Failed to fetch" };
    enqueue({
      kind: "rpc",
      fn: "sp_goal_increment",
      args: { p_goal_id: "g", p_delta: 1 },
      rowKeys: ["sp_goals:g"],
    });
    replayWaiting();
    expect(replayed).toEqual([{ "sp_goals:g": { id: "sp_goals:g", amount: 1 } }]);
    await drain();
    replayWaiting();
    expect(replayed).toHaveLength(1);
  });

  it("routes each kind of operation to the right call", async () => {
    enqueue({ kind: "log", routine_id: "r", date: "2026-11-21", completed: true, amount: null });
    enqueue({ kind: "update_singleton", table: "sp_settings", patch: { timezone: "UTC" } });
    enqueue({ kind: "rpc", fn: "sp_goal_increment", args: { p_goal_id: "g", p_delta: 1 } });
    await drain();
    expect(calls[0]).toMatchObject({
      method: "rpc:sp_routine_log_set",
      args: [{ p_routine_id: "r", p_date: "2026-11-21", p_completed: true, p_amount: null }],
    });
    expect(calls[1]).toMatchObject({
      table: "sp_settings",
      method: "update",
      filters: [
        ["eq", "user_id", "user-1"],
        ["lte", "updated_at", expect.any(String)],
      ],
    });
    expect(calls[2]).toMatchObject({ method: "rpc:sp_goal_increment" });
  });

  it("derives the row a pending operation belongs to", () => {
    expect(opRowKey({ kind: "insert", table: "sp_tasks", row: { id: "a" } })).toBe("sp_tasks:a");
    expect(opRowKey({ kind: "update", table: "sp_goals", id: "g", patch: {} })).toBe("sp_goals:g");
    expect(
      opRowKey({ kind: "log", routine_id: "r", date: "2026-11-21", completed: true, amount: null }),
    ).toBe("sp_routine_logs:r:2026-11-21");
    expect(opRowKey({ kind: "timer", action: "start", expectedVersion: 0 })).toBe("sp_focus_state");
    expect(opRowKey({ kind: "rpc", fn: "x", args: {} })).toBeNull();
  });

  // ── failure handling: offline, timeouts, refusals, conflicts, two tabs ───
  const offline = async () => {
    failNext = { message: "TypeError: Failed to fetch" };
    await vi.waitFor(() => expect(useSync.getState().online).toBe(false));
    now += 20_000;
    calls.length = 0;
  };

  it("P0-001: a task created and then completed offline keeps the completion", async () => {
    failNext = { message: "TypeError: Failed to fetch" };
    enqueue({ kind: "insert", table: "sp_tasks", row: { id: "a", name: "A" } });
    enqueue({ kind: "update", table: "sp_tasks", id: "a", patch: { completed: true } });
    await offline();
    await drain();
    expect(calls.map((c) => c.method)).toEqual(["upsert", "update"]);
    // The insert just set updated_at; guarding the update by the time of the tap would drop it.
    expect(calls[1]?.filters).toEqual([["eq", "id", "a"]]);
    expect(settled).toEqual(["insert", "update"]);
  });

  it("P0-001: the second of two offline edits to one row is not guarded away", async () => {
    failNext = { message: "TypeError: Failed to fetch" };
    enqueue({ kind: "update", table: "sp_tasks", id: "a", patch: { name: "renamed" } });
    enqueue({ kind: "update", table: "sp_tasks", id: "a", patch: { description: "note" } });
    enqueue({ kind: "update", table: "sp_tasks", id: "b", patch: { name: "other row" } });
    await offline();
    await drain();
    expect(calls.map((c) => c.filters.map((f) => f[0]))).toEqual([
      ["eq", "lte"], // first edit to a: last write wins against other devices
      ["eq"], // second edit to a: follows our own write
      ["eq", "lte"], // b is a different row
    ]);
  });

  it("P1-011: a change to a row that is gone is a conflict, not a success", async () => {
    failNext = { message: "TypeError: Failed to fetch" };
    enqueue({ kind: "update", table: "sp_tasks", id: "a", patch: { completed: true } });
    enqueue({ kind: "update", table: "sp_tasks", id: "a", patch: { name: "later" } });
    await offline();
    emptyNext = true;
    rowNow = "gone";
    await drain();
    expect(conflicts).toEqual(["update"]);
    // What followed on that row is still checked against the other device's change.
    expect(calls.map((c) => c.method)).toEqual(["update", "select", "update"]);
    expect(calls[2]?.filters.map((f) => f[0])).toEqual(["eq", "lte"]);
    expect(pendingOps()).toHaveLength(0);
  });

  it("an edit that landed before the app was closed is ours, and what follows on its row goes through", async () => {
    failNext = { message: "TypeError: Failed to fetch" };
    const patch = { completed: true, completed_at: "2026-01-02T03:04:05.000Z" };
    enqueue({ kind: "update", table: "sp_tasks", id: "a", patch });
    enqueue({ kind: "update", table: "sp_tasks", id: "a", patch: { name: "later" } });
    await offline();
    emptyNext = true; // our own write moved updated_at, so the guard finds nothing
    rowNow = { id: "a", completed: true, completed_at: "2026-01-02T03:04:05+00:00" };
    await drain();
    expect(conflicts).toEqual([]);
    expect(settled).toEqual(["update", "update"]);
    expect(calls[2]?.filters.map((f) => f[0])).toEqual(["eq"]);
  });

  // ── the same row, changed on two devices ─────────────────────────────────
  const both = async (
    patch: Record<string, unknown>,
    was: Record<string, unknown>,
    theirs: Record<string, unknown>,
  ) => {
    emptyNext = true; // theirs moved updated_at, so the first try finds nothing
    rowNow = { id: "a", ...theirs };
    const base = new Date(500_000).toISOString();
    enqueue({ kind: "update", table: "sp_tasks", id: "a", patch, was, base });
    await drain();
    return calls.filter((c) => c.method === "update").at(-1)?.args[0];
  };
  const LATER = new Date(2_000_000).toISOString();
  const EARLIER = new Date(700_000).toISOString();

  it("puts together what each of two devices changed", async () => {
    const wrote = await both(
      { completed: true },
      { completed: false },
      { name: "Theirs", completed: false, updated_at: LATER },
    );
    expect(wrote).toEqual({ completed: true });
    // On the version that was looked at, so a third one is not written over either.
    expect(calls.at(-1)?.filters).toEqual([
      ["eq", "id", "a"],
      ["lte", "updated_at", LATER],
    ]);
    expect(twice).toEqual([]);
    expect(settled).toEqual(["update"]);
  });

  it("the same words changed on two: the later stand, the others are kept, and it is told", async () => {
    const wrote = await both(
      { name: "Mine" },
      { name: "Before" },
      { name: "Theirs", updated_at: EARLIER },
    );
    expect(wrote).toEqual({ name: "Mine" });
    expect(twice).toEqual([{ column: "name", stands: "Mine", other: "Theirs", mine: false }]);

    twice.length = 0;
    calls.length = 0;
    await both({ name: "Mine" }, { name: "Before" }, { name: "Theirs", updated_at: LATER });
    // Nothing of ours is left to write.
    expect(calls.filter((c) => c.method === "update")).toHaveLength(1);
    expect(twice).toEqual([{ column: "name", stands: "Theirs", other: "Mine", mine: true }]);
    expect(rejected).toEqual([]);
  });

  it("a tick or a date changed on two is the later one's, and nobody is told", async () => {
    const was = { completed: false, due_date: null };
    const patch = { completed: true, due_date: "2026-12-30" };
    const theirs = { completed: null, due_date: "2026-12-31" };
    expect(await both(patch, was, { ...theirs, updated_at: EARLIER })).toEqual(patch);
    calls.length = 0;
    await both(patch, was, { ...theirs, updated_at: LATER });
    expect(calls.filter((c) => c.method === "update")).toHaveLength(1);
    expect(twice).toEqual([]);
  });

  it("the same words written on two are no two versions", () => {
    const op = {
      kind: "update",
      table: "sp_tasks",
      id: "a",
      patch: { name: "Same" },
      was: { name: "x" },
    };
    const item = { id: "1", at: 1_000_000, op } as Parameters<typeof merge>[0];
    expect(merge(item, { name: "Same", updated_at: LATER })).toEqual({ patch: {}, twice: [] });
  });

  it("what the server refuses is kept, with the words of it and why", async () => {
    failNext = { message: "That is too long.", code: "23514", status: 400 };
    enqueue({ kind: "insert", table: "sp_tasks", row: { id: "bad", name: "A name" } });
    await drain();
    expect(readKept()[0]).toMatchObject({
      kind: "refused",
      words: "A name",
      why: "That is too long.",
    });
    expect(useSync.getState().refused).toBeGreaterThan(0);
  });

  it("tries again after a second, then doubles up to thirty", async () => {
    vi.useFakeTimers();
    try {
      for (let i = 0; i < 8; i++) failQueue.push({ message: "TypeError: Failed to fetch" });
      enqueue({ kind: "insert", table: "sp_tasks", row: { id: "a" } });
      await vi.advanceTimersByTimeAsync(0);
      const at: number[] = [];
      for (let ms = 0, seen = calls.length; ms < 130_000; ms += 500) {
        if (calls.length > seen) at.push(ms);
        seen = calls.length;
        await vi.advanceTimersByTimeAsync(500);
      }
      const waits = at.map((t, i) => Math.round((t - (at[i - 1] ?? 0)) / 1000));
      expect(waits.slice(0, 7)).toEqual([1, 2, 4, 8, 16, 30, 30]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("P0-002: a database error behind a 500 is dropped and the queue carries on", async () => {
    failNext = { message: "Progress goal not found", code: "P0001", status: 500 };
    enqueue({ kind: "rpc", fn: "sp_something", args: {} });
    enqueue({ kind: "insert", table: "sp_tasks", row: { id: "after" } });
    await drain();
    expect(rejected).toEqual(["rpc"]);
    expect(settled).toEqual(["insert"]);
    expect(useSync.getState().online).toBe(true);
  });

  it("P0-002: a missing row (P0002) is a quiet conflict and does not block what follows", async () => {
    failNext = { message: "Routine not found", code: "P0002", status: 500 };
    enqueue({ kind: "log", routine_id: "r", date: "2026-11-21", completed: true, amount: null });
    enqueue({ kind: "insert", table: "sp_tasks", row: { id: "after" } });
    await drain();
    expect(conflicts).toEqual(["log"]);
    expect(rejected).toEqual([]);
    expect(settled).toEqual(["insert"]);
  });

  it("P0-002: a server that keeps failing one operation cannot hold the queue for ever", async () => {
    vi.useFakeTimers();
    try {
      for (let i = 0; i < 8; i++) failQueue.push({ message: "Internal Server Error", status: 500 });
      enqueue({ kind: "insert", table: "sp_tasks", row: { id: "poison" } });
      enqueue({ kind: "insert", table: "sp_tasks", row: { id: "after" } });
      for (let i = 0; i < 12 && pendingOps().length > 0; i++)
        await vi.advanceTimersByTimeAsync(31_000);
      expect(rejected).toEqual(["insert"]);
      expect(settled).toEqual(["insert"]);
      expect(calls.filter((c) => (c.args[0] as { id?: string })?.id === "poison")).toHaveLength(8);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a gateway error (502/503/504) or rate limit keeps the change queued", async () => {
    for (const status of [502, 503, 504, 429]) {
      resetOutbox();
      failNext = { message: "upstream", status };
      enqueue({ kind: "insert", table: "sp_tasks", row: { id: `s${status}` } });
      await vi.waitFor(() => expect(useSync.getState().online).toBe(false));
      expect(pendingOps()).toHaveLength(1);
      expect(rejected).toEqual([]);
    }
  });

  it("never drops a change over a session problem", async () => {
    failQueue.push({ message: "JWT expired", code: "PGRST301", status: 401 });
    failQueue.push({ message: "JWT expired", code: "PGRST301", status: 401 });
    enqueue({ kind: "insert", table: "sp_tasks", row: { id: "a" } });
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    await new Promise((r) => setTimeout(r, 0));
    expect(pendingOps()).toHaveLength(1);
    expect(rejected).toEqual([]);
    await drain();
    expect(settled).toEqual(["insert"]);
  });

  it("P1-013: a goal increment carries its operation id so a replay is applied once", async () => {
    const item = enqueue({
      kind: "rpc",
      fn: "sp_goal_increment",
      args: { p_goal_id: "g", p_delta: 1 },
      rowKeys: ["sp_goals:g"],
      opIdArg: "p_op_id",
    });
    expect(hasPending("sp_goals:g")).toBe(true);
    expect(hasPendingFor("sp_goals")).toBe(true);
    await drain();
    expect(calls[0]?.args[0]).toEqual({ p_goal_id: "g", p_delta: 1, p_op_id: item.id });
    expect(hasPending("sp_goals:g")).toBe(false);
  });

  it("P1-013: a database without the migration still accepts the increment", async () => {
    failNext = { message: "Could not find the function", code: "PGRST202", status: 404 };
    enqueue({
      kind: "rpc",
      fn: "sp_goal_increment",
      args: { p_goal_id: "g", p_delta: 2 },
      opIdArg: "p_op_id",
    });
    await drain();
    expect(calls.map((c) => c.args[0])).toEqual([
      expect.objectContaining({ p_op_id: expect.any(String) }),
      { p_goal_id: "g", p_delta: 2 },
    ]);
    expect(settled).toEqual(["rpc"]);
  });

  it("a handler that throws does not disturb the queue", async () => {
    configureOutbox({
      onSuccess: (item) => {
        settled.push(item.op.kind);
        throw new Error("boom");
      },
      onError: () => {},
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    enqueue({ kind: "insert", table: "sp_tasks", row: { id: "a" } });
    enqueue({ kind: "insert", table: "sp_tasks", row: { id: "b" } });
    await drain();
    warn.mockRestore();
    expect(settled).toEqual(["insert", "insert"]);
    expect(calls).toHaveLength(2);
  });

  it("sorts failures into retry, sign in, gone and refused", () => {
    expect(classifyFailure({ message: "TypeError: Failed to fetch" })).toBe("network");
    expect(classifyFailure({ name: "TimeoutError", message: "Request timed out" })).toBe("network");
    expect(classifyFailure({ message: "x", status: 503 })).toBe("network");
    expect(classifyFailure({ message: "x", status: 500 })).toBe("server");
    expect(classifyFailure({ message: "x", status: 500, code: "PGRST002" })).toBe("server");
    expect(classifyFailure({ message: "x", status: 500, code: "P0001" })).toBe("rejected");
    expect(classifyFailure({ message: "x", status: 500, code: "P0002" })).toBe("gone");
    expect(classifyFailure({ message: "x", status: 401 })).toBe("auth");
    expect(classifyFailure({ message: "violates check", status: 400, code: "23514" })).toBe(
      "rejected",
    );
  });
});
