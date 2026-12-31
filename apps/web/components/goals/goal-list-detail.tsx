"use client";

import type { Goal, GoalList } from "@stellar/db";
import { formatAmount, goalOver, listProgress } from "@stellar/shared";
import { originOf } from "@stellar/universe/bus";
import { type HTMLAttributes, useMemo, useState } from "react";
import { Slide } from "@/components/light/slide";
import { applyMove, ListFormSheet, rebalance } from "@/components/tasks/lists";
import { AmountLabel } from "@/components/ui/amount";
import { Button, IconButton } from "@/components/ui/button";
import { HUES } from "@/components/ui/celestial";
import { Checkbox } from "@/components/ui/checkbox";
import { cx } from "@/components/ui/cx";
import { DragIcon, EditIcon, PlusIcon } from "@/components/ui/icons";
import { EmptyState } from "@/components/ui/page";
import { ProgressBar } from "@/components/ui/progress";
import { Sheet } from "@/components/ui/sheet";
import { Sortable, SortableItem } from "@/components/ui/sortable";
import { Stepper } from "@/components/ui/stepper";
import {
  deleteGoalList,
  incrementGoal,
  moveGoal,
  setGoalAmount,
  setGoalCompleted,
  updateGoalList,
} from "@/lib/client/data/goals";
import { GoalSheet } from "./goal-sheet";

function GoalRow({
  goal,
  color,
  onEdit,
  handle,
}: {
  goal: Goal;
  color: string;
  onEdit: (goal: Goal) => void;
  handle: HTMLAttributes<HTMLElement>;
}) {
  const dragHandle = (
    <button
      type="button"
      {...handle}
      aria-label={`Reorder “${goal.name}”`}
      className="sp-quiet flex size-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-chip text-fg-2/70 hover:bg-fill-selected hover:text-fg active:cursor-grabbing touch:size-11"
    >
      <DragIcon size={18} />
    </button>
  );

  if (goal.type === "todo") {
    return (
      <div
        className="sp-row flex min-h-[60px] items-center gap-1.5 pl-1 pr-3"
        data-testid="goal-row"
        data-goal={goal.name}
        data-done={goal.completed || undefined}
      >
        <Checkbox
          checked={goal.completed}
          label={goal.completed ? `Mark “${goal.name}” as not done` : `Complete “${goal.name}”`}
          onChange={(checked, el) => setGoalCompleted(goal.id, checked, originOf(el))}
        />
        <button
          type="button"
          onClick={() => onEdit(goal)}
          data-press="row"
          className="flex min-h-11 min-w-0 flex-1 flex-col items-start justify-center py-2 text-left"
        >
          <span className="sr-only">Edit </span>
          <span dir="auto" className="sp-row__name block max-w-full truncate text-fg">
            {goal.name}
          </span>
          {goal.description && (
            <span dir="auto" className="block max-w-full truncate text-footnote text-fg-2">
              {goal.description}
            </span>
          )}
        </button>
        {dragHandle}
      </div>
    );
  }

  return (
    <div
      className="sp-row flex flex-wrap items-center gap-1.5 p-3"
      data-testid="goal-row"
      data-goal={goal.name}
    >
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => onEdit(goal)}
          data-press="row"
          dir="auto"
          // Its room is above it: below it is the amount, which is tapped too.
          className="no-hit relative z-[1] -mt-3 block max-w-full truncate pt-3 text-left text-fg"
        >
          <span className="sr-only">Edit </span>
          {goal.name}
        </button>
        <p className="overflow-x-clip text-ellipsis whitespace-nowrap text-[13px] leading-[18px]">
          <AmountLabel
            current={goal.current_amount}
            total={goal.total_amount}
            unit={goal.unit}
            label={goal.name}
            joiner=" of "
            onSet={(v, el) => setGoalAmount(goal.id, v, originOf(el))}
          />
        </p>
        {goal.description && (
          <p dir="auto" className="truncate text-footnote text-fg-2">
            {goal.description}
          </p>
        )}
      </div>
      {dragHandle}
      <Stepper
        label={goal.name}
        value={goal.current_amount}
        unit={goal.unit}
        onStep={(delta, el) => incrementGoal(goal.id, delta, originOf(el))}
      />
      <ProgressBar
        value={goalOver(goal)}
        color={color}
        label={`${goal.name} progress`}
        valueText={`${formatAmount(goal.current_amount)} of ${formatAmount(goal.total_amount ?? 0)}${goal.unit ? ` ${goal.unit}` : ""}`}
        className="mb-1 mt-0.5 basis-full"
      />
    </div>
  );
}

export interface GoalListSheetProps {
  /** The list to show, or null for none. */
  list: GoalList | null;
  index: number;
  goals: Goal[];
  onClose: () => void;
}

/** One goal list, grown out of its tile: its goals, each with the control its kind asks for. */
export function GoalListSheet({ list, index, goals, onClose }: GoalListSheetProps) {
  const [adding, setAdding] = useState(false);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [editingList, setEditingList] = useState(false);
  // Keep showing the last list while the sheet goes back into its tile.
  const [shown, setShown] = useState(list && { list, index });
  if (list && list !== shown?.list) setShown({ list, index });
  const id = shown?.list.id;
  const sorted = useMemo(
    () => goals.filter((g) => g.list_id === id).sort((a, b) => a.sort_order - b.sort_order),
    [goals, id],
  );
  const progress = useMemo(() => listProgress(sorted), [sorted]);
  const editingGoal = sorted.find((g) => g.id === editingGoalId) ?? null;
  if (!shown) return null;
  const { name, emoji } = shown.list;

  return (
    <>
      <Sheet
        open={list !== null}
        onOpenChange={(o) => !o && onClose()}
        inAddress
        title={name}
        data-testid="goal-list-detail"
        leading={emoji}
        actions={
          <IconButton label="Edit goal list" size={36} onClick={() => setEditingList(true)}>
            <EditIcon size={17} />
          </IconButton>
        }
        footer={
          <div className="flex items-center justify-between gap-4" data-testid="list-progress">
            <p className="text-footnote text-fg-2 tnum">
              {progress.total === 0
                ? "No goals yet"
                : `${progress.complete} of ${progress.total} complete · ${progress.over > 1 ? Math.round(progress.over * 100) : progress.percent}%`}
            </p>
            <Button
              variant="tinted"
              size="sm"
              icon={<PlusIcon size={16} />}
              onClick={() => setAdding(true)}
            >
              New goal
            </Button>
          </div>
        }
      >
        <div className="-mx-3">
          {sorted.length === 0 ? (
            <EmptyState
              title="A planet waiting to grow"
              body="Add the first goal. This list's planet grows as you make progress."
              className="py-8"
            />
          ) : (
            <Slide order={sorted.map((g) => g.id).join()}>
              <Sortable
                ids={sorted.map((g) => g.id)}
                onMove={(moved, b, a) =>
                  applyMove(sorted, moved, b, a, moveGoal, () =>
                    rebalance("sp_goals", shown.list.id),
                  )
                }
              >
                <div role="list" aria-label={`${name} goals`} className="sp-lines">
                  {sorted.map((goal) => (
                    <SortableItem key={goal.id} id={goal.id}>
                      {({ handle, dragging }) => (
                        <div
                          role="listitem"
                          data-flip={dragging ? undefined : `goal:${goal.id}`}
                          className={cx(
                            dragging &&
                              "rounded-button bg-[#241e52] shadow-[0_12px_30px_rgba(0,0,0,0.45)]",
                          )}
                        >
                          <GoalRow
                            goal={goal}
                            color={HUES[Math.max(0, shown.index) % HUES.length]![3]}
                            onEdit={(g) => setEditingGoalId(g.id)}
                            handle={handle}
                          />
                        </div>
                      )}
                    </SortableItem>
                  ))}
                </div>
              </Sortable>
            </Slide>
          )}
        </div>
      </Sheet>

      <GoalSheet open={adding} onOpenChange={setAdding} listId={shown.list.id} />
      <GoalSheet
        open={editingGoal !== null}
        onOpenChange={(o) => !o && setEditingGoalId(null)}
        listId={shown.list.id}
        goal={editingGoal}
      />
      <ListFormSheet
        open={editingList}
        onOpenChange={setEditingList}
        list={shown.list}
        noun="goal list"
        table="sp_goal_lists"
        defaultEmoji="🎯"
        onCreate={() => {}}
        onUpdate={updateGoalList}
        onDelete={(gone) => {
          deleteGoalList(gone);
          onClose();
        }}
        deleteWarning={
          sorted.length === 0
            ? "There is nothing in it."
            : `Its ${sorted.length === 1 ? "goal goes" : `${sorted.length} goals go`} with it.`
        }
      />
    </>
  );
}
