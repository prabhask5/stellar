"use client";

import type { Task } from "@stellar/db";
import { allView, type DateStr, todayIn, todayView } from "@stellar/shared";
import { originOf } from "@stellar/universe/bus";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Slide } from "@/components/light/slide";
import { Chip } from "@/components/ui/chip";
import { SectionHeader } from "@/components/ui/grouped-list";
import { ChevronDownIcon } from "@/components/ui/icons";
import { EmptyState } from "@/components/ui/page";
import { Switch } from "@/components/ui/switch";
import { withLingering } from "@/lib/client/complete";
import { useTimeZone } from "@/lib/client/data/hooks";
import { postponeOverdue } from "@/lib/client/data/tasks";
import { useShowCompleted } from "@/lib/client/prefs";
import { useUi } from "@/lib/client/ui-store";
import { TaskGroup } from "./task-group";

interface TabProps {
  tasks: Task[];
  today: DateStr;
  onOpen: (task: Task) => void;
  onReschedule: (task: Task) => void;
}

export function ShowCompletedToggle({
  view,
  value,
  onChange,
}: {
  view: string;
  value: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = `show-completed-${view}`;
  return (
    <label
      htmlFor={id}
      className="mt-5 flex cursor-pointer items-center justify-between gap-3 px-1 text-[15px] text-fg-2"
    >
      Show completed
      <Switch id={id} label="Show completed" checked={value} onChange={onChange} />
    </label>
  );
}

const keyOf = (groups: readonly (readonly Task[])[]): string =>
  groups.map((g) => g.map((t) => t.id).join()).join("|");

/** Today: Overdue (with "Move all to today"), Today, earliest due first, and what is done. */
export function TodayTab({ tasks, today, onOpen, onReschedule }: TabProps) {
  const lingering = useUi((s) => s.lingering);
  const [showDone, setShowDone] = useShowCompleted("today", true);
  const tz = useTimeZone();
  const view = useMemo(
    () => todayView(withLingering(tasks, lingering), today),
    [tasks, lingering, today],
  );
  // What was due earlier and got done today belongs to today as well.
  const done = useMemo(() => {
    const late = tasks.filter(
      (t) =>
        t.completed &&
        !lingering.has(t.id) &&
        t.list_id === null &&
        t.due_date !== null &&
        t.due_date < today &&
        t.completed_at &&
        todayIn(tz, Date.parse(t.completed_at)) === today,
    );
    return [...late, ...view.completed];
  }, [tasks, lingering, view, today, tz]);

  return (
    <Slide order={keyOf([view.overdue, view.today, showDone ? done : []])}>
      <div data-testid="today-tab">
        {view.overdue.length > 0 && (
          <section aria-label="Overdue" className="mt-6">
            <SectionHeader
              flip="head:overdue"
              tone="warning"
              action={
                <Chip
                  active
                  data-arrive
                  className="sp-known"
                  aria-pressed={undefined}
                  onClick={(e) => postponeOverdue(originOf(e.currentTarget))}
                >
                  Move all to today
                </Chip>
              }
            >
              <span className="sp-known">Overdue</span>
              <span className="sp-known tnum"> · {view.overdue.length}</span>
            </SectionHeader>
            <TaskGroup
              label="Overdue tasks"
              tasks={view.overdue}
              today={today}
              context="today"
              onOpen={onOpen}
              onReschedule={onReschedule}
              className="wash-gold"
            />
          </section>
        )}
        {view.today.length > 0 && (
          <section aria-label="Today" className="mt-6">
            <SectionHeader flip="head:today">
              Today<span className="sp-known tnum"> · {view.today.length}</span>
            </SectionHeader>
            <TaskGroup
              label="Today's tasks"
              tasks={view.today}
              today={today}
              context="today"
              onOpen={onOpen}
              onReschedule={onReschedule}
            />
          </section>
        )}
        {view.overdue.length === 0 && view.today.length === 0 && (
          <div className="glass wash-lilac mt-6 rounded-list" data-flip="group:empty">
            <div className="sp-ink">
              <EmptyState title="Clear skies" body="Nothing left in orbit today." />
            </div>
          </div>
        )}
        {done.length > 0 && (
          <section aria-label="Completed today" className="mt-6">
            <SectionHeader flip="head:done">
              <button
                type="button"
                aria-expanded={showDone}
                aria-label={`Done today, ${done.length}. ${showDone ? "Hide" : "Show"}`}
                onClick={() => setShowDone(!showDone)}
                className="flex items-center gap-1.5 hover:text-fg"
              >
                <span>
                  Done<span className="sp-known tnum"> · {done.length}</span>
                </span>
                {!showDone && <ChevronDownIcon size={14} />}
              </button>
            </SectionHeader>
            {showDone && (
              <TaskGroup
                label="Completed today"
                tasks={done}
                today={today}
                context="today"
                onOpen={onOpen}
              />
            )}
          </section>
        )}
      </div>
    </Slide>
  );
}

const FIRST_ROWS = 60;
const MORE_ROWS = 80;

/**
 * How many rows of a long list to mount. Starts with the first screenfuls and grows
 * whenever the end comes within reach of the viewport; rows already shown stay mounted,
 * so scrolling remains the browser's own.
 */
function useProgressive(total: number): { limit: number; sentinel: ReactNode } {
  const [limit, setLimit] = useState(FIRST_ROWS);
  const ref = useRef<HTMLDivElement>(null);
  const more = limit < total;
  useEffect(() => {
    const el = ref.current;
    if (!more || !el) return;
    if (typeof IntersectionObserver === "undefined") {
      setLimit(Number.MAX_SAFE_INTEGER);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setLimit((n) => n + MORE_ROWS);
      },
      { rootMargin: "1200px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
    // `limit` re-arms the observer: if the sentinel is still in reach after growing, grow again.
  }, [more, limit]);
  return { limit, sentinel: more ? <div ref={ref} aria-hidden="true" className="h-px" /> : null };
}

/** All: every non-list task grouped by date, undated last. */
export function AllTab({ tasks, today, onOpen, onReschedule }: TabProps) {
  const lingering = useUi((s) => s.lingering);
  const [showCompleted, setShowCompleted] = useShowCompleted("all");
  const groups = useMemo(
    () => allView(showCompleted ? tasks : withLingering(tasks, lingering), today, showCompleted),
    [tasks, lingering, today, showCompleted],
  );

  // A long history is mounted as it is scrolled to, not all at once: a thousand rows are
  // several seconds of work on a phone before the first one could be shown.
  const total = useMemo(() => groups.reduce((n, g) => n + g.tasks.length, 0), [groups]);
  const { limit, sentinel } = useProgressive(total);
  const shown = useMemo(() => {
    if (limit >= total) return groups.map((g) => ({ ...g, count: g.tasks.length }));
    const out: ((typeof groups)[number] & { count: number })[] = [];
    let left = limit;
    for (const g of groups) {
      if (left <= 0) break;
      out.push({ ...g, count: g.tasks.length, tasks: g.tasks.slice(0, left) });
      left -= g.tasks.length;
    }
    return out;
  }, [groups, limit, total]);

  return (
    <Slide order={keyOf(shown.map((g) => g.tasks))}>
      <div data-testid="all-tab">
        {shown.map((g) => (
          <section key={g.key} aria-label={g.label} className="mt-6">
            <SectionHeader tone={g.tone} flip={`head:${g.key}`}>
              {g.label}
              <span className="sp-known tnum"> · {g.count}</span>
            </SectionHeader>
            <TaskGroup
              label={`${g.label} tasks`}
              tasks={g.tasks}
              today={today}
              context="all"
              onOpen={onOpen}
              onReschedule={onReschedule}
              className={g.tone === "warning" ? "wash-gold" : undefined}
            />
          </section>
        ))}
        {sentinel}
        {groups.length === 0 && (
          <div className="glass wash-lilac mt-6 rounded-list">
            <div className="sp-ink">
              <EmptyState title="An open sky" body="Add a task above and it will appear here." />
            </div>
          </div>
        )}
        <ShowCompletedToggle view="all" value={showCompleted} onChange={setShowCompleted} />
      </div>
    </Slide>
  );
}
