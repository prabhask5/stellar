"use client";

import type { Task, TaskList } from "@stellar/db";
import { type DateStr, formatLongDate } from "@stellar/shared";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DateSheet } from "@/components/ui/date-chip";
import { Page, PageTitle } from "@/components/ui/page";
import { SegmentedControl } from "@/components/ui/segmented";
import { useIsDesktop, useMounted } from "@/components/ui/use-media";
import { closedList, openedList } from "@/lib/client/back";
import { useCollection, useToday, useWaiting, useWeekStart } from "@/lib/client/data/hooks";
import { sampleTasks } from "@/lib/client/data/sample";
import { updateTask } from "@/lib/client/data/tasks";
import { useUi } from "@/lib/client/ui-store";
import { CalendarTab } from "./calendar-tab";
import { ListSheet } from "./list-detail";
import { TaskListsPanel } from "./lists";
import { QuickAddBar } from "./quick-add";
import { TaskSheet } from "./task-sheet";
import { AllTab, TodayTab } from "./views";

type Tab = "today" | "all" | "calendar" | "lists";
const TABS: { value: Tab; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "all", label: "All" },
  { value: "calendar", label: "Calendar" },
  { value: "lists", label: "Lists" },
];

export function TasksPage() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const mounted = useMounted();
  const desktop = useIsDesktop();
  const today = useToday();
  const weekStart = useWeekStart();
  const { rows, loading } = useCollection("sp_tasks");
  const { rows: lists, loading: listsLoading } = useCollection("sp_task_lists");
  // Until the first answer the page is laid out with sample rows nobody sees (see Page).
  const waiting = useWaiting(loading, listsLoading);
  const tasks = useMemo(() => (waiting ? sampleTasks(today) : rows), [waiting, rows, today]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [calendarDate, setCalendarDate] = useState<DateStr | null>(null);

  const rawTab = params.get("tab") as Tab | null;
  // On desktop the lists live in the right column, so "lists" is not a tab there.
  const tab: Tab =
    rawTab && TABS.some((t) => t.value === rawTab) && !(desktop && rawTab === "lists")
      ? rawTab
      : "today";
  const listId = params.get("list");
  const sortedLists = useMemo(
    () => [...lists].sort((a, b) => a.sort_order - b.sort_order),
    [lists],
  );
  const openList = listId ? (lists.find((l) => l.id === listId) ?? null) : null;
  const selectedDate = calendarDate ?? today;

  const navigate = useCallback(
    (next: { tab?: Tab; list?: string | null }, replace = false) => {
      const q = new URLSearchParams(params.toString());
      if (next.tab !== undefined) {
        if (next.tab === "today") q.delete("tab");
        else q.set("tab", next.tab);
      }
      if (next.list !== undefined) {
        if (next.list) q.set("list", next.list);
        else q.delete("list");
      }
      const url = q.size ? `${pathname}?${q}` : pathname;
      if (replace) {
        router.replace(url, { scroll: false });
        return;
      }
      // Opening a list is a new history entry (so Back, and the system's back swipe, return to
      // the lists); everything else replaces nothing and scrolls nowhere.
      if (next.list === null) {
        if (!closedList()) router.replace(url, { scroll: false });
        return;
      }
      if (next.list) openedList(`?${q}`);
      router.push(url, { scroll: false });
    },
    [params, pathname, router],
  );

  // Home-screen shortcut "New task" opens here with ?new=1: put the cursor in quick add.
  const wantsNew = params.get("new") === "1";
  useEffect(() => {
    if (!wantsNew || !mounted) return;
    const t = setTimeout(() => useUi.getState().focusQuickAdd(), 150);
    return () => clearTimeout(t);
  }, [wantsNew, mounted]);

  const openTask = tasks.find((t) => t.id === openId) ?? null;
  const rescheduleTask = tasks.find((t) => t.id === rescheduleId) ?? null;
  const onOpen = useCallback((t: Task) => setOpenId(t.id), []);
  const onReschedule = useCallback((t: Task) => setRescheduleId(t.id), []);
  const onOpenList = useCallback((l: TaskList) => navigate({ list: l.id }), [navigate]);

  const tabs = desktop ? TABS.filter((t) => t.value !== "lists") : TABS;
  const defaultDate = tab === "today" ? today : tab === "calendar" ? selectedDate : null;
  const shared = { tasks, today, onOpen, onReschedule };
  const closeList = useCallback(() => {
    // The system's own back gesture may already have left this screen.
    if (new URLSearchParams(window.location.search).has("list")) navigate({ list: null });
  }, [navigate]);

  return (
    <Page waiting={waiting}>
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_304px] lg:items-start lg:gap-9">
        <div className="min-w-0">
          <header
            data-page-head
            className="mb-[18px] flex flex-col gap-[18px] lg:mb-[22px] lg:flex-row lg:items-start lg:justify-between lg:gap-5"
          >
            <div>
              <p className="eyebrow text-fg-2">{mounted ? formatLongDate(today) : "\u00a0"}</p>
              <PageTitle>Tasks</PageTitle>
            </div>
            <SegmentedControl
              label="Task view"
              value={tab}
              onChange={(t) => navigate({ tab: t }, true)}
              options={tabs}
              fit={desktop ? "content" : "equal"}
            />
          </header>
          {tab !== "lists" && (
            <QuickAddBar
              today={today}
              weekStart={weekStart}
              lists={sortedLists}
              defaultDate={defaultDate}
              shortcut
              className="max-lg:-mt-1"
            />
          )}
          {tab === "today" ? (
            <TodayTab {...shared} />
          ) : tab === "all" ? (
            <AllTab {...shared} />
          ) : tab === "calendar" ? (
            <CalendarTab
              {...shared}
              weekStart={weekStart}
              selected={selectedDate}
              onSelect={setCalendarDate}
            />
          ) : (
            <TaskListsPanel onOpen={onOpenList} columns={3} />
          )}
        </div>
        {desktop && (
          <aside>
            <TaskListsPanel onOpen={onOpenList} />
          </aside>
        )}
      </div>

      <ListSheet
        list={openList}
        tasks={tasks}
        lists={sortedLists}
        today={today}
        weekStart={weekStart}
        onClose={closeList}
        onOpen={onOpen}
      />
      <TaskSheet
        task={openTask}
        onClose={() => setOpenId(null)}
        lists={sortedLists}
        today={today}
        weekStart={weekStart}
      />
      <DateSheet
        open={rescheduleTask !== null}
        onOpenChange={(o) => !o && setRescheduleId(null)}
        title="Reschedule"
        value={{
          date: rescheduleTask?.due_date ?? null,
          time: rescheduleTask?.due_time ? rescheduleTask.due_time.slice(0, 5) : null,
        }}
        onChange={(v) =>
          rescheduleTask && updateTask(rescheduleTask.id, { due_date: v.date, due_time: v.time })
        }
        today={today}
        weekStart={weekStart}
      />
    </Page>
  );
}
