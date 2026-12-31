import { isDemo } from "./demo";
import { createStore, del, entries, promisifyRequest, set, setMany } from "idb-keyval";
import type { CollectionTable } from "./cache";
import { keep, loadKept, type Twice, whatIs, WORDS } from "./kept";
import { recordSync } from "./diagnostics";
import { getSession, serverNow, setServerSkew } from "./session";
import { getSupabase } from "./supabase";
import { useSync } from "./sync-store";

/**
 * The outbox. Every mutation is applied to the cache first (optimistic) and
 * queued here; operations are sent strictly in order and survive reloads in
 * IndexedDB, so changes made offline replay on reconnect.
 *
 * - Inserts carry client-generated ids and are idempotent.
 * - An update carries what it changed (`was`) and which version of the row it was
 *   made on (`base`). If the row is another by now, the two are put together column
 *   by column (`merge`): what only one side changed is taken from that side; ticks,
 *   dates and numbers that both changed are the later one's; words that both changed
 *   are both kept (kept.ts). Once one of our own operations on a row has landed, the
 *   ones queued behind it follow without that check.
 * - Every tab shares one queue. Operations are stored one per key, a Web Lock
 *   lets a single tab send at a time, and results are broadcast so each tab can
 *   settle its own cache.
 * - Only failures that can heal (no connection, timeouts, gateway errors) are
 *   retried: at once when there is signal again or the app comes back, else after a
 *   second, doubling to thirty. Anything the database refuses is taken out of the
 *   queue and kept (kept.ts), so one bad operation can never hold up the rest.
 */
export type Op =
  | {
      kind: "insert";
      table: CollectionTable | "sp_push_subscriptions";
      row: Record<string, unknown>;
    }
  | {
      kind: "update";
      table: CollectionTable;
      id: string;
      patch: Record<string, unknown>;
      /** What the changed columns said before. */
      was?: Record<string, unknown>;
      /** `updated_at` of the row as this device knew it. */
      base?: string;
      /** Whatever was done to the row since: Undo is meant as it is pressed. */
      always?: boolean;
    }
  | {
      kind: "update_singleton";
      table: "sp_settings" | "sp_focus_settings";
      patch: Record<string, unknown>;
      /** As above. (What waits from an earlier version has neither.) */
      was?: Record<string, unknown>;
      base?: string;
    }
  | { kind: "delete"; table: CollectionTable; id: string }
  | {
      kind: "log";
      routine_id: string;
      date: string;
      completed: boolean | null;
      amount: number | null;
    }
  | { kind: "timer"; action: string; expectedVersion: number }
  | {
      kind: "rpc";
      fn: string;
      args: Record<string, unknown>;
      /** Rows this call changes, so Realtime echoes and refetches leave them alone meanwhile. */
      rowKeys?: string[];
      /** Name of the argument that receives this operation's id, making a replay harmless. */
      opIdArg?: string;
    };

export interface QueuedOp {
  id: string;
  /** Server-corrected time of the user's action, epoch ms. */
  at: number;
  op: Op;
  /** Position in the shared queue. */
  seq?: number;
  /** An earlier operation of ours on the same row has already landed. */
  chained?: boolean;
  /**
   * The rows it changed as this device had them right after it, by their keys (`opRowKeys`); null is one it
   * took away. The cache is written a moment later than this, and by whichever tab comes last: the app that
   * is opened again, and the other tabs, take what still waits from here (`replayWaiting`).
   */
  after?: Record<string, unknown>;
  /** Times the server (not the network) failed this operation. */
  tries?: number;
}

export interface OutboxHandlers {
  onSuccess: (item: QueuedOp, result: unknown) => void;
  onError: (item: QueuedOp, error: unknown) => void;
  /** The change lost to a newer one, or its row is gone: refresh quietly. */
  onConflict?: (item: QueuedOp) => void;
  /** Words that were changed on another device as well. Both are kept by now. */
  onTwice?: (item: QueuedOp, found: Twice[]) => void;
  /** It was to be deleted, and was changed on another device after that: it stays. */
  onStays?: (row: Record<string, unknown>) => void;
  /** The rows with these keys as this device has them now. */
  snapshot?: (keys: string[]) => Record<string, unknown>;
  /** Puts rows into the cache as an operation that still waits has left them. */
  replay?: (rows: Record<string, unknown>) => void;
}

const LEGACY_KEY = "queue";
const KEY_PREFIX = "op:";
const LOCK_NAME = "stellar-outbox-flush";
const CHANNEL_NAME = "stellar-outbox";
const RETRY_FIRST_MS = 1000;
const RETRY_MOST_MS = 30_000;
/** A server that keeps answering 5xx for the same operation gets this many attempts. */
const MAX_SERVER_TRIES = 8;
const BUSY_RETRY_MS = 1500;
/** What waited this long goes by when it was done: something else may have been done elsewhere since. */
const LATE_MS = 15_000;
const CONFLICT = Symbol("conflict");

/**
 * A function that returns a table row and answers NULL arrives from PostgREST as a row
 * whose every column is null, not as `null`.
 */
function missingRow(row: unknown): boolean {
  if (row === null || row === undefined) return true;
  if (typeof row !== "object" || Array.isArray(row)) return false;
  const r = row as Record<string, unknown>;
  return ("id" in r && r.id === null) || ("routine_id" in r && r.routine_id === null);
}

let queue: QueuedOp[] = [];
let handlers: OutboxHandlers = { onSuccess: () => {}, onError: () => {} };
let flushing = false;
let loaded: Promise<void> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryDelay = RETRY_FIRST_MS;
let lastSeq = 0;
/** The server answers, and says that it can't just now: it is not asked sooner than planned for all that. */
let refrains = false;
/** Ids settled by any tab, so a late read of the store cannot bring them back. */
const settledIds = new Set<string>();

const idb = typeof indexedDB === "undefined" ? null : createStore("stellar-outbox", "ops");
const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(CHANNEL_NAME);

type Broadcast =
  | { t: "new"; item: QueuedOp }
  | {
      t: "done";
      item: QueuedOp;
      outcome: "ok" | "conflict" | "error";
      result?: unknown;
      error?: { message: string; code: string | null; status: number | null };
    };

function persistItem(item: QueuedOp): void {
  if (!idb) return;
  set(KEY_PREFIX + item.id, item, idb).catch(() => {
    // Storage full or blocked: the queue still lives in memory for this session.
  });
}

/**
 * Takes a finished operation out of the store and keeps what it changed about the ones behind
 * it, in one transaction: an app that is closed between the two would come back with an edit
 * that no longer knows the row was ours, and lose it to its own earlier write.
 */
function forgetItem(id: string, changed: readonly QueuedOp[]): void {
  if (!idb) return;
  idb("readwrite", (store) => {
    store.delete(KEY_PREFIX + id);
    for (const item of changed) store.put(item, KEY_PREFIX + item.id);
    return promisifyRequest(store.transaction);
  }).catch(() => {});
}

function publish(): void {
  useSync.setState({
    pending: queue.length,
    syncing: flushing && queue.length > 0,
    waiting: queue.length > 0 ? new Set(queue.flatMap((q) => opRowKeys(q.op))) : NOTHING,
  });
}
const NOTHING: ReadonlySet<string> = new Set();

function sortQueue(): void {
  queue.sort((a, b) => (a.seq ?? a.at) - (b.seq ?? b.at));
}

/** Rows an operation touches, used to hold back Realtime echoes and refetches while it is pending. */
export function opRowKeys(op: Op): string[] {
  switch (op.kind) {
    case "insert":
      return typeof op.row.id === "string" ? [`${op.table}:${op.row.id}`] : [];
    case "update":
    case "delete":
      return [`${op.table}:${op.id}`];
    case "log":
      return [`sp_routine_logs:${op.routine_id}:${op.date}`];
    case "update_singleton":
      return [op.table];
    case "timer":
      return ["sp_focus_state"];
    case "rpc":
      return op.rowKeys ?? [];
  }
}

/** The single row an operation belongs to, when it has exactly one. */
export function opRowKey(op: Op): string | null {
  const keys = opRowKeys(op);
  return keys.length === 1 ? (keys[0] ?? null) : null;
}

export function hasPending(rowKey: string): boolean {
  return queue.some((q) => opRowKeys(q.op).includes(rowKey));
}

/** True while any queued operation touches this table. */
export function hasPendingFor(table: string): boolean {
  const prefix = `${table}:`;
  return queue.some((q) => opRowKeys(q.op).some((k) => k === table || k.startsWith(prefix)));
}

export function pendingOps(): readonly QueuedOp[] {
  return queue;
}

export function configureOutbox(next: OutboxHandlers): void {
  handlers = next;
}

/**
 * Puts what still waits into the cache: when the app is opened again, whose cache may be older than its last
 * change, and when another tab has made one. The last word on a row counts.
 */
export function replayWaiting(): void {
  const rows: Record<string, unknown> = {};
  for (const item of queue) Object.assign(rows, item.after);
  if (Object.keys(rows).length > 0) safely(() => handlers.replay?.(rows));
}

/** Reads the shared store and adds anything this tab does not know yet (other tabs, earlier sessions). */
async function mergeFromStore(): Promise<void> {
  if (!idb) return;
  try {
    const all = await entries<string, QueuedOp | QueuedOp[]>(idb);
    const known = new Set(queue.map((q) => q.id));
    const migrated: [string, QueuedOp][] = [];
    for (const [key, value] of all) {
      if (key === LEGACY_KEY && Array.isArray(value)) {
        // One-array format of earlier versions.
        value.forEach((item, i) => {
          if (!item || known.has(item.id) || settledIds.has(item.id)) return;
          const next = { ...item, seq: item.seq ?? item.at * 1000 + i };
          queue.push(next);
          known.add(next.id);
          migrated.push([KEY_PREFIX + next.id, next]);
        });
        continue;
      }
      if (typeof key !== "string" || !key.startsWith(KEY_PREFIX) || Array.isArray(value)) continue;
      if (!value || known.has(value.id) || settledIds.has(value.id)) continue;
      queue.push(value);
      known.add(value.id);
    }
    if (migrated.length) {
      await setMany(migrated, idb);
      await del(LEGACY_KEY, idb);
    }
    sortQueue();
  } catch {
    // unreadable store: carry on with what is in memory
  }
}

/** Loads operations left over from a previous session. */
export function loadOutbox(): Promise<void> {
  if (isDemo()) return Promise.resolve();
  if (!loaded) {
    loaded = Promise.all([mergeFromStore().then(publish), loadKept(idb)]).then(() => {});
  }
  return loaded;
}

function newId(): string {
  return crypto.randomUUID();
}

/** Puts a change that was refused in the queue once more. */
export function sendAgain({ op }: QueuedOp): void {
  enqueue(op);
}

export function enqueue(op: Op): QueuedOp {
  const at = serverNow();
  // The clock may be set right meanwhile, and back: what is done later still comes later.
  lastSeq = Math.max(at * 1000, lastSeq + 1, (queue.at(-1)?.seq ?? 0) + 1);
  const item: QueuedOp = { id: newId(), at, op, seq: lastSeq };
  if (!isDemo()) safely(() => (item.after = handlers.snapshot?.(opRowKeys(op))));
  // Demo mode: the change has already been applied on screen, and that is all there is to
  // it. Nothing is queued, stored or sent. Offline it is counted, for the marks that shows.
  if (isDemo()) {
    const { online, pending, waiting } = useSync.getState();
    if (!online)
      useSync.setState({ pending: pending + 1, waiting: new Set([...waiting, ...opRowKeys(op)]) });
    return item;
  }
  queue.push(item);
  persistItem(item);
  publish();
  channel?.postMessage({ t: "new", item } satisfies Broadcast);
  void flush();
  return item;
}

class OpError extends Error {
  readonly code: string | null;
  readonly status: number | null;
  constructor(message: string, code: string | null, status: number | null) {
    super(message);
    this.name = "OpError";
    this.code = code;
    this.status = status;
  }
}

interface PgResult {
  data: unknown;
  error: { message: string; code?: string } | null;
  status?: number;
}

function unwrap(res: PgResult): unknown {
  if (res.error) throw new OpError(res.error.message, res.error.code || null, res.status ?? null);
  return res.data;
}

// The outbox addresses tables by name at runtime, beyond what the generated types can express.
interface Untyped {
  from(table: string): {
    upsert(row: unknown, opts: unknown): { select(): { maybeSingle(): PromiseLike<PgResult> } };
    update(patch: unknown): UntypedFilter;
    delete(): UntypedFilter;
    select(): UntypedFilter;
  };
  rpc(fn: string, args?: unknown): PromiseLike<PgResult>;
}
interface UntypedFilter extends PromiseLike<PgResult> {
  eq(column: string, value: unknown): UntypedFilter;
  lte(column: string, value: unknown): UntypedFilter;
  select(): { maybeSingle(): PromiseLike<PgResult> };
  maybeSingle(): PromiseLike<PgResult>;
}

const MERGE_TRIES = 4;
async function update(
  db: Untyped,
  item: QueuedOp & { op: Extract<Op, { kind: "update" | "update_singleton" }> },
): Promise<unknown> {
  const { op } = item;
  const [column, value] =
    op.kind === "update" ? ["id", op.id] : ["user_id", (await getSession()).userId];
  let patch = op.patch;
  const free = item.chained || (op.kind === "update" && op.always);
  let guard = free ? null : (op.base ?? new Date(item.at).toISOString());
  let twice: Twice[] = [];
  for (let n = 0; n < MERGE_TRIES; n++) {
    let q = db.from(op.table).update(patch).eq(column, value);
    // What was changed on another device meanwhile must not be written over unseen.
    if (guard) q = q.lte("updated_at", guard);
    const row = unwrap(await q.select().maybeSingle());
    if (row) {
      if (twice.length) safely(() => handlers.onTwice?.(item, twice));
      return row;
    }
    const now = unwrap(await db.from(op.table).select().eq(column, value).maybeSingle()) as Record<
      string,
      unknown
    > | null;
    // It was deleted here, and somebody went on with it elsewhere after that: theirs is the later word.
    if (
      now &&
      !now.deleted_at &&
      op.patch.deleted_at &&
      item.at < Date.parse(String(now.updated_at))
    ) {
      safely(() => handlers.onStays?.(now));
      return CONFLICT;
    }
    // It is gone, or thrown away on another device: that is the later word on all of it.
    if (!now || (now.deleted_at && !("deleted_at" in op.patch))) {
      const wrote = Object.keys(op.patch).some((column) => WORDS.has(column) && op.patch[column]);
      // Words are not thrown away with it: they are kept here, and the page says so.
      if (wrote) throw new OpError("It was deleted on another device.", null, 409);
      return CONFLICT;
    }
    ({ patch, twice } = (await import("./merge")).merge(item, now));
    if (Object.keys(patch).length === 0) {
      // Nothing of ours is left to write: it was sent already, or theirs is the later one.
      if (twice.length) safely(() => handlers.onTwice?.(item, twice));
      return now;
    }
    guard = String(now.updated_at);
  }
  // Another device writes to it all the time. Ours is sent again with the next try.
  throw new OpError("The row keeps changing.", null, 503);
}

type Press = QueuedOp & { op: Extract<Op, { kind: "timer" }> };
/**
 * The presses of the timer that wait, up to a change of how long its phases are. They go in one: sent one by
 * one, the server would end a phase between two of them that was paused long ago.
 */
function presses(first: QueuedOp): Press[] {
  const end = queue.findIndex(({ op }) => "table" in op && op.table === "sp_focus_settings");
  const until = end > queue.indexOf(first) ? end : queue.length;
  return queue.slice(0, until).filter((each): each is Press => each.op.kind === "timer");
}

/** The timer goes by when it was pressed, which may be long ago: with no signal it ran on here. */
async function timer(db: Untyped, all: Press[]): Promise<unknown> {
  const sentAt = Date.now();
  const res = await db.rpc("sp_timer_replay", {
    p_presses: all.map(({ at, op }) => ({
      action: op.action,
      version: op.expectedVersion,
      at: new Date(at).toISOString(),
    })),
  });
  if (res.error?.code !== "PGRST202") {
    const answer = unwrap(res) as { server_time?: string } | null;
    // The clock on the page goes by the server's.
    if (answer?.server_time) setServerSkew(answer.server_time, sentAt);
    return answer;
  }
  // A database that has not run the migration yet goes by its own clock.
  let result: unknown;
  for (const { op } of all)
    result = unwrap(
      await db.rpc("sp_timer_action", {
        p_action: op.action,
        p_expected_version: op.expectedVersion,
      }),
    );
  return result;
}

/** Whether the server answers at all: then it is the one operation that it can't do. */
async function answers(): Promise<boolean> {
  try {
    const db = (await getSupabase()) as unknown as Untyped;
    const { userId } = await getSession();
    unwrap(await db.from("sp_settings").select().eq("user_id", userId).maybeSingle());
    return true;
  } catch {
    return false;
  }
}

async function execute(item: QueuedOp): Promise<unknown> {
  const db = (await getSupabase()) as unknown as Untyped;
  const { op } = item;
  switch (op.kind) {
    case "insert":
      return unwrap(
        await db
          .from(op.table)
          .upsert(op.row, { onConflict: "id", ignoreDuplicates: true })
          .select()
          .maybeSingle(),
      );
    case "update":
    case "update_singleton":
      return update(db, item as QueuedOp & { op: typeof op });
    case "delete":
      return unwrap(await db.from(op.table).delete().eq("id", op.id));
    case "log": {
      const args = {
        p_routine_id: op.routine_id,
        p_date: op.date,
        p_completed: op.completed,
        p_amount: op.amount,
      };
      const late = !item.chained && serverNow() - item.at > LATE_MS;
      const res = await db.rpc(
        "sp_routine_log_set",
        late ? { ...args, p_at: new Date(item.at).toISOString() } : args,
      );
      const row = unwrap(
        res.error?.code === "PGRST202" ? await db.rpc("sp_routine_log_set", args) : res,
      );
      // No row: the routine was deleted on another device.
      return missingRow(row) ? CONFLICT : row;
    }
    case "timer":
      return timer(db, presses(item));
    case "rpc": {
      if (!op.opIdArg) return unwrap(await db.rpc(op.fn, op.args));
      const res = await db.rpc(op.fn, { ...op.args, [op.opIdArg]: item.id });
      // A database that has not run the migration yet only knows the form without an operation id.
      if (res.error?.code === "PGRST202") return unwrap(await db.rpc(op.fn, op.args));
      const row = unwrap(res);
      return missingRow(row) ? CONFLICT : row;
    }
  }
}

type Failure = "network" | "server" | "auth" | "gone" | "rejected";

/** Sorts a failure into: try again later, sign in again, the row is gone, or refused for good. */
export function classifyFailure(err: unknown): Failure {
  const e = (err ?? {}) as {
    code?: string | null;
    status?: number | null;
    message?: string;
    name?: string;
  };
  const message = e.message ?? "";
  const code = e.code || null;
  const status = typeof e.status === "number" ? e.status : null;
  if (status === 401 || code === "PGRST301" || code === "PGRST303" || /jwt expired/i.test(message))
    return "auth";
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "network";
  if (
    e.name === "AbortError" ||
    e.name === "TimeoutError" ||
    e.name === "TypeError" ||
    /failed to fetch|networkerror|load failed|network request failed|fetch failed|timed? ?out|aborted/i.test(
      message,
    )
  )
    return "network";
  if (code === "P0002" || code === "PGRST116") return "gone";
  if (status === 0 || status === 408 || status === 425 || status === 429) return "network";
  if (status === 502 || status === 503 || status === 504) return "network";
  if (status !== null && status >= 500) {
    // A Postgres error code means the statement itself failed; only connection-level
    // codes (PostgREST's PGRST000–003, classes 08, 53, 57) are worth another attempt.
    if (code && !/^(PGRST00[0-3]|08|53|57)/.test(code)) return "rejected";
    return "server";
  }
  return "rejected";
}

function scheduleRetry(delay?: number): void {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void flush();
  }, delay ?? retryDelay);
  if (delay === undefined) retryDelay = Math.min(retryDelay * 2, RETRY_MOST_MS);
}

function safely(fn: () => void): void {
  try {
    fn();
  } catch (err) {
    // A handler must never be able to disturb the queue.
    console.warn("[sync] handler failed", err);
  }
}

function dispatch(
  item: QueuedOp,
  outcome: "ok" | "conflict" | "error",
  result: unknown,
  error: unknown,
): void {
  if (outcome === "ok") safely(() => handlers.onSuccess(item, result));
  else if (outcome === "conflict")
    safely(() =>
      handlers.onConflict ? handlers.onConflict(item) : handlers.onSuccess(item, null),
    );
  else safely(() => handlers.onError(item, error));
}

/** Removes a finished operation everywhere and tells every tab how it went. */
function settle(
  item: QueuedOp,
  outcome: "ok" | "conflict" | "error",
  result: unknown = null,
  error: unknown = null,
): void {
  queue = queue.filter((q) => q.id !== item.id);
  settledIds.add(item.id);
  const chained: QueuedOp[] = [];
  if (outcome === "ok" && ["insert", "update", "update_singleton", "log"].includes(item.op.kind)) {
    // Our write moved the row's updated_at; what we queued behind it is still our newest intent.
    const keys = opRowKeys(item.op);
    // A routine that is changed takes its days along.
    const days =
      item.op.kind === "update" && item.op.table === "sp_routines"
        ? `sp_routine_logs:${item.op.id}:`
        : null;
    for (const later of queue) {
      if (
        !later.chained &&
        opRowKeys(later.op).some((k) => keys.includes(k) || (days && k.startsWith(days)))
      ) {
        later.chained = true;
        chained.push(later);
      }
    }
  }
  forgetItem(item.id, chained);
  const e = error as { message?: string; code?: string | null; status?: number | null } | null;
  channel?.postMessage({
    t: "done",
    item,
    outcome,
    result: outcome === "ok" ? result : undefined,
    error: e
      ? { message: e.message ?? "", code: e.code ?? null, status: e.status ?? null }
      : undefined,
  } satisfies Broadcast);
  dispatch(item, outcome, result, error);
}

/** Sends everything queued, oldest first. Runs in one tab at a time. */
async function run(): Promise<void> {
  await loadOutbox();
  await mergeFromStore();
  if (queue.length === 0) return;
  publish();
  // Nothing can be sent before the session is known (first paint, or offline at launch).
  try {
    await getSession();
  } catch (err) {
    // Signed out: it all stays here, until the owner has signed in.
    if (useSync.getState().signedOut) return;
    if (classifyFailure(err) === "network") useSync.setState({ online: false });
    scheduleRetry();
    return;
  }
  let authRetried = false;
  for (;;) {
    if (queue.length === 0) {
      // Another tab may have queued something while this one held the lock.
      await mergeFromStore();
      if (queue.length === 0) return;
    }
    const item = queue[0] as QueuedOp;
    try {
      const together = item.op.kind === "timer" ? presses(item) : [item];
      const result = await execute(item);
      retryDelay = RETRY_FIRST_MS;
      refrains = false;
      authRetried = false;
      if (!useSync.getState().online) useSync.setState({ online: true });
      recordSync(result === CONFLICT ? "conflict" : "ok");
      // Of several presses there is one answer: the last one has it.
      const last = together.pop() as QueuedOp;
      for (const each of together) settle(each, "ok");
      if (result === CONFLICT) settle(last, "conflict");
      else settle(last, "ok", result);
    } catch (err) {
      const failure = classifyFailure(err);
      refrains = failure === "server" || ((err as { status?: number | null }).status ?? 0) > 0;
      if (failure === "network") {
        useSync.setState({ online: false });
        scheduleRetry();
        return;
      }
      if (failure === "auth") {
        // Never drop a change over a session problem: refresh once, then wait.
        if (authRetried) {
          useSync.setState({ online: false });
          scheduleRetry();
          return;
        }
        authRetried = true;
        try {
          await getSession(true);
          continue;
        } catch {
          if (!useSync.getState().signedOut) scheduleRetry();
          return;
        }
      }
      if (failure === "server") {
        item.tries = (item.tries ?? 0) + 1;
        // Given up only when everything else goes well: a server in trouble is waited for.
        if (item.tries < MAX_SERVER_TRIES || !(await answers())) {
          persistItem(item);
          useSync.setState({ online: false });
          scheduleRetry();
          return;
        }
      }
      refrains = false;
      recordSync(failure === "gone" ? "conflict" : "rejected");
      if (failure === "gone") settle(item, "conflict");
      // The server refused this change for good: it is kept, and the page shows what there is.
      else {
        keepRefused(item, err);
        settle(item, "error", null, err);
      }
    }
    publish();
  }
}

/** The words of a change, to know it by. */
function wordsOf(op: Op): string {
  const row = op.kind === "insert" ? op.row : op.kind === "update" ? op.patch : {};
  const word = [...WORDS].map((column) => row[column]).find((value) => typeof value === "string");
  return typeof word === "string" ? word : "";
}
function keepRefused(item: QueuedOp, error: unknown): void {
  // A way to send notifications is no change of the owner's.
  if (item.op.kind === "insert" && item.op.table === "sp_push_subscriptions") return;
  const table = "table" in item.op ? item.op.table : opRowKeys(item.op)[0]?.split(":")[0];
  keep({
    id: item.id,
    kind: "refused",
    at: item.at,
    what: whatIs(table),
    words: wordsOf(item.op),
    why: (error as { message?: string } | null)?.message ?? "",
    item,
  });
}

interface LockManagerLike {
  request<T>(
    name: string,
    options: { ifAvailable: boolean },
    callback: (lock: unknown) => Promise<T>,
  ): Promise<T>;
}

/** Sends queued operations in order. Stops at the first failure that can heal and retries later. */
export async function flush(): Promise<void> {
  if (isDemo()) return;
  // Claim the flush synchronously: a second caller must not start while this one is still loading.
  if (flushing) return;
  flushing = true;
  try {
    const locks =
      typeof navigator === "undefined"
        ? undefined
        : (navigator as Navigator & { locks?: LockManagerLike }).locks;
    if (locks?.request) {
      const mine = await locks.request(LOCK_NAME, { ifAvailable: true }, async (lock) => {
        if (!lock) return false;
        await run();
        return true;
      });
      // Another tab is sending; it will take our operations too. Check back in case it closes.
      if (!mine && queue.length > 0) scheduleRetry(BUSY_RETRY_MS);
    } else {
      await run();
    }
  } finally {
    flushing = false;
    publish();
    // Anything queued while this flush was finishing gets its own pass.
    if (queue.length > 0 && !retryTimer && !useSync.getState().signedOut)
      setTimeout(() => void flush(), 0);
  }
}

if (channel) {
  channel.onmessage = (event: MessageEvent<Broadcast>) => {
    const msg = event.data;
    if (msg.t === "new") {
      if (!settledIds.has(msg.item.id) && !queue.some((q) => q.id === msg.item.id)) {
        queue.push(msg.item);
        sortQueue();
        replayWaiting();
        publish();
      }
      void flush();
      return;
    }
    if (settledIds.has(msg.item.id)) return;
    settledIds.add(msg.item.id);
    const mine = queue.some((q) => q.id === msg.item.id);
    queue = queue.filter((q) => q.id !== msg.item.id);
    publish();
    // Every tab shares the cache shape, so each applies the outcome to its own copy.
    // What was refused, or changed twice, is in the store that the tabs share.
    if (msg.outcome !== "ok") void loadKept();
    if (mine || msg.outcome === "ok") dispatch(msg.item, msg.outcome, msg.result, msg.error);
  };
}

/** Whether the server has just said that it can't: what else it answers does not make that untrue. */
export const isRefraining = (): boolean => refrains && queue.length > 0;

/** Tries at once, however long the next try was to wait. */
export function sendNow(): void {
  retryDelay = RETRY_FIRST_MS;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  void flush();
}

/** Wires connectivity events. Call once on app start. */
export function startOutbox(): () => void {
  if (isDemo()) return () => {};
  const onOnline = () => {
    useSync.setState({ online: true, signal: true });
    sendNow();
  };
  const onOffline = () => useSync.setState({ online: false, signal: false });
  const onVisible = () => {
    if (document.visibilityState === "visible") sendNow();
  };
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  document.addEventListener("visibilitychange", onVisible);
  if (navigator.onLine === false) onOffline();
  void loadOutbox().then(() => flush());
  return () => {
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

/** Test hook. */
export function resetOutbox(): void {
  queue = [];
  flushing = false;
  loaded = null;
  settledIds.clear();
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  retryDelay = RETRY_FIRST_MS;
  publish();
}
