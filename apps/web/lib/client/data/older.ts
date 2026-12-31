import type { RoutineLog, Task } from "@stellar/db";
import { isDemo } from "../demo";
import { getSupabase } from "../supabase";
import { fetchAll } from "./core";

// What is older than the windows that are kept on a device (core.ts), for whoever looks at it.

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
export async function completedBetween(from: string, to: string): Promise<Task[]> {
  if (isDemo()) return [];
  const db = await getSupabase();
  return fetchAll<Task>(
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
