/**
 * What another device did. A change that means something (a task done, a goal moved on) plays
 * in the sky here too, out of that device's star; when the row it is about is on the screen, a
 * light falls from the star onto it first, and the row changes as it lands.
 */
import type { Goal, RoutineLog, Settings, Task } from "@stellar/db";
import { isGoalComplete } from "@stellar/shared";
import { type CosmicEvent, emitCosmic } from "@stellar/universe/bus";
import { type CollectionTable, keys, queryClient } from "../cache";
import { currentToday } from "../data/core";
import { dayFraction } from "../data/routines";
import { readMeta } from "../session";
import { fall } from "./conductor";

type Row = Record<string, unknown>;
interface Meaning {
  /** The row on the screen it is about, by its `data-flip` name. */
  key: string;
  /** Asked once the change is in place. */
  event: () => CosmicEvent;
}

/** "Move all to today" is many rows and one event. */
let moved: { device: string; count: number } | null = null;
function postponed(device: string): void {
  if (moved && moved.device === device) {
    moved.count++;
    return;
  }
  moved = { device, count: 1 };
  setTimeout(() => {
    if (moved) emitCosmic({ type: "overdue_postponed", count: moved.count, device });
    moved = null;
  }, 160);
}

/** What another device did without a name of its own: its star still says so. */
function changed(id: string, key: string, device: string): Meaning | null {
  // A script that writes a hundred rows is one thing that happens.
  const now = performance.now();
  if (now - (lastChange.get(device) ?? -Infinity) < CHANGE_EVERY_MS) return null;
  lastChange.set(device, now);
  return { key, event: () => ({ type: "changed", id, device }) };
}
const lastChange = new Map<string, number>();
const CHANGE_EVERY_MS = 500;

function meaning(
  table: CollectionTable,
  before: Row | null,
  after: Row,
  device: string,
): Meaning | null {
  if (table === "sp_tasks") {
    const was = before as unknown as Task | null;
    const now = after as unknown as Task;
    const say = (
      type: "task_created" | "task_completed" | "task_uncompleted" | "task_deleted",
    ) => ({
      key: `task:${now.id}`,
      event: () => ({ type, id: now.id, device }) as const,
    });
    if (now.deleted_at) return was ? say("task_deleted") : null;
    if (!was) return say("task_created");
    if (now.completed !== was.completed)
      return say(now.completed ? "task_completed" : "task_uncompleted");
    return changed(now.id, `task:${now.id}`, device);
  }
  if (table === "sp_goals") {
    const was = before as unknown as Goal | null;
    const now = after as unknown as Goal;
    const key = `goal:${now.id}`;
    if (!was || now.deleted_at) return changed(now.id, key, device);
    if (isGoalComplete(now) && !isGoalComplete(was))
      return { key, event: () => ({ type: "goal_completed", id: now.id, device }) };
    const step = now.current_amount - was.current_amount;
    if (now.type !== "progress" || step <= 0) return changed(now.id, key, device);
    const amount = now.total_amount ? step / now.total_amount : 0.1;
    return { key, event: () => ({ type: "goal_progress", id: now.id, amount, device }) };
  }
  if (table === "sp_routine_logs") {
    const was = before as unknown as RoutineLog | null;
    const now = after as unknown as RoutineLog;
    // Only the day that is showing has this row; the others have one of the same name.
    const shown = document.querySelector(`main [data-testid="day-panel"][data-date="${now.date}"]`);
    const key = shown ? `routine:${now.routine_id}` : "";
    if (!now.completed || was?.completed) return changed(now.routine_id, key, device);
    return {
      key,
      event: () =>
        (dayFraction(now.date) ?? 0) >= 1
          ? { type: "routine_day_complete", date: now.date, device }
          : { type: "routine_checked", id: now.routine_id, device },
    };
  }
  // A list, a routine, a date to count down to.
  return typeof after.id === "string" ? changed(after.id, `list:${after.id}`, device) : null;
}

/** Whether it was done on another device, and is to be seen. */
const played = (device: unknown): device is string =>
  typeof device === "string" &&
  device !== readMeta()?.deviceId &&
  queryClient.getQueryData<Settings>(keys.settings)?.sky_remote !== false;

/** Something with no row of its own on any screen: a setting, a row that is gone. */
export function elsewhere(device: unknown, id: string): void {
  const what = played(device) ? changed(id, "", device) : null;
  if (what) emitCosmic(what.event());
}

/**
 * Takes a change that arrived from the server. Returns false when there is nothing to play and
 * the caller should simply apply it; otherwise `apply` is called here, now or as the light lands.
 */
export function fromAfar(
  table: CollectionTable,
  before: Row | null,
  after: Row,
  apply: () => void,
): boolean {
  const device = after.changed_by;
  if (!played(device)) return false;
  if (
    table === "sp_tasks" &&
    before &&
    after.due_date === currentToday() &&
    typeof before.due_date === "string" &&
    before.due_date < currentToday() &&
    after.completed === before.completed
  ) {
    postponed(device);
    return false;
  }
  const what = meaning(table, before, after, device);
  if (!what) return false;
  fall(what.key, device, () => {
    apply();
    emitCosmic(what.event());
  });
  return true;
}
