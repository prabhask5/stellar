"use client";

import type { GoalList } from "@stellar/db";
import { listProgress } from "@stellar/shared";
import { useMemo, useState } from "react";
import { applyMove, ListCard, ListFormSheet, rebalance } from "@/components/tasks/lists";
import { IconButton } from "@/components/ui/button";
import { HUES, Planet, WASHES } from "@/components/ui/celestial";
import { PlusIcon } from "@/components/ui/icons";
import { EmptyState, SectionTitle } from "@/components/ui/page";
import { ProgressBar } from "@/components/ui/progress";
import { Sortable, SortableItem } from "@/components/ui/sortable";
import {
  createGoalList,
  deleteGoalList,
  moveGoalList,
  updateGoalList,
} from "@/lib/client/data/goals";
import { useCollection } from "@/lib/client/data/hooks";
import { SAMPLE_GOAL_LISTS, SAMPLE_GOALS } from "@/lib/client/data/sample";

/** Goal lists: every list is a planet that grows as its goals are reached, with a moon for each. */
export function GoalListsGrid({ onOpen }: { onOpen: (list: GoalList) => void }) {
  const lists = useCollection("sp_goal_lists");
  const goals = useCollection("sp_goals");
  const waiting = lists.loading || goals.loading;
  const [creating, setCreating] = useState(false);
  const sorted = useMemo(
    () =>
      waiting ? SAMPLE_GOAL_LISTS : [...lists.rows].sort((a, b) => a.sort_order - b.sort_order),
    [lists.rows, waiting],
  );
  const progress = useMemo(() => {
    const rows = waiting ? SAMPLE_GOALS : goals.rows;
    return new Map(sorted.map((l) => [l.id, listProgress(rows.filter((g) => g.list_id === l.id))]));
  }, [sorted, goals.rows, waiting]);

  return (
    <section aria-labelledby="goal-lists-title" data-testid="goal-lists">
      <SectionTitle
        id="goal-lists-title"
        action={
          <IconButton label="New goal list" size={36} onClick={() => setCreating(true)}>
            <PlusIcon size={18} />
          </IconButton>
        }
      >
        Goal lists
      </SectionTitle>
      {sorted.length === 0 ? (
        <div className="glass mt-3 rounded-card">
          <EmptyState
            title="No planets yet"
            body="Create a list and add goals to it. Its planet grows as you make progress."
          />
        </div>
      ) : (
        <Sortable
          ids={sorted.map((l) => l.id)}
          layout="grid"
          onMove={(id, b, a) =>
            applyMove(sorted, id, b, a, moveGoalList, () => rebalance("sp_goal_lists"))
          }
        >
          <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3">
            {sorted.map((list, index) => {
              const p = progress.get(list.id) ?? listProgress([]);
              return (
                <SortableItem key={list.id} id={list.id}>
                  {({ handle, dragging }) => (
                    <ListCard
                      kind="goal"
                      emoji={list.emoji}
                      name={list.name}
                      onOpen={() => onOpen(list)}
                      handle={handle}
                      dragging={dragging}
                      wash={WASHES[index % WASHES.length]}
                      corner={
                        <span className="absolute right-2.5 top-2">
                          <Planet value={p.fraction} hue={index} moons={p.complete} />
                        </span>
                      }
                      meta={
                        <span className="mt-[9px] block">
                          {p.total === 0
                            ? "No goals yet"
                            : `${p.complete} of ${p.total} · ${p.over > 1 ? Math.round(p.over * 100) : p.percent}%`}
                        </span>
                      }
                    >
                      <ProgressBar
                        value={p.over}
                        color={HUES[index % HUES.length]![3]}
                        label={`${list.name} progress`}
                        valueText={`${p.complete} of ${p.total} complete, ${p.percent}%`}
                        className="mt-3"
                      />
                    </ListCard>
                  )}
                </SortableItem>
              );
            })}
          </div>
        </Sortable>
      )}
      <ListFormSheet
        open={creating}
        onOpenChange={setCreating}
        noun="goal list"
        table="sp_goal_lists"
        defaultEmoji="🎯"
        onCreate={createGoalList}
        onUpdate={updateGoalList}
        onDelete={deleteGoalList}
      />
    </section>
  );
}
