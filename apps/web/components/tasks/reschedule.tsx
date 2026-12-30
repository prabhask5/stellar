"use client";

import type { Task } from "@stellar/db";
import type { DateStr } from "@stellar/shared";
import { DateSheet } from "@/components/ui/date-chip";
import { useWeekStart } from "@/lib/client/data/hooks";
import { updateTask } from "@/lib/client/data/tasks";

/** Another day for a task, from its swipe or its menu. */
export function Reschedule({
  task,
  today,
  onClose,
}: {
  task: Task | null;
  today: DateStr;
  onClose: () => void;
}) {
  const weekStart = useWeekStart();
  return (
    <DateSheet
      open={task !== null}
      onOpenChange={(open) => !open && onClose()}
      title="Reschedule"
      value={{ date: task?.due_date ?? null, time: task?.due_time?.slice(0, 5) ?? null }}
      onChange={(v) => task && updateTask(task.id, { due_date: v.date, due_time: v.time })}
      today={today}
      weekStart={weekStart}
    />
  );
}
