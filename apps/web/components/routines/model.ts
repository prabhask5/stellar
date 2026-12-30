import type { Routine, RoutineLog } from "@stellar/db";
import {
  computeStreak,
  type DateStr,
  dayCompletion,
  isScheduled,
  type RoutineSchedule,
} from "@stellar/shared";

export interface DayInstance {
  routine: Routine;
  completed: boolean;
  amount: number;
}

/** Logs indexed by "routine:date" for O(1) lookups while building a month. */
export function indexLogs(logs: readonly RoutineLog[]): Map<string, RoutineLog> {
  const map = new Map<string, RoutineLog>();
  for (const l of logs) map.set(`${l.routine_id}:${l.date}`, l);
  return map;
}

/** The routine day-goals for one date, computed from the schedule (they are never stored). */
export function instancesFor(
  routines: readonly Routine[],
  logs: Map<string, RoutineLog>,
  date: DateStr,
): DayInstance[] {
  const out: DayInstance[] = [];
  for (const routine of routines) {
    if (!isScheduled(routine as RoutineSchedule, date)) continue;
    const log = logs.get(`${routine.id}:${date}`);
    out.push({ routine, completed: log?.completed ?? false, amount: log?.amount ?? 0 });
  }
  return out;
}

/** Completion 0…1 for a date; null when nothing is scheduled (no ring). */
export function fractionFor(
  routines: readonly Routine[],
  logs: Map<string, RoutineLog>,
  date: DateStr,
): number | null {
  return dayCompletion(
    instancesFor(routines, logs, date).map((i) => ({
      type: i.routine.type,
      total_amount: i.routine.total_amount,
      completed: i.completed,
      amount: i.amount,
    })),
  );
}

type Done = Pick<RoutineLog, "routine_id" | "date">;
function daysDone(routine: Routine, logs: readonly RoutineLog[], older: readonly Done[]) {
  const done = new Set<string>();
  for (const l of logs) if (l.routine_id === routine.id && l.completed) done.add(l.date);
  for (const l of older) if (l.routine_id === routine.id) done.add(l.date);
  return done;
}

/** `older` are the days before the window that is kept on the device. */
export function streakFor(
  routine: Routine,
  logs: readonly RoutineLog[],
  today: DateStr,
  older: readonly Done[] = [],
): number {
  const done = daysDone(routine, logs, older);
  return computeStreak(routine as RoutineSchedule, (d) => done.has(d), today);
}

/** The routines whose streak goes back to the first day that is kept here, and maybe beyond it. */
export function longStreaks(
  routines: readonly Routine[],
  logs: readonly RoutineLog[],
  today: DateStr,
  since: DateStr,
): string[] {
  return routines
    .filter((routine) => {
      if (routine.start_date >= since) return false;
      const done = daysDone(routine, logs, []);
      const count = (all: boolean) =>
        computeStreak(routine as RoutineSchedule, (d) => done.has(d) || (all && d < since), today);
      return count(true) > count(false);
    })
    .map((routine) => routine.id)
    .sort();
}

/** A routine is active while today is inside its start and end dates. */
export function isActive(routine: Routine, today: DateStr): boolean {
  return routine.end_date === null || routine.end_date >= today;
}
