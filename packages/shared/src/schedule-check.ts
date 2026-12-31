import type { RoutineSchedule } from "./recurrence.ts";

export interface ScheduleProblem {
  field: "weekdays" | "interval_days" | "end_date" | "total_amount";
  message: string;
}

/** Validation shared by the form and the API (the DB enforces the same rules). */
export function validateSchedule(routine: RoutineSchedule): ScheduleProblem | null {
  if (routine.frequency === "weekdays" && (routine.weekdays ?? []).length === 0) {
    return { field: "weekdays", message: "Pick at least one weekday." };
  }
  if (routine.frequency === "weekdays" && (routine.weekdays ?? []).some((d) => d < 0 || d > 6)) {
    return { field: "weekdays", message: "Weekdays must be between Sunday and Saturday." };
  }
  if (routine.frequency === "interval" && (routine.interval_days ?? 0) < 2) {
    return { field: "interval_days", message: "Use an interval of at least 2 days." };
  }
  if (routine.end_date !== null && routine.end_date < routine.start_date) {
    return { field: "end_date", message: "The end date can't be before the start date." };
  }
  return null;
}
