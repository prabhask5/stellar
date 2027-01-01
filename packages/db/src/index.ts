import type { Database } from "./types.ts";

export type { Database, Json } from "./types.ts";
export {
  fullMigrationSql,
  LATEST_SCHEMA_VERSION,
  MIGRATIONS,
  type Migration,
  migrationSql,
  pendingMigrations,
} from "./migrations.ts";

type Tables = Database["public"]["Tables"];

export type TableName = keyof Tables;
export type Row<T extends TableName> = Tables[T]["Row"];
export type Insert<T extends TableName> = Tables[T]["Insert"];
export type Update<T extends TableName> = Tables[T]["Update"];

type GoalKind = "todo" | "progress";
type Narrow<T, N> = Omit<T, keyof N> & N;
/** The device behind the row's last change. The database fills it in, so a row made here has none yet. */
type By = { changed_by?: string | null };

// Domain row types: the generated rows with text-check columns narrowed to their
// unions, and without PostgREST computed columns (which `select *` never returns).
export type Settings = Narrow<
  Row<"sp_settings">,
  By & { week_start: 0 | 1; quality_tier: "auto" | "cinematic" | "balanced" | "minimal" }
>;
export type TaskList = Narrow<Row<"sp_task_lists">, By & { sort_order: number }>;
export type Task = Narrow<Row<"sp_tasks">, By & { sort_order: number }>;
export type GoalList = Narrow<Row<"sp_goal_lists">, By & { sort_order: number }>;
export type Goal = Narrow<
  Omit<Row<"sp_goals">, "sp_goal_progress">,
  By & { type: GoalKind; sort_order: number }
>;
export type Routine = Narrow<
  Row<"sp_routines">,
  By & { type: GoalKind; frequency: "daily" | "weekdays" | "interval"; sort_order: number }
>;
export type RoutineLog = Narrow<Row<"sp_routine_logs">, By>;
export type FocusSettings = Narrow<Row<"sp_focus_settings">, By>;
export type FocusState = Narrow<
  Row<"sp_focus_state">,
  By & {
    status: "idle" | "running" | "paused" | "awaiting";
    phase: "focus" | "short_break" | "long_break";
    last_completed_phase: "focus" | "short_break" | "long_break" | null;
  }
>;
export type FocusSession = Narrow<
  Row<"sp_focus_sessions">,
  { phase: "focus" | "short_break" | "long_break" }
>;
/** Which of the two block lists: blocked while you focus, or all the time. */
export type SiteList = "focus" | "nuclear";
export type BlockedSite = Narrow<Row<"sp_blocked_sites">, By & { list: SiteList }>;
export type Quote = Narrow<Row<"sp_quotes">, By>;
/** A date (optionally with a time) to count down to, in the owner's time zone. */
export type CountdownEvent = Narrow<Row<"sp_events">, By>;
export type Device = Narrow<Row<"sp_devices">, { kind: "web" | "pwa" | "extension" | "ios" }>;
export type PushSubscriptionRow = Row<"sp_push_subscriptions">;
export type AuthEvent = Row<"sp_auth_events">;

/** Tables published to Supabase Realtime. */
export const REALTIME_TABLES = [
  "sp_focus_state",
  "sp_focus_settings",
  "sp_blocked_sites",
  "sp_tasks",
  "sp_task_lists",
  "sp_goals",
  "sp_goal_lists",
  "sp_routines",
  "sp_routine_logs",
  "sp_events",
  "sp_settings",
  "sp_quotes",
  "sp_tombstones",
] as const satisfies readonly TableName[];

export type RealtimeTable = (typeof REALTIME_TABLES)[number];
