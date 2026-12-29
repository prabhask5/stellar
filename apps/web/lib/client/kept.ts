import { del, entries, set, type UseStore } from "idb-keyval";
import type { CollectionTable } from "./cache";
import type { QueuedOp } from "./outbox";
import { useSync } from "./sync-store";

/**
 * What the owner wrote and the server does not have: changes it refused, and words that were
 * changed on two devices at once. Nothing of it is thrown away until the owner says so
 * (Settings, "Kept here"). It is stored beside the outbox, and shared by every tab.
 */
export interface Refused {
  id: string;
  kind: "refused";
  at: number;
  /** "A task". */
  what: string;
  /** The words of it, if there are any. */
  words: string;
  /** Why the server did not take it. */
  why: string;
  item: QueuedOp;
}
export interface Twice {
  id: string;
  kind: "twice";
  at: number;
  what: string;
  table: CollectionTable;
  row: string;
  column: string;
  /** What stands in the planner now, and what was written on the other device. */
  stands: string;
  other: string;
  /** Whose words those other ones are. */
  mine: boolean;
}
export type Kept = Refused | Twice;

const PREFIX = "kept:";
let all: Kept[] = [];
let db: UseStore | null = null;
const listeners = new Set<() => void>();

function publish(): void {
  useSync.setState({
    refused: all.filter((k) => k.kind === "refused").length,
    twice: all.filter((k) => k.kind === "twice").length,
  });
  for (const listener of listeners) listener();
}
export const readKept = (): readonly Kept[] => all;
export const onKept = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Reads what an earlier session, or another tab, has kept. */
export async function loadKept(store: UseStore | null = db): Promise<void> {
  db = store;
  if (!store) return;
  const found = await entries<string, Kept>(store).catch(() => []);
  all = found
    .filter(([key]) => typeof key === "string" && key.startsWith(PREFIX))
    .map(([, value]) => value)
    .sort((a, b) => b.at - a.at);
  publish();
}
export function keep(item: Kept): void {
  all = [item, ...all.filter((k) => k.id !== item.id)];
  publish();
  if (db) void set(PREFIX + item.id, item, db).catch(() => {});
}
export function letGo(id: string): void {
  all = all.filter((k) => k.id !== id);
  publish();
  if (db) void del(PREFIX + id, db).catch(() => {});
}

const WHAT: Record<string, string> = {
  sp_tasks: "A task",
  sp_task_lists: "A task list",
  sp_goals: "A goal",
  sp_goal_lists: "A goal list",
  sp_routines: "A routine",
  sp_routine_logs: "A routine’s day",
  sp_events: "An event",
  sp_quotes: "A quote",
  sp_block_lists: "A block list",
  sp_block_list_sites: "A blocked site",
  sp_focus_state: "The timer",
  sp_focus_settings: "A setting",
  sp_settings: "A setting",
};
/** What a change was about, to begin a sentence with. */
export const whatIs = (table: string | undefined): string => WHAT[table ?? ""] ?? "A change";

/** The columns that hold words. Whatever else a row has is a tick, a switch, a date or a number. */
export const WORDS: ReadonlySet<string> = new Set(["name", "description", "text", "author"]);
