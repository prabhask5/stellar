import { expect, it, vi } from "vitest";

/** What the device has stored, and how it looked after each transaction: the app can be closed at any of them. */
const stored = new Map<string, { chained?: boolean; op: { kind: string } }>();
const moments: { kind: string; chained: boolean }[][] = [];

// By its file: the package is the web app's, and is not found from here by its name.
vi.mock("../../../../apps/web/node_modules/idb-keyval/dist/index.js", () => {
  const done = () => {
    moments.push([...stored.values()].map((i) => ({ kind: i.op.kind, chained: !!i.chained })));
    return Promise.resolve();
  };
  const put = (key: string, value: never) => stored.set(key, structuredClone(value));
  return {
    createStore: () => async (_mode: string, use: (store: unknown) => unknown) => {
      await use({
        put: (value: never, key: string) => put(key, value),
        delete: (key: string) => stored.delete(key),
      });
      await done();
    },
    promisifyRequest: () => Promise.resolve(),
    set: (key: string, value: never) => (put(key, value), done()),
    setMany: (all: [string, never][]) => (all.forEach(([k, v]) => put(k, v)), done()),
    del: (key: string) => (stored.delete(key), done()),
    entries: () => Promise.resolve([...stored.entries()]),
  };
});
vi.mock("@web/lib/client/supabase", () => {
  const answer = { data: { id: "a" }, error: null, status: 200 };
  const chain: Record<string, unknown> = {};
  for (const m of ["upsert", "update", "eq", "lte", "select"]) chain[m] = () => chain;
  chain.maybeSingle = () => Promise.resolve(answer);
  return { getSupabase: () => ({ from: () => chain }) };
});
vi.mock("@web/lib/client/session", () => ({
  getSession: () => Promise.resolve({ userId: "user-1", accessToken: "t" }),
  serverNow: () => 1_000_000,
}));

it("whenever the app is closed, an edit behind a landed one still knows that the row was ours", async () => {
  vi.stubGlobal("indexedDB", {});
  const { enqueue, flush, pendingOps } = await import("@web/lib/client/outbox");
  enqueue({ kind: "insert", table: "sp_tasks", row: { id: "a", name: "A" } });
  enqueue({ kind: "update", table: "sp_tasks", id: "a", patch: { completed: true } });
  await vi.waitFor(async () => {
    await flush();
    expect(pendingOps()).toHaveLength(0);
  });
  const alone = moments.filter((m) => m.length === 1 && m[0]?.kind === "update");
  expect(alone.length).toBeGreaterThan(0);
  for (const moment of alone) expect(moment).toEqual([{ kind: "update", chained: true }]);
  vi.unstubAllGlobals();
});
