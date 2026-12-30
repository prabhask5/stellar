"use client";

import type { Task } from "@stellar/db";
import { type DateStr, dueLabel } from "@stellar/shared";
import { memo, Suspense, useEffect, useRef } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { useLazyContextMenu } from "@/components/ui/context-menu-lazy";
import { cx } from "@/components/ui/cx";
import { CalendarIcon, CheckIcon, EditIcon, TrashIcon } from "@/components/ui/icons";
import { useIsTouch } from "@/components/ui/use-media";
import { toggleTask } from "@/lib/client/complete";
import { deleteTask } from "@/lib/client/data/tasks";
import { preloadable } from "@/lib/client/preloadable";
import { useSync } from "@/lib/client/sync-store";
import { useUi } from "@/lib/client/ui-store";

export interface TaskRowProps {
  task: Task;
  today: DateStr;
  /** Controls the due label: "home" shows the word Overdue, "all" omits the day (the group header has it). */
  context?: "today" | "all" | "home" | "list";
  onOpen?: (task: Task) => void;
  /** Called from the swipe action. */
  onReschedule?: (task: Task) => void;
  compact?: boolean;
  /** Extra element before the due label, e.g. a drag handle. */
  trailing?: React.ReactNode;
}

/** Swiping needs the animation engine; it is fetched on touch screens only, after the page. */
const { Component: SwipeRow, preload: preloadSwipe } = preloadable(() =>
  import("./swipe-row").then((m) => m.SwipeRow),
);

/**
 * One task: circle checkbox, name, optional one-line description and a
 * right-aligned due label (warning colour when overdue). On touch devices,
 * swipe right to complete and left for Reschedule and Delete.
 */
export const TaskRow = memo(function TaskRow({
  task,
  today,
  context = "today",
  onOpen,
  onReschedule,
  compact,
  trailing,
}: TaskRowProps) {
  const touch = useIsTouch();
  const lingering = useUi((s) => s.lingering.has(task.id));
  const done = task.completed || lingering;
  const due =
    context === "list"
      ? null
      : dueLabel(lingering ? { ...task, completed: false } : task, today, context);
  const waiting = useSync((s) => !s.online && s.waiting.has(`sp_tasks:${task.id}`));
  const open = useUi((s) => s.openRow === task.id);
  const checkbox = useRef<HTMLButtonElement>(null);
  const rowMenu = useLazyContextMenu();
  useEffect(() => {
    if (touch) void preloadSwipe().catch(() => {});
  }, [touch]);

  const body = (
    <div
      data-done={done || undefined}
      className={cx(
        "sp-row flex items-center gap-1.5 pl-2 pr-[18px]",
        compact ? "min-h-[54px] md:min-h-[50px]" : "min-h-[60px]",
      )}
    >
      <Checkbox
        ref={checkbox}
        checked={done}
        label={done ? `Mark “${task.name}” as not done` : `Complete “${task.name}”`}
        onChange={(_, el) => toggleTask(task, el)}
      />
      <button
        type="button"
        onClick={() => (open ? useUi.getState().setOpenRow(null) : onOpen?.(task))}
        disabled={!onOpen}
        data-press="row"
        className="flex min-h-11 min-w-0 flex-1 flex-col items-start justify-center py-2 text-left disabled:cursor-default"
      >
        {/* Named by its content ("Edit Call Mom …"): what is heard contains what is seen,
            which is what voice control matches against. */}
        {onOpen && <span className="sr-only">Edit </span>}
        <span dir="auto" className="sp-row__name block max-w-full truncate text-fg">
          {task.name}
        </span>
        {!compact && task.description && (
          <span dir="auto" className="block max-w-full truncate text-footnote text-fg-2">
            {task.description}
          </span>
        )}
      </button>
      {trailing}
      {due && (
        <span
          className={cx(
            "shrink-0 pl-2.5 text-[13px] leading-5 tnum",
            due.tone === "warning" ? "font-medium text-warning" : "text-fg-2",
          )}
        >
          {due.text}
        </span>
      )}
      {waiting && <span className="sp-wait ml-2.5" title="Waiting to be sent" />}
    </div>
  );

  if (!touch) {
    return (
      <div
        data-testid="task-row"
        data-task={task.name}
        onContextMenu={(e) =>
          rowMenu.onContextMenu(e, [
            {
              label: done ? "Mark as not done" : "Complete",
              icon: <CheckIcon size={16} />,
              run: () => toggleTask(task, checkbox.current),
            },
            ...(onOpen
              ? [{ label: "Edit", icon: <EditIcon size={16} />, run: () => onOpen(task) }]
              : []),
            ...(onReschedule && task.list_id === null
              ? [
                  {
                    label: "Reschedule",
                    icon: <CalendarIcon size={16} />,
                    run: () => onReschedule(task),
                  },
                ]
              : []),
            {
              label: "Delete",
              icon: <TrashIcon size={16} />,
              danger: true,
              run: () => deleteTask(task.id),
            },
          ])
        }
      >
        {body}
        {rowMenu.menu}
      </div>
    );
  }

  // Until the gestures are here (moments after the page), the row is simply a row.
  const plain = (
    <div data-testid="task-row" data-task={task.name}>
      {body}
    </div>
  );
  return (
    <Suspense fallback={plain}>
      <SwipeRow task={task} done={done} checkbox={checkbox} onReschedule={onReschedule}>
        {body}
      </SwipeRow>
    </Suspense>
  );
});
