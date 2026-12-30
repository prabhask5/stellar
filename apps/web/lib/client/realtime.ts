import { isDemo } from "./demo";
import {
  REALTIME_TABLES,
  type FocusSettings,
  type FocusState,
  type RealtimeTable,
  type Settings,
} from "@stellar/db";
import type { RealtimeChannel, RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import {
  type Collections,
  type CollectionTable,
  type FocusCache,
  findRow,
  keys,
  queryClient,
  removeRow,
  rowId,
  upsertRow,
} from "./cache";
import { recordRealtimeEvent, recordRealtimeStatus } from "./diagnostics";
import { rememberTimeZone } from "./data/core";
import { withLight } from "./light";
import { MESSAGES, say } from "./messages";
import { isBusy, markElsewhere } from "./steady";
import { hasPending } from "./outbox";
import { type Present, presentDevices } from "../presence";
import { readMeta, type SessionMeta } from "./session";
import { type Db, getSupabase } from "./supabase";
import { useSync } from "./sync-store";

type Row = Record<string, unknown>;

const HARD_DELETE_TABLES: readonly RealtimeTable[] = [
  "sp_routines",
  "sp_routine_logs",
  "sp_block_list_sites",
  "sp_quotes",
  "sp_events",
];

function applyFocusState(row: Row): void {
  if (hasPending("sp_focus_state")) return;
  const next = row as unknown as FocusState;
  const prev = queryClient.getQueryData<FocusCache>(keys.focus);
  if (!prev) {
    void queryClient.invalidateQueries({ queryKey: keys.focus });
    return;
  }
  if (Number(next.version) < Number(prev.state.version)) return;
  const phaseEnded =
    next.last_completed_at !== prev.state.last_completed_at || next.status === "idle";
  queryClient.setQueryData<FocusCache>(keys.focus, { ...prev, state: next });
  if (phaseEnded || Number(next.version) !== Number(prev.state.version)) {
    void queryClient.invalidateQueries({ queryKey: keys.table("sp_focus_sessions") });
    void queryClient.invalidateQueries({ queryKey: ["focus_stats"] });
  }
}

function applyChange(table: RealtimeTable, payload: RealtimePostgresChangesPayload<Row>): void {
  recordRealtimeEvent(table);
  if (table === "sp_focus_state") {
    if (payload.eventType !== "DELETE") applyFocusState(payload.new);
    return;
  }
  if (table === "sp_focus_settings") {
    if (payload.eventType === "DELETE" || hasPending("sp_focus_settings")) return;
    queryClient.setQueryData<FocusCache>(keys.focus, (prev) =>
      prev ? { ...prev, settings: payload.new as unknown as FocusSettings } : prev,
    );
    withLight((light) => light.elsewhere(payload.new.changed_by, "focus-settings"));
    return;
  }

  // Who deleted a row for good. The row itself is taken away by its own change.
  if (table === "sp_tombstones") {
    if (payload.eventType !== "INSERT") return;
    const { changed_by, row_id } = payload.new;
    withLight((light) => light.elsewhere(changed_by, String(row_id)));
    return;
  }

  if (table === "sp_settings") {
    if (payload.eventType !== "DELETE") applySettings(payload.new);
    return;
  }

  const collection = table as CollectionTable;
  if (payload.eventType !== "DELETE") return applyRow(collection, payload.new);
  const old = payload.old as Row;
  const id =
    collection === "sp_routine_logs"
      ? `${String(old.routine_id)}:${String(old.date)}`
      : String(old.id ?? "");
  if (id && !id.startsWith("undefined")) applyGone(collection, id);
}

function applySettings(row: Row): void {
  if (hasPending("sp_settings")) return;
  const next = row as unknown as Settings;
  queryClient.setQueryData<Settings>(keys.settings, (prev) => (prev ? next : prev));
  rememberTimeZone(next.timezone);
  withLight((light) => light.elsewhere(next.changed_by, "settings"));
}

function applyGone(collection: CollectionTable, id: string): void {
  // A change of ours to it is still on its way: whether it lives is for the server to say then.
  if (hasPending(`${collection}:${id}`)) return;
  markElsewhere();
  removeRow(collection, id);
  if (collection === "sp_routines") {
    // Its logs were cascade-deleted with it.
    queryClient.setQueryData<Collections["sp_routine_logs"][]>(
      keys.table("sp_routine_logs"),
      (rows) => (rows ?? []).filter((l) => l.routine_id !== id),
    );
  }
}

function applyRow(collection: CollectionTable, row: Row): void {
  if (!wanted(collection, row)) return;
  // An app with an API token is not in this channel: what it changes is how it is first heard of.
  if (typeof row.changed_by === "string") meet([row.changed_by]);
  const before = findRow(collection, rowId(collection, row)) as Row | null;
  // Looked at again when it is applied: a light may fly for most of a second first.
  const apply = () => {
    if (!wanted(collection, row)) return;
    markElsewhere();
    upsertRow(collection, row as unknown as Collections[typeof collection]);
    if (mineIs(row.changed_by) || !isBusy()) return;
    const key = `${FLIP[collection] ?? "list"}:${rowId(collection, row)}`;
    setTimeout(() => outOfSight(key), 80);
  };
  let played = false;
  withLight((light) => (played = light.fromAfar(collection, before, row, apply)));
  if (!played) apply();
}

/** What a row of a table is called on the page (`data-flip`). Every kind of list is a `list:`. */
const FLIP: Partial<Record<CollectionTable, string>> = {
  sp_tasks: "task",
  sp_goals: "goal",
  sp_routines: "routine",
};
const mineIs = (device: unknown): boolean => device === readMeta()?.deviceId;

/** It is on this page, and further away than one can see: it is said, and nothing moves. */
export function outOfSight(key: string): void {
  const row = document.querySelector<HTMLElement>(`main [data-flip="${CSS.escape(key)}"]`);
  const r = row?.getBoundingClientRect();
  if (!row || !r || r.height === 0 || (r.bottom > 60 && r.top < window.innerHeight - 90)) return;
  say(
    MESSAGES.more(() => {
      row.scrollIntoView({ block: "center", behavior: "smooth" });
      setTimeout(() => withLight((light) => light.glow(row)), 500);
    }),
  );
}

/** A device this one has never heard of: the list of stars is out of date. */
function meet(ids: readonly string[]): void {
  const known = queryClient.getQueryData<{ data: { id: string }[] }>(keys.devices)?.data;
  if (known && ids.some((id) => /^[0-9a-f-]{36}$/.test(id) && !known.some((d) => d.id === id)))
    void queryClient.invalidateQueries({ queryKey: keys.devices });
}

/** Whether a row from the server belongs in the cache as it is now. */
function wanted(collection: CollectionTable, row: Row): boolean {
  const id = rowId(collection, row);
  // While a local edit to this row is still queued, the cache already shows the newer intent.
  if (hasPending(`${collection}:${id}`)) return false;
  // A table that has never been loaded is fetched whole when it is first shown; one
  // row from here would look like the complete, fresh list.
  if (queryClient.getQueryData(keys.table(collection)) === undefined) return false;
  // Events can arrive late and out of order: never let an older version replace a newer one.
  const cached = findRow(collection, id) as { updated_at?: string | null } | null;
  const incoming = Date.parse(String(row.updated_at ?? ""));
  const current = Date.parse(String(cached?.updated_at ?? ""));
  // Heard twice: by the live updates, and by asking what is new.
  if (cached && row.updated_at === cached.updated_at && row.updated_at) return false;
  return !(cached && Number.isFinite(incoming) && Number.isFinite(current) && incoming < current);
}

let channel: RealtimeChannel | null = null;
let hadConnection = false;

/**
 * One channel for everything: row changes for every published table,
 * filtered to the owner, plus presence so the app can say how many devices
 * are in sync. After a reconnect every query is refreshed to catch up.
 */
export function startRealtime(deviceKind: "web" | "pwa" = "web"): () => void {
  const meta = readMeta();
  if (isDemo() || !meta || channel || starting) return () => {};
  let cancelled = false;
  let stop = () => {};
  starting = true;
  void getSupabase()
    .then((db) => {
      if (!cancelled) stop = subscribe(db, meta, deviceKind);
    })
    .catch(() => undefined)
    .finally(() => {
      starting = false;
    });
  return () => {
    cancelled = true;
    stop();
  };
}

let starting = false;

function subscribe(db: Db, meta: SessionMeta, deviceKind: "web" | "pwa"): () => void {
  if (channel) return () => {};
  const presenceKey = `${deviceKind}:${meta.deviceId ?? crypto.randomUUID()}:${Math.random().toString(36).slice(2, 8)}`;
  let ch = db.channel(`sp:${meta.userId}`, { config: { presence: { key: presenceKey } } });

  for (const table of REALTIME_TABLES) {
    ch = ch.on<Row>(
      "postgres_changes",
      { event: "*", schema: "public", table, filter: `user_id=eq.${meta.userId}` },
      (payload) => applyChange(table, payload),
    );
  }
  // Delete events cannot be filtered by column, so listen for them separately on tables that hard-delete.
  for (const table of HARD_DELETE_TABLES) {
    ch = ch.on<Row>("postgres_changes", { event: "DELETE", schema: "public", table }, (payload) =>
      applyChange(table, payload),
    );
  }

  const countDevices = () => {
    const metas = Object.values(ch.presenceState<Present>()).flat();
    const here = [...new Set(metas.flatMap((meta) => presentDevices(meta)))].sort();
    useSync.setState((s) => ({
      devices: Math.max(1, here.length),
      here: here.join() === s.here.join() ? s.here : here,
    }));
    meet(here);
  };
  ch = ch.on("presence", { event: "sync" }, countDevices);

  useSync.setState({ realtime: "connecting" });
  let cancelled = false;
  // The join must carry the owner's access token (RLS decides what is streamed), so hand it
  // to the socket before subscribing; otherwise the channel would join with the anon key.
  void db.realtime
    .setAuth()
    .catch(() => {})
    .then(() => {
      if (cancelled) return;
      ch.subscribe((status) => {
        if (status === "SUBSCRIBED") {
          useSync.setState({ realtime: "connected", online: true });
          recordRealtimeStatus(true);
          void ch.track({
            device: `${deviceKind}:${meta.deviceId ?? presenceKey}`,
            kind: deviceKind,
            at: Date.now(),
          });
          if (hadConnection) void queryClient.invalidateQueries();
          hadConnection = true;
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          useSync.setState({ realtime: "disconnected", devices: 1, here: [] });
          recordRealtimeStatus(false);
        }
      });
    });
  channel = ch;

  return () => {
    cancelled = true;
    void db.removeChannel(ch);
    if (channel === ch) channel = null;
    useSync.setState({ realtime: "idle", devices: 1, here: [] });
  };
}

// ── asking what is new ──────────────────────────────────────────────────────

interface Synced {
  server_time: string;
  reset: boolean;
  settings: Row | null;
  focus: { state: Row | null; settings: Row | null };
  tables: Record<string, { data: Row[]; deleted_ids: string[] }>;
}
/** Up to when everything is known here. Null: all of it was just asked for anew, or never. */
let known: string | null = null;

/** Everything on this device is being read again: from now on only what is newer is asked for. */
export const knownFrom = (at: number): void => void (known = new Date(at).toISOString());

/**
 * Asks what has changed since the last time, and applies it as if it had been heard live. The
 * safety net under the live updates (see `startNet`): one request, and most of them bring nothing.
 */
export async function catchUp(): Promise<void> {
  if (isDemo() || !known) return;
  const db = await getSupabase();
  const { data, error, status } = await db.rpc("sp_sync", { p_since: known });
  if (error) throw Object.assign(new Error(error.message), { status, code: error.code });
  const news = data as unknown as Synced;
  if (news.reset) {
    knownFrom(Date.parse(news.server_time));
    return void queryClient.invalidateQueries();
  }
  known = news.server_time;
  const user_id = readMeta()?.userId;
  for (const [name, { data: rows, deleted_ids }] of Object.entries(news.tables)) {
    const table = `sp_${name}` as CollectionTable;
    for (const row of rows) applyRow(table, { ...row, user_id });
    // One that was thrown away and brought back is there, whatever is said of it.
    const there = new Set(rows.map((row) => rowId(table, row)));
    for (const id of deleted_ids) if (!there.has(id) && findRow(table, id)) applyGone(table, id);
  }
  const settings = queryClient.getQueryData<Settings>(keys.settings);
  if (news.settings && settings && news.settings.updated_at !== settings.updated_at)
    applySettings({ ...news.settings, user_id });
  if (news.focus.settings && !hasPending("sp_focus_settings")) {
    const next = { ...news.focus.settings, user_id } as unknown as FocusSettings;
    queryClient.setQueryData<FocusCache>(keys.focus, (prev) =>
      prev && prev.settings.updated_at !== next.updated_at ? { ...prev, settings: next } : prev,
    );
  }
  if (news.focus.state) applyFocusState({ ...news.focus.state, user_id });
}
