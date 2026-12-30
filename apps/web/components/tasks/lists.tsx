"use client";

import type { TaskList } from "@stellar/db";
import { needsRebalance } from "@stellar/shared";
import { type HTMLAttributes, type ReactNode, useEffect, useMemo, useState } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { Orbit } from "@/components/ui/celestial";
import { cx } from "@/components/ui/cx";
import { EmojiPicker } from "@/components/ui/emoji-picker";
import { TextField } from "@/components/ui/field";
import { DragIcon, PlusIcon } from "@/components/ui/icons";
import { EmptyState, SectionTitle } from "@/components/ui/page";
import { Sheet } from "@/components/ui/sheet";
import { Sortable, SortableItem } from "@/components/ui/sortable";
import { askFirst } from "@/lib/client/ask-first";
import { type CollectionTable, keys, queryClient } from "@/lib/client/cache";
import { settled, useOpened } from "@/lib/client/data/draft";
import { useCollection, useToday } from "@/lib/client/data/hooks";
import { SAMPLE_LISTS, sampleTasks } from "@/lib/client/data/sample";
import {
  createTaskList,
  deleteTaskList,
  moveTaskList,
  updateTaskList,
} from "@/lib/client/data/tasks";
import { enqueue } from "@/lib/client/outbox";

export interface ListCardProps {
  emoji: string;
  name: string;
  /** "3 left", or a progress line for goal lists. */
  meta: ReactNode;
  onOpen: () => void;
  handle?: HTMLAttributes<HTMLElement>;
  dragging?: boolean;
  children?: ReactNode;
  /** Top-right: the list's orbit, or its planet. */
  corner?: ReactNode;
  /** A wash of colour (see `wash-*`). */
  wash?: string;
  /** Goal lists are a little taller: they carry a bar. */
  kind?: "task" | "goal";
}

/**
 * A list as a tile: emoji, name, how much is left. It is dragged by the handle that shows
 * under the mouse, or by holding a finger on it.
 */
export function ListCard({
  emoji,
  name,
  meta,
  onOpen,
  handle,
  dragging,
  children,
  corner,
  wash,
  kind = "task",
}: ListCardProps) {
  return (
    <div
      className={cx("sp-tile glass h-full rounded-card", wash, dragging && "scale-[1.03]")}
      data-testid={kind === "goal" ? "goal-list-card" : "list-card"}
      data-list={name}
      onTouchStart={handle?.onTouchStart}
    >
      <button
        type="button"
        onClick={onOpen}
        className={cx(
          "no-hit block size-full rounded-[inherit] text-left",
          kind === "goal" ? "min-h-[150px]" : "min-h-[132px]",
        )}
      >
        {/* All of the tile: what is lit up when the data comes reaches as far as this does. */}
        <span
          className={cx(
            "sp-ink flex size-full min-h-[inherit] flex-col items-stretch p-4",
            kind !== "goal" && "pt-5",
          )}
        >
          {/* Named by its content ("Open Groceries 3 left"), so what is heard contains what is seen. */}
          <span className="sr-only">Open </span>
          <span className="block text-[26px] leading-8" aria-hidden="true">
            <span data-bone="tile" className="inline-block">
              {emoji}
            </span>
          </span>
          {corner}
          <span
            dir="auto"
            className="mt-5 line-clamp-2 text-[15px] font-semibold leading-5 text-fg"
          >
            {name}
          </span>
          {children}
          <span className={kind === "goal" ? "block text-[13px] leading-[18px]" : "block"}>
            <span className="text-[13px] leading-[18px] text-fg-2 tnum">{meta}</span>
          </span>
        </span>
      </button>
      {handle && (
        <button
          type="button"
          {...handle}
          aria-label={`Reorder ${name}`}
          className="sp-quiet absolute bottom-2 right-1.5 z-[1] grid size-9 cursor-grab touch-none place-items-center rounded-chip text-fg-2 hover:bg-fill-selected hover:text-fg active:cursor-grabbing touch:sr-only"
        >
          <DragIcon size={18} />
        </button>
      )}
    </div>
  );
}

export interface ListFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Present when editing. */
  list?: { id: string; name: string; emoji: string | null } | null;
  noun: string;
  table: CollectionTable;
  defaultEmoji: string;
  onCreate: (name: string, emoji: string) => void;
  onUpdate: (id: string, patch: { name: string; emoji: string }) => void;
  onDelete?: (id: string) => void;
  deleteWarning?: string;
}

/** Create or edit a list: emoji picker + name. Editing also offers delete with a confirmation. */
export function ListFormSheet({
  open,
  onOpenChange,
  list: current = null,
  noun,
  table,
  defaultEmoji,
  onCreate,
  onUpdate,
  onDelete,
  deleteWarning,
}: ListFormProps) {
  const list = useOpened(open, current);
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState(defaultEmoji);

  useEffect(() => {
    if (open) {
      setName(list?.name ?? "");
      setEmoji(list?.emoji ?? defaultEmoji);
    }
  }, [open, list, defaultEmoji]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    if (list) onUpdate(list.id, settled(table, list, { name: trimmed, emoji }));
    else onCreate(trimmed, emoji);
    onOpenChange(false);
  };

  const remove = async (gone: NonNullable<typeof list>) => {
    const sure = await askFirst({
      question: `Delete the list “${gone.name}”?`,
      about: deleteWarning ?? "",
      verb: "Delete the list",
    });
    if (!sure) return;
    onDelete?.(gone.id);
    onOpenChange(false);
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={list ? `Edit ${noun}` : `New ${noun}`}
      width={420}
    >
      <form onSubmit={submit} className="flex flex-col gap-5">
        <div className="flex items-end gap-3">
          <EmojiPicker value={emoji} onChange={setEmoji} label="Emoji" size={44} />
          <div className="min-w-0 flex-1">
            <TextField
              label="Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              autoFocus
              placeholder={`Name this ${noun}`}
            />
          </div>
        </div>
        <div className="flex gap-3">
          {list && onDelete && (
            <Button variant="danger" size="lg" onClick={() => void remove(list)}>
              Delete
            </Button>
          )}
          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="flex-1"
            disabled={!name.trim()}
          >
            {list ? "Save" : `Add ${noun}`}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

/** Resolves the ranks around a drop position and rebalances when the gap is exhausted. */
export function applyMove<T extends { id: string; sort_order: number }>(
  rows: readonly T[],
  id: string,
  beforeId: string | null,
  afterId: string | null,
  move: (id: string, before: number | null, after: number | null) => void,
  rebalance: () => void,
): void {
  const rank = (rowId: string | null) =>
    rowId ? (rows.find((r) => r.id === rowId)?.sort_order ?? null) : null;
  const before = rank(beforeId);
  const after = rank(afterId);
  move(id, before, after);
  if (needsRebalance(before, after)) rebalance();
}

export function rebalance(
  table:
    "sp_task_lists" | "sp_goal_lists" | "sp_routines" | "sp_block_lists" | "sp_tasks" | "sp_goals",
  scope: string | null = null,
): void {
  enqueue({ kind: "rpc", fn: "sp_rebalance", args: { p_table: table, p_scope: scope } });
  setTimeout(() => void queryClient.invalidateQueries({ queryKey: keys.table(table) }), 1200);
}

const TILE_WASH = ["wash-mint", "wash-lilac", "wash-blue", "wash-rose", "wash-gold"] as const;

/** Task lists: reorderable tiles with how much is left in each, and a "+" to create. */
export function TaskListsPanel({
  onOpen,
  columns = 2,
}: {
  onOpen: (list: TaskList) => void;
  columns?: 2 | 3;
}) {
  const { rows, loading } = useCollection("sp_task_lists");
  const { rows: tasks } = useCollection("sp_tasks");
  const today = useToday();
  const [creating, setCreating] = useState(false);
  const sorted = useMemo(
    () => (loading ? [...SAMPLE_LISTS] : [...rows].sort((a, b) => a.sort_order - b.sort_order)),
    [rows, loading],
  );
  const counts = useMemo(() => {
    const by = new Map<string, { total: number; open: number }>();
    for (const t of loading ? sampleTasks(today) : tasks) {
      if (!t.list_id) continue;
      const n = by.get(t.list_id) ?? { total: 0, open: 0 };
      n.total++;
      if (!t.completed) n.open++;
      by.set(t.list_id, n);
    }
    return by;
  }, [tasks, loading, today]);

  return (
    <section aria-labelledby="task-lists-title" data-testid="task-lists">
      <SectionTitle
        id="task-lists-title"
        action={
          <IconButton label="New task list" size={36} onClick={() => setCreating(true)}>
            <PlusIcon size={18} />
          </IconButton>
        }
      >
        Task lists
      </SectionTitle>
      {sorted.length === 0 ? (
        <div className="glass mt-3 rounded-card">
          <EmptyState
            title="No lists yet"
            body="Lists hold tasks without dates: groceries, ideas, a packing list."
            className="py-8"
          />
        </div>
      ) : (
        <Sortable
          ids={sorted.map((l) => l.id)}
          layout="grid"
          onMove={(id, b, a) =>
            applyMove(sorted, id, b, a, moveTaskList, () => rebalance("sp_task_lists"))
          }
        >
          <div
            className={cx(
              "mt-3 grid gap-3",
              columns === 3 ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2",
            )}
          >
            {sorted.map((list, i) => {
              const n = counts.get(list.id) ?? { total: 0, open: 0 };
              return (
                <SortableItem key={list.id} id={list.id}>
                  {({ handle, dragging }) => (
                    <ListCard
                      emoji={list.emoji}
                      name={list.name}
                      meta={n.open > 0 ? `${n.open} left` : n.total > 0 ? "All done" : "Empty"}
                      onOpen={() => onOpen(list)}
                      handle={handle}
                      dragging={dragging}
                      wash={TILE_WASH[i % TILE_WASH.length]}
                      corner={
                        n.total > 0 && (
                          <span className="absolute right-3 top-3">
                            <Orbit total={n.total} done={n.total - n.open} />
                          </span>
                        )
                      }
                    />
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
        noun="list"
        table="sp_task_lists"
        defaultEmoji="📋"
        onCreate={createTaskList}
        onUpdate={updateTaskList}
        onDelete={deleteTaskList}
      />
    </section>
  );
}
