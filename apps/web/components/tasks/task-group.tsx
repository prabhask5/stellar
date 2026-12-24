"use client";

import type { Task } from "@stellar/db";
import type { DateStr } from "@stellar/shared";
import { cx } from "@/components/ui/cx";
import { TaskRow, type TaskRowProps } from "./task-row";

export interface TaskGroupProps {
  tasks: Task[];
  today: DateStr;
  context: TaskRowProps["context"];
  onOpen: (task: Task) => void;
  onReschedule?: (task: Task) => void;
  label: string;
  className?: string;
}

/** A pane of task rows. Rows and panes slide to their places (see components/light/slide). */
export function TaskGroup({
  tasks,
  today,
  context,
  onOpen,
  onReschedule,
  label,
  className,
}: TaskGroupProps) {
  return (
    <div className={cx("glass rounded-list", className)} data-flip={`group:${label}`}>
      <div
        role="list"
        aria-label={label}
        className="sp-ink sp-lines overflow-clip rounded-[inherit]"
      >
        {tasks.map((task) => (
          <div key={task.id} role="listitem" data-flip={`task:${task.id}`}>
            <TaskRow
              task={task}
              today={today}
              context={context}
              onOpen={onOpen}
              onReschedule={onReschedule}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
