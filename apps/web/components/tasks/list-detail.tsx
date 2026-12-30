"use client";

import type { Task, TaskList } from "@stellar/db";
import { type DateStr, listView, type WeekStart } from "@stellar/shared";
import { useMemo, useState } from "react";
import { Slide } from "@/components/light/slide";
import { IconButton } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { DragIcon, EditIcon } from "@/components/ui/icons";
import { EmptyState } from "@/components/ui/page";
import { Sheet } from "@/components/ui/sheet";
import { Sortable, SortableItem } from "@/components/ui/sortable";
import { withLingering } from "@/lib/client/complete";
import { deleteTaskList, moveTask, updateTaskList } from "@/lib/client/data/tasks";
import { useShowCompleted } from "@/lib/client/prefs";
import { useUi } from "@/lib/client/ui-store";
import { applyMove, ListFormSheet, rebalance } from "./lists";
import { QuickAddBar } from "./quick-add";
import { TaskRow } from "./task-row";
import { ShowCompletedToggle } from "./views";

export interface ListSheetProps {
  /** The list to show, or null for none. */
  list: TaskList | null;
  tasks: Task[];
  lists: TaskList[];
  today: DateStr;
  weekStart: WeekStart;
  onClose: () => void;
  onOpen: (task: Task) => void;
}

/** One list, grown out of its tile: its tasks in manual order, adding, renaming, deleting. */
export function ListSheet({ list, onClose, ...rest }: ListSheetProps) {
  const [editing, setEditing] = useState(false);
  // Keep showing the last list while the sheet goes back into its tile.
  const [shown, setShown] = useState(list);
  if (list && list !== shown) setShown(list);
  if (!shown) return null;
  const count = rest.tasks.filter((t) => t.list_id === shown.id).length;
  return (
    <>
      <Sheet
        open={list !== null}
        data-testid="list-detail"
        onOpenChange={(o) => !o && onClose()}
        inAddress
        title={shown.name}
        leading={shown.emoji}
        actions={
          <IconButton label="Edit list" size={36} onClick={() => setEditing(true)}>
            <EditIcon size={17} />
          </IconButton>
        }
        footer={
          <QuickAddBar
            today={rest.today}
            weekStart={rest.weekStart}
            lists={rest.lists}
            fixedListId={shown.id}
            placeholder={`Add to ${shown.name}…`}
          />
        }
      >
        <ListBody list={shown} {...rest} />
      </Sheet>
      <ListFormSheet
        open={editing}
        onOpenChange={setEditing}
        list={shown}
        noun="list"
        table="sp_task_lists"
        defaultEmoji="📋"
        onCreate={() => {}}
        onUpdate={updateTaskList}
        onDelete={(id) => {
          deleteTaskList(id);
          onClose();
        }}
        deleteWarning={
          count === 0
            ? "There is nothing in it."
            : `Its ${count === 1 ? "task goes" : `${count} tasks go`} with it.`
        }
      />
    </>
  );
}

function ListBody({
  list,
  tasks,
  today,
  onOpen,
}: Omit<ListSheetProps, "onClose" | "list" | "lists" | "weekStart"> & { list: TaskList }) {
  const lingering = useUi((s) => s.lingering);
  const [showCompleted, setShowCompleted] = useShowCompleted("list", true);
  const rows = useMemo(
    () => listView(showCompleted ? tasks : withLingering(tasks, lingering), list.id, showCompleted),
    [tasks, lingering, list.id, showCompleted],
  );
  const hasDone = useMemo(
    () => tasks.some((t) => t.list_id === list.id && t.completed),
    [tasks, list.id],
  );

  return (
    <div className="-mx-3">
      {rows.length === 0 ? (
        <EmptyState title="Nothing here yet" body="Add the first item below." className="py-8" />
      ) : (
        <Slide order={rows.map((t) => t.id).join()}>
          <Sortable
            ids={rows.map((t) => t.id)}
            onMove={(id, b, a) =>
              applyMove(rows, id, b, a, moveTask, () => rebalance("sp_tasks", list.id))
            }
          >
            <div role="list" aria-label={`${list.name} tasks`} className="sp-lines">
              {rows.map((task) => (
                <SortableItem key={task.id} id={task.id}>
                  {({ handle, dragging }) => (
                    <div
                      role="listitem"
                      data-flip={dragging ? undefined : `task:${task.id}`}
                      className={cx(
                        dragging &&
                          "rounded-button bg-[#241e52] shadow-[0_12px_30px_rgba(0,0,0,0.45)]",
                      )}
                    >
                      <TaskRow
                        task={task}
                        today={today}
                        context="list"
                        onOpen={onOpen}
                        trailing={
                          <button
                            type="button"
                            {...handle}
                            aria-label={`Reorder “${task.name}”`}
                            className="sp-quiet flex size-9 cursor-grab touch-none items-center justify-center rounded-chip text-fg-2/70 hover:bg-fill-selected hover:text-fg active:cursor-grabbing touch:size-11"
                          >
                            <DragIcon size={18} />
                          </button>
                        }
                      />
                    </div>
                  )}
                </SortableItem>
              ))}
            </div>
          </Sortable>
        </Slide>
      )}
      {hasDone && (
        <div className="px-3">
          <ShowCompletedToggle view="list" value={showCompleted} onChange={setShowCompleted} />
        </div>
      )}
    </div>
  );
}
