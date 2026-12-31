"use client";

import type { RoutineLog } from "@stellar/db";
import { addMonths, type DateStr, endOfMonth, parts, toDateStr } from "@stellar/shared";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { IconButton } from "@/components/ui/button";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/ui/icons";
import { Page, PageHeader } from "@/components/ui/page";
import { Sheet } from "@/components/ui/sheet";
import { useIsDesktop, useMounted } from "@/components/ui/use-media";
import { upsertRow } from "@/lib/client/cache";
import { logsSince } from "@/lib/client/data/core";
import { logsBetween } from "@/lib/client/data/older";
import { useCollection, useReady, useToday, useWeekStart } from "@/lib/client/data/hooks";
import { sampleRoutines } from "@/lib/client/data/sample";
import { DayPanel, dayTitle } from "./day-panel";
import { ManageRoutines } from "./manage";
import { MonthCalendar } from "./month-calendar";

/** Logs older than the cached window are loaded on demand for the month being viewed and merged into the cache. */
function useOlderLogs(
  from: DateStr,
  to: DateStr,
  today: DateStr,
): { older: readonly RoutineLog[]; missing: boolean; coming: boolean } {
  const ready = useReady((s) => s.ready);
  const needed = from < logsSince(today);
  const q = useQuery({
    queryKey: ["logs_range", from, to],
    enabled: ready && needed,
    staleTime: 5 * 60_000,
    queryFn: () => logsBetween(from, to),
  });
  useEffect(() => {
    for (const log of q.data ?? []) upsertRow("sp_routine_logs", log);
  }, [q.data]);
  return { older: q.data ?? NONE, missing: needed && !q.data, coming: !q.data && q.isFetching };
}
const NONE: readonly RoutineLog[] = [];

export function RoutinesPage() {
  const mounted = useMounted();
  const desktop = useIsDesktop();
  const today = useToday();
  const weekStart = useWeekStart();
  const { rows: routines, loading } = useCollection("sp_routines");
  const { rows: loaded, loading: logsLoading } = useCollection("sp_routine_logs");
  const waiting = !mounted || loading || logsLoading;
  const sorted = useMemo(
    () =>
      waiting ? sampleRoutines(today) : [...routines].sort((a, b) => a.sort_order - b.sort_order),
    [waiting, today, routines],
  );
  const [cursor, setCursor] = useState<{ year: number; month: number } | null>(null);
  const [selected, setSelected] = useState<DateStr | null>(null);
  const [sheetDate, setSheetDate] = useState<DateStr | null>(null);

  const view = cursor ?? { year: parts(today).year, month: parts(today).month };
  const first = toDateStr(view.year, view.month, 1);
  const { older, missing, coming } = useOlderLogs(first, endOfMonth(first), today);
  // A refresh of what is kept takes the older ones out of it again: they stay on the page.
  const logs = useMemo(() => {
    if (waiting) return [];
    if (older.length === 0) return loaded;
    const here = new Set(loaded.map((log) => `${log.routine_id}:${log.date}`));
    return [...loaded, ...older.filter((log) => !here.has(`${log.routine_id}:${log.date}`))];
  }, [waiting, loaded, older]);

  const shift = (delta: number) => {
    const next = parts(addMonths(first, delta));
    setCursor({ year: next.year, month: next.month });
  };

  const onSelect = (date: DateStr) => {
    if (desktop) setSelected(date);
    else if (date === today) setSelected(null);
    else setSheetDate(date);
  };

  // Phones always show today's panel inline (other days open in a sheet); desktop shows the selected day.
  const inlineDate = desktop ? (selected ?? today) : today;

  return (
    <Page waiting={waiting}>
      <PageHeader
        title="Routines"
        actions={
          <>
            <IconButton label="Previous month" size={36} onClick={() => shift(-1)}>
              <ChevronLeftIcon size={18} />
            </IconButton>
            <IconButton label="Next month" size={36} onClick={() => shift(1)}>
              <ChevronRightIcon size={18} />
            </IconButton>
          </>
        }
      />
      {/* One shrinkable column on phones: without minmax(0, 1fr) a grid track is as wide as its
          widest content, and WebKit then lays the calendar out wider than the screen. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="glass wash-lilac min-w-0 rounded-card px-3 py-[18px] md:px-6 md:pb-6 md:pt-[22px]">
          <MonthCalendar
            year={view.year}
            month={view.month}
            today={today}
            weekStart={weekStart}
            routines={sorted}
            logs={logs}
            missing={missing}
            coming={coming}
            selected={desktop ? inlineDate : null}
            onSelect={onSelect}
          />
        </section>
        <DayPanel date={inlineDate} today={today} routines={sorted} logs={logs} />
      </div>
      <div className="mt-[26px]">
        <ManageRoutines routines={sorted} logs={logs} today={today} weekStart={weekStart} />
      </div>

      <Sheet
        open={sheetDate !== null}
        onOpenChange={(o) => !o && setSheetDate(null)}
        title={sheetDate ? dayTitle(sheetDate, today) : "Day"}
      >
        {sheetDate && (
          <DayPanel date={sheetDate} today={today} routines={sorted} logs={logs} bare />
        )}
      </Sheet>
    </Page>
  );
}
