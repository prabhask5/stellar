import type { FocusSettings, FocusState, Goal, RoutineLog, Settings } from "@stellar/db";
import { addDays, todayIn } from "@stellar/shared";
import { noticed, originOf, type ScreenPoint } from "@stellar/universe/bus";
import type { QueryKey } from "@tanstack/react-query";
import {
  type Collections,
  type CollectionTable,
  type FocusCache,
  findRow,
  getRows,
  keys,
  patchRow,
  queryClient,
  removeRow,
  rowId,
  upsertRow,
} from "../cache";
import { isDemo } from "../demo";
import { keep, letGo, readKept, type Twice, whatIs } from "../kept";
import { MESSAGES, say } from "../messages";
import { configureOutbox, enqueue, hasPending, opRowKeys, type QueuedOp } from "../outbox";
import { pressed } from "../pressed";
import { readMeta, serverNow, setServerSkew } from "../session";
import { describeError, getSupabase } from "../supabase";

const ZONE_KEY = "sp-timezone";

/** Remembers the owner's zone so the next launch knows "today" before the settings arrive. */
export function rememberTimeZone(zone: string): void {
  if (isDemo()) return;
  try {
    localStorage.setItem(ZONE_KEY, zone);
  } catch {
    // storage unavailable: the fallback below is the device's zone
  }
}

/**
 * The zone to use while the settings are not loaded yet: the one this device saw
 * last, else the device's own. (UTC would put "today" on the wrong day for most of
 * the world for the first moments after launch, and a task added then would get it.)
 */
export function fallbackTimeZone(): string {
  try {
    const saved = localStorage.getItem(ZONE_KEY);
    if (saved) return saved;
  } catch {
    // ignored
  }
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** True once the owner's time zone is known: from the settings, or remembered from an earlier launch. */
export function zoneKnown(): boolean {
  if (queryClient.getQueryData<Settings>(keys.settings)) return true;
  try {
    return localStorage.getItem(ZONE_KEY) !== null;
  } catch {
    return false;
  }
}

/** Resolves when the settings have loaded (or after a few seconds if they cannot be). */
export function whenZoneKnown(timeoutMs = 4000): Promise<void> {
  if (zoneKnown()) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    const unsubscribe = queryClient.getQueryCache().subscribe(() => {
      if (queryClient.getQueryData<Settings>(keys.settings)) done();
    });
  });
}

function ownerTimeZone(): string {
  return queryClient.getQueryData<Settings>(keys.settings)?.timezone ?? fallbackTimeZone();
}

/** Today in the owner's time zone, by the server-corrected clock. */
export function currentToday(): string {
  return todayIn(ownerTimeZone(), serverNow());
}

export function nowIso(): string {
  return new Date(serverNow()).toISOString();
}

export function newId(): string {
  return crypto.randomUUID();
}

/** The owner's id for optimistic rows. Empty until the session is known; the server always sets the real value. */
export function currentUserId(): string {
  return readMeta()?.userId ?? "";
}

function check<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw Object.assign(new Error(res.error.message), res.error);
  return res.data as T;
}

const PAGE = 1000;
const LOG_DAYS = 400;

interface Pageable {
  order(column: string, opts?: { ascending?: boolean }): Pageable;
  range(
    from: number,
    to: number,
  ): PromiseLike<{
    data: unknown[] | null;
    error: { message: string } | null;
    count?: number | null;
  }>;
}

/** Told of each page of a table as it comes: how many rows are here, and how many there are. */
export type OnRows = (here: number, all: number) => void;
/** Asks how many there are, and for none of them. */
const COUNT: OnRows = () => {};

/**
 * Reads every row of a query. PostgREST caps a response (1,000 rows on a stock
 * Supabase), so one request would silently cut a long list short, in no particular
 * order. Pages are read in a stable order until a short one comes back.
 */
async function fetchAll<T>(query: unknown, orderBy: string[], onRows?: OnRows): Promise<T[]> {
  if (onRows === COUNT) {
    const res = await (query as PromiseLike<Awaited<ReturnType<Pageable["range"]>>>);
    check(res);
    return { length: res.count ?? 0 } as T[];
  }
  const max = 50_000;
  const out: T[] = [];
  for (let from = 0; from < max; from += PAGE) {
    let q = query as Pageable;
    for (const column of orderBy) q = q.order(column, { ascending: true });
    const res = await q.range(from, from + PAGE - 1);
    const rows = check(res) as T[];
    out.push(...rows);
    onRows?.(out.length, res.count ?? out.length);
    if (rows.length < PAGE) break;
  }
  return out;
}

/** Loads one collection. Windows keep the payload small without hiding anything recent. */
export async function fetchCollection<T extends CollectionTable>(
  table: T,
  onRows?: OnRows,
): Promise<Collections[T][]> {
  const db = await getSupabase();
  // Counted only for whoever wants to know how far it is.
  const how = onRows ? ({ count: "exact", head: onRows === COUNT } as const) : undefined;
  type Rows = Collections[T][];
  switch (table) {
    case "sp_tasks": {
      const since = new Date(serverNow() - 90 * 86_400_000).toISOString();
      return fetchAll<Collections[T]>(
        db
          .from("sp_tasks")
          .select("*", how)
          .is("deleted_at", null)
          .or(`completed.eq.false,completed_at.gte.${since}`),
        ["id"],
        onRows,
      );
    }
    case "sp_task_lists":
      return fetchAll(
        db.from("sp_task_lists").select("*", how).is("deleted_at", null),
        ["id"],
        onRows,
      );
    case "sp_goal_lists":
      return fetchAll(
        db.from("sp_goal_lists").select("*", how).is("deleted_at", null),
        ["id"],
        onRows,
      );
    case "sp_goals":
      return fetchAll(db.from("sp_goals").select("*", how).is("deleted_at", null), ["id"], onRows);
    case "sp_routines":
      return fetchAll(db.from("sp_routines").select("*", how), ["id"], onRows);
    case "sp_routine_logs": {
      const from = logsSince(currentToday());
      return fetchAll(
        db.from("sp_routine_logs").select("*", how).gte("date", from),
        ["routine_id", "date"],
        onRows,
      );
    }
    case "sp_block_lists":
      return fetchAll(
        db.from("sp_block_lists").select("*", how).is("deleted_at", null),
        ["id"],
        onRows,
      );
    case "sp_block_list_sites":
      return fetchAll(db.from("sp_block_list_sites").select("*", how), ["id"], onRows);
    case "sp_quotes":
      return fetchAll(db.from("sp_quotes").select("*", how), ["id"], onRows);
    case "sp_events":
      return fetchAll(db.from("sp_events").select("*", how), ["id"], onRows);
    case "sp_focus_sessions": {
      const since = new Date(serverNow() - 40 * 86_400_000).toISOString();
      const rows = await fetchAll<Collections["sp_focus_sessions"]>(
        db.from("sp_focus_sessions").select("*", how).gte("ended_at", since),
        ["id"],
        onRows,
      );
      rows.sort((x, y) => (x.ended_at < y.ended_at ? 1 : x.ended_at > y.ended_at ? -1 : 0));
      return rows as Rows;
    }
    default:
      throw new Error(`Unknown collection: ${String(table)}`);
  }
}

/** Days of routines from before the window that is kept here, for a month that is looked at. */
export async function logsBetween(from: string, to: string): Promise<RoutineLog[]> {
  if (isDemo()) return [];
  const db = await getSupabase();
  return fetchAll<RoutineLog>(
    db.from("sp_routine_logs").select("*").gte("date", from).lte("date", to),
    ["routine_id", "date"],
  );
}

/** Tasks that were completed before the window that is kept here, for the days that are looked at. */
export async function completedBetween(
  from: string,
  to: string,
): Promise<Collections["sp_tasks"][]> {
  if (isDemo()) return [];
  const db = await getSupabase();
  return fetchAll<Collections["sp_tasks"]>(
    db
      .from("sp_tasks")
      .select("*")
      .is("deleted_at", null)
      .is("list_id", null)
      .eq("completed", true)
      .gte("due_date", from)
      .lte("due_date", to),
    ["id"],
  );
}

/** From this day on every day of every routine is kept here. */
export const logsSince = (today: string): string => addDays(today, -LOG_DAYS);
/** The days before that on which these routines were done, for a streak that is longer. */
export async function doneBefore(routines: string[], day: string) {
  if (isDemo()) return [];
  const db = await getSupabase();
  return fetchAll<Pick<RoutineLog, "routine_id" | "date">>(
    db
      .from("sp_routine_logs")
      .select("routine_id, date")
      .in("routine_id", routines)
      .eq("completed", true)
      .lt("date", day),
    ["routine_id", "date"],
  );
}

const stamp = (row: unknown): number => {
  const t = Date.parse(String((row as { updated_at?: string | null }).updated_at ?? ""));
  return Number.isFinite(t) ? t : 0;
};

/** Tables whose next load must take the server's rows as they are (after a rejected or lost change). */
const takeServer = new Set<string>();

/** Demo mode: what is in memory is the data; what is not comes from the stand-in for the server. */
export async function fromDemo<T>(key: QueryKey): Promise<T> {
  return (
    queryClient.getQueryData<T>(key) ??
    ((await import("../demo-server")).sampleOf(key) as Promise<T>)
  );
}

/**
 * Loads a collection without undoing what the user just did. A plain refetch
 * would replace the cached list with the server's, which does not yet contain
 * changes still waiting in the outbox, and a request that began before a change
 * was saved comes back older than the cache. So, row by row:
 *  - a row with queued changes keeps its cached (optimistic) state;
 *  - otherwise the newer of the two versions wins;
 *  - a cached row missing from the server is kept only if it was written after
 *    this request started.
 */
export async function loadCollection<T extends CollectionTable>(
  table: T,
  onRows?: OnRows,
): Promise<Collections[T][]> {
  if (isDemo()) return fromDemo(keys.table(table));
  const startedAt = serverNow();
  const fetched = await fetchCollection(table, onRows);
  const cached = queryClient.getQueryData<Collections[T][]>(keys.table(table));
  if (!cached) return fetched;
  const authoritative = takeServer.delete(table);
  const id = (row: Collections[T]) => rowId(table, row as Record<string, unknown>);
  const cachedById = new Map(cached.map((r) => [id(r), r]));
  const merged: Collections[T][] = [];
  const seen = new Set<string>();
  for (const row of fetched) {
    const key = id(row);
    seen.add(key);
    const mine = cachedById.get(key);
    if (hasPending(`${table}:${key}`)) {
      // Pending and still in the cache: keep our version. Pending and gone: we deleted it.
      if (mine) merged.push(mine);
      continue;
    }
    merged.push(!authoritative && mine && stamp(mine) > stamp(row) ? mine : row);
  }
  for (const row of cached) {
    const key = id(row);
    if (seen.has(key)) continue;
    if (hasPending(`${table}:${key}`) || (!authoritative && stamp(row) >= startedAt))
      merged.push(row);
  }
  return merged;
}

export const TABLES: readonly CollectionTable[] = [
  "sp_tasks",
  "sp_task_lists",
  "sp_goals",
  "sp_goal_lists",
  "sp_routines",
  "sp_routine_logs",
  "sp_events",
  "sp_quotes",
  "sp_focus_sessions",
  "sp_block_lists",
  "sp_block_list_sites",
];

/** Has a collection in the cache, from the cache if it is fresh. */
export const fetchTable = (table: CollectionTable, onRows?: OnRows): Promise<unknown> =>
  queryClient.fetchQuery({
    queryKey: keys.table(table),
    queryFn: () => loadCollection(table, onRows),
    staleTime: 5 * 60_000,
  });

/** How many rows of a table there are to come. */
export async function countOf(table: CollectionTable): Promise<number> {
  if (isDemo()) return (await import("../demo-server")).countOf(keys.table(table));
  return (await fetchCollection(table, COUNT)).length;
}

/** Reloads a collection and takes the server's rows as they are. */
export function reloadFromServer(table: CollectionTable): void {
  takeServer.add(table);
  void queryClient.invalidateQueries({ queryKey: keys.table(table) });
}

export async function fetchSettings(): Promise<Settings> {
  if (isDemo()) return fromDemo(keys.settings);
  const db = await getSupabase();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const boot = check(await db.rpc("sp_bootstrap", { p_timezone: zone })) as unknown as {
    settings: Settings;
    focus_settings: FocusSettings;
    focus_state: FocusState;
    server_time: string;
  };
  setServerSkew(boot.server_time);
  // Bootstrap returns the timer too; seed it so Focus opens instantly.
  if (!queryClient.getQueryData(keys.focus)) {
    queryClient.setQueryData<FocusCache>(keys.focus, {
      state: boot.focus_state,
      settings: boot.focus_settings,
    });
  }
  const mine = queryClient.getQueryData<Settings>(keys.settings);
  const authoritative = takeServer.delete("sp_settings");
  // Asked before a choice was saved, the answer is older than the choice.
  const settings =
    mine && (hasPending("sp_settings") || (!authoritative && stamp(mine) > stamp(boot.settings)))
      ? mine
      : boot.settings;
  rememberTimeZone(settings.timezone);
  return settings;
}

export async function fetchFocus(): Promise<FocusCache> {
  if (isDemo()) return fromDemo(keys.focus);
  const db = await getSupabase();
  const startedAt = Date.now();
  const res = check(await db.rpc("sp_focus_get")) as unknown as {
    state: FocusState;
    settings: FocusSettings;
    server_time: string;
  };
  setServerSkew(res.server_time, (startedAt + Date.now()) / 2);
  const cached = queryClient.getQueryData<FocusCache>(keys.focus);
  const authoritative = takeServer.delete("sp_focus_state");
  if (!cached) return { state: res.state, settings: res.settings };
  // As with the collections: asked before a press was saved, the answer is older than the press.
  const { state, settings } = cached;
  const mine =
    hasPending("sp_focus_state") ||
    (!authoritative && Number(state.version) > Number(res.state.version));
  const chosen =
    hasPending("sp_focus_settings") || (!authoritative && stamp(settings) > stamp(res.settings));
  return { state: mine ? state : res.state, settings: chosen ? settings : res.settings };
}

/** Reads the timer again and takes the server's as it is. */
function reloadFocus(): void {
  takeServer.add("sp_focus_state");
  void queryClient.invalidateQueries({ queryKey: keys.focus });
}

// ── optimistic writes ───────────────────────────────────────────────────────

/** The control that was pressed for what is happening now, for a light to rise from. */
export const touched = (): ScreenPoint | undefined => originOf(pressed());

/** Adds a row locally and queues the insert. The row carries a client-generated id. */
export function insertRow<T extends CollectionTable>(
  table: T,
  row: Collections[T],
  send: Record<string, unknown>,
): void {
  upsertRow(table, row);
  enqueue({ kind: "insert", table, row: send });
  noticed(rowId(table, row as Record<string, unknown>), touched());
}

/** A change with what it changed, and on which version of the row: see `merge` in outbox.ts. */
export function changed(before: object, patch: object) {
  const row = before as Record<string, unknown>;
  return {
    patch: patch as Record<string, unknown>,
    was: Object.fromEntries(Object.keys(patch).map((column) => [column, row[column] ?? null])),
    base: typeof row.updated_at === "string" ? row.updated_at : undefined,
  };
}

/** Patches a row locally and queues the update. Returns the row as it was, for Undo. */
export function updateRow<T extends CollectionTable>(
  table: T,
  id: string,
  patch: Partial<Collections[T]>,
): Collections[T] | null {
  const before = patchRow(table, id, { ...patch, updated_at: nowIso() } as Partial<Collections[T]>);
  if (!before) return null;
  enqueue({ kind: "update", table, id, ...changed(before, patch) });
  noticed(id, touched());
  return before;
}

/** Soft delete: the row leaves the cache now and is purged server-side after 30 days. */
export function softDeleteRow<T extends CollectionTable>(
  table: T,
  id: string,
): Collections[T] | null {
  const removed = removeRow(table, id);
  if (!removed) return null;
  enqueue({ kind: "update", table, id, ...changed(removed, { deleted_at: nowIso() }) });
  noticed(id, touched());
  return removed;
}

/** Undo for softDeleteRow. */
export function restoreRow<T extends CollectionTable>(table: T, row: Collections[T]): void {
  upsertRow(table, { ...row, deleted_at: null } as Collections[T]);
  const id = rowId(table, row as Record<string, unknown>);
  enqueue({ kind: "update", table, id, patch: { deleted_at: null } });
  noticed(id, touched());
}

export function hardDeleteRow<T extends CollectionTable>(
  table: T,
  id: string,
): Collections[T] | null {
  const removed = removeRow(table, id);
  if (!removed) return null;
  enqueue({ kind: "delete", table, id });
  noticed(id, touched());
  return removed;
}

// ── outbox results ──────────────────────────────────────────────────────────

function isRow(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function applyTimerResult(result: unknown): void {
  if (!isRow(result) || !isRow(result.state)) return;
  if (typeof result.server_time === "string") setServerSkew(result.server_time);
  const state = result.state as unknown as FocusState;
  queryClient.setQueryData<FocusCache>(keys.focus, (prev) =>
    prev && !hasPending("sp_focus_state") && Number(state.version) >= Number(prev.state.version)
      ? { ...prev, state }
      : prev,
  );
  if (result.ok === false) reloadFocus();
  if (result.session) {
    void queryClient.invalidateQueries({ queryKey: keys.table("sp_focus_sessions") });
  }
}

function onSuccess(item: QueuedOp, result: unknown): void {
  const { op } = item;
  switch (op.kind) {
    case "insert":
    case "update": {
      if (op.table === "sp_push_subscriptions") return;
      // Take the server's version of the row (computed columns) unless newer local edits are still queued.
      if (isRow(result) && !hasPending(`${op.table}:${String(result.id)}`)) {
        upsertRow(op.table, result as unknown as Collections[typeof op.table]);
      }
      return;
    }
    case "log": {
      if (isRow(result) && !hasPending(`sp_routine_logs:${op.routine_id}:${op.date}`)) {
        upsertRow("sp_routine_logs", result as unknown as RoutineLog);
      }
      return;
    }
    case "update_singleton": {
      if (!isRow(result) || hasPending(op.table)) return;
      if (op.table === "sp_settings") queryClient.setQueryData(keys.settings, result);
      else {
        queryClient.setQueryData<FocusCache>(keys.focus, (prev) =>
          prev ? { ...prev, settings: result as unknown as FocusSettings } : prev,
        );
      }
      return;
    }
    case "timer":
      applyTimerResult(result);
      return;
    case "rpc": {
      // sp_goal_increment answers with the goal as the server now has it.
      if (op.fn === "sp_goal_increment" && isRow(result) && typeof result.id === "string") {
        if (!hasPending(`sp_goals:${result.id}`)) upsertRow("sp_goals", result as unknown as Goal);
      }
      return;
    }
    default:
      return;
  }
}

/** Reloads the truth for everything an operation may have touched. */
function refreshAfter(op: QueuedOp["op"]): void {
  if (op.kind === "insert" || op.kind === "update" || op.kind === "delete") {
    if (op.table === "sp_push_subscriptions") return;
    reloadFromServer(op.table);
    // Changes to a parent reach its children too (cascades, rewrites).
    if (op.table === "sp_task_lists") reloadFromServer("sp_tasks");
    if (op.table === "sp_goal_lists") reloadFromServer("sp_goals");
    if (op.table === "sp_routines") reloadFromServer("sp_routine_logs");
    if (op.table === "sp_block_lists") {
      reloadFromServer("sp_block_list_sites");
      reloadFocus();
    }
  } else if (op.kind === "log") {
    reloadFromServer("sp_routine_logs");
    reloadFromServer("sp_routines");
  } else if (op.kind === "update_singleton") {
    if (op.table === "sp_settings") {
      takeServer.add("sp_settings");
      void queryClient.invalidateQueries({ queryKey: keys.settings });
    } else reloadFocus();
  } else if (op.kind === "timer") {
    reloadFocus();
  } else {
    const tables = new Set((op.rowKeys ?? []).map((k) => k.split(":")[0] as CollectionTable));
    if (tables.size === 0) void queryClient.invalidateQueries();
    for (const t of tables) reloadFromServer(t);
  }
}

function onError(item: QueuedOp, error: unknown): void {
  console.warn("[sync] change refused", item.op.kind, describeError(error));
  const table = "table" in item.op ? item.op.table : opRowKeys(item.op)[0]?.split(":")[0];
  if (table !== "sp_push_subscriptions") sayKept("refused", whatIs(table));
  refreshAfter(item.op);
}

/** The page where everything stands that was kept. */
let lookAtKept = (): void => {};
export const onLook = (look: () => void): void => void (lookAtKept = look);

/** Something was kept here, and where to look at it. */
export function sayKept(why: "both" | "refused", what = ""): void {
  const look = () => lookAtKept();
  say(why === "both" ? MESSAGES.both(look) : MESSAGES.refused(what, look));
}

/** The same words were changed on another device: neither is lost. */
function onTwice(item: QueuedOp, found: Twice[]): void {
  for (const each of found) {
    // Written over by the owner since, on this very device: of those words the last ones count.
    for (const old of readKept())
      if (
        old.kind === "twice" &&
        old.mine &&
        old.row === each.row &&
        old.column === each.column &&
        item.op.kind === "update" &&
        old.other === item.op.was?.[each.column]
      )
        letGo(old.id);
    keep(each);
  }
  sayKept("both");
}

/** A newer change from another device won, or the row is gone: show what is really there. */
function onConflict(item: QueuedOp): void {
  refreshAfter(item.op);
}

/** The owner has written over words that came from another device while they wrote. */
export function wroteOver(
  table: CollectionTable,
  row: string,
  column: string,
  mine: unknown,
  theirs: unknown,
): void {
  keep({
    id: `${newId()}:${column}`,
    kind: "twice",
    at: serverNow(),
    what: whatIs(table),
    table,
    row,
    column,
    stands: String(mine ?? ""),
    other: String(theirs ?? ""),
    mine: false,
  });
  sayKept("both");
}

/** `sp_routine_logs:<routine>:<date>`: the table, and which of its rows. */
const split = (key: string): [table: CollectionTable, id: string] => {
  const at = key.indexOf(":");
  return [key.slice(0, at) as CollectionTable, key.slice(at + 1)];
};
function snapshot(rowKeys: string[]): Record<string, unknown> {
  const focus = queryClient.getQueryData<FocusCache>(keys.focus);
  return Object.fromEntries(
    rowKeys.map((key) => {
      if (key === "sp_settings") return [key, queryClient.getQueryData(keys.settings) ?? null];
      if (key === "sp_focus_state") return [key, focus?.state ?? null];
      if (key === "sp_focus_settings") return [key, focus?.settings ?? null];
      return [key, findRow(...split(key))];
    }),
  );
}
/** What was never loaded stays so: it is asked for, and put together with what waits, as ever. */
function replay(rows: Record<string, unknown>): void {
  for (const [key, row] of Object.entries(rows)) {
    if (key === "sp_settings") {
      if (row && queryClient.getQueryData(keys.settings))
        queryClient.setQueryData(keys.settings, row);
    } else if (key === "sp_focus_state" || key === "sp_focus_settings") {
      const part = key === "sp_focus_state" ? "state" : "settings";
      if (row)
        queryClient.setQueryData<FocusCache>(
          keys.focus,
          (prev) => prev && { ...prev, [part]: row },
        );
    } else {
      const [table, id] = split(key);
      if (queryClient.getQueryData(keys.table(table)) === undefined) continue;
      if (row) upsertRow(table, row as Collections[CollectionTable]);
      else removeRow(table, id);
    }
  }
}

const onStays = (row: Record<string, unknown>): void => {
  if (row.name) say(MESSAGES.stays(String(row.name)));
};

configureOutbox({ onSuccess, onError, onConflict, onTwice, onStays, snapshot, replay });

export { getRows };
