import type { Task } from "@stellar/db";
import { emitCosmic, originOf } from "@stellar/universe/bus";
import { findRow, getRows } from "./cache";
import { currentToday } from "./data/core";
import { setTaskCompleted } from "./data/tasks";
import { toast, UNDO_MS } from "./toast";
import { LINGER_MS, useUi } from "./ui-store";

let batch: string[] = [];
let batchTimer: ReturnType<typeof setTimeout> | null = null;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** The sky answers the last task of the day once its own light has come back. */
const CLEARED_AFTER_MS = 1300;
let clearedTimer: ReturnType<typeof setTimeout> | null = null;

const nothingLeft = (): boolean => {
  const today = currentToday();
  return !getRows("sp_tasks").some(
    (t) => !t.completed && t.list_id === null && t.due_date !== null && t.due_date <= today,
  );
};

/**
 * Completing a task: the checkbox fills at once, the row lingers a moment, then
 * leaves the list and an Undo toast appears. Several completions in a row
 * leave together, and share one toast ("3 tasks completed") whose Undo re-opens all of them.
 */
export function toggleTask(task: Pick<Task, "id" | "completed">, element?: Element | null): void {
  const ui = useUi.getState();
  // A row that is still lingering was completed a moment ago, even though its view presents
  // it as open: a second tap takes the completion back.
  if (task.completed || ui.lingering.has(task.id)) {
    ui.unlinger(task.id);
    batch = batch.filter((id) => id !== task.id);
    setTaskCompleted(task.id, false, originOf(element));
    return;
  }
  ui.linger(task.id);
  const due = findRow("sp_tasks", task.id)?.due_date;
  setTaskCompleted(task.id, true, originOf(element));
  if (due && nothingLeft()) {
    if (clearedTimer) clearTimeout(clearedTimer);
    clearedTimer = setTimeout(() => {
      if (nothingLeft()) emitCosmic({ type: "tasks_cleared" });
    }, CLEARED_AFTER_MS);
  }
  batch.push(task.id);
  if (batchTimer) clearTimeout(batchTimer);
  batchTimer = setTimeout(() => {
    batch = [];
    batchTimer = null;
  }, UNDO_MS + LINGER_MS);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    // Only what is still completed counts: some may have been taken back while lingering.
    const ids = batch.filter((id) => findRow("sp_tasks", id)?.completed);
    if (ids.length === 0) return;
    toast(ids.length === 1 ? "Task completed" : `${ids.length} tasks completed`, {
      id: "task-completed",
      undo: () => {
        for (const id of ids) setTaskCompleted(id, false);
        batch = batch.filter((id) => !ids.includes(id));
      },
    });
  }, LINGER_MS);
}

/** Presents just-completed tasks as still open while they linger, so views keep their row for a moment. */
export function withLingering<T extends Pick<Task, "id" | "completed">>(
  tasks: readonly T[],
  lingering: ReadonlySet<string>,
): T[] {
  if (lingering.size === 0) return tasks as T[];
  return tasks.map((t) => (t.completed && lingering.has(t.id) ? { ...t, completed: false } : t));
}
