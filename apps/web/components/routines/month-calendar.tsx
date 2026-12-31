"use client";

import type { Routine, RoutineLog } from "@stellar/db";
import {
  type DateStr,
  formatLongDate,
  monthGrid,
  monthName,
  toPercent,
  type WeekStart,
  weekdayName,
  weekdayOrder,
} from "@stellar/shared";
import { type CSSProperties, useMemo } from "react";
import { Coming } from "@/components/ui/coming";
import { fractionFor, indexLogs } from "./model";

export interface MonthCalendarProps {
  year: number;
  month: number;
  today: DateStr;
  weekStart: WeekStart;
  routines: Routine[];
  logs: RoutineLog[];
  /** Its days are still on their way: none of them is said to be empty. */
  missing?: boolean;
  coming?: boolean;
  selected: DateStr | null;
  onSelect: (date: DateStr) => void;
}

/**
 * One day. Its ring closes as far as the day was kept; it is only ever full at 100%. Today is
 * gold in outline until everything is done, and solid gold from then on.
 */
function Day({ day, value, today }: { day: number; value: number | null; today: boolean }) {
  return (
    <>
      {today ? (
        <svg width="100%" height="100%" viewBox="-21 -21 42 42" aria-hidden="true">
          <circle className="core" r="19" />
          <circle
            r="19"
            fill="none"
            stroke="var(--sp-accent)"
            strokeOpacity=".28"
            strokeWidth="2.5"
          />
          {value !== null && (
            <circle
              className="a"
              r="19"
              fill="none"
              stroke="var(--sp-champagne)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeOpacity={value > 0 ? 1 : 0}
              pathLength="100"
            />
          )}
        </svg>
      ) : (
        value !== null && (
          <svg width="100%" height="100%" viewBox="-21 -21 42 42" aria-hidden="true">
            <circle r="18" fill="rgba(16,13,40,.6)" stroke="rgba(255,255,255,.1)" strokeWidth="3" />
            {value > 0 && (
              <circle
                className="a"
                r="18"
                fill="none"
                stroke="var(--sp-accent)"
                strokeWidth="3"
                strokeLinecap="round"
                pathLength="100"
              />
            )}
          </svg>
        )
      )}
      <span className="n">{day}</span>
    </>
  );
}

/**
 * The month: every day a ring, and full days in a row joined into a constellation. Today joins
 * the streak behind it in the moment its own ring closes.
 */
export function MonthCalendar({
  year,
  month,
  today,
  weekStart,
  routines,
  logs,
  missing,
  coming,
  selected,
  onSelect,
}: MonthCalendarProps) {
  const weeks = useMemo(() => monthGrid(year, month, weekStart), [year, month, weekStart]);
  const index = useMemo(() => indexLogs(logs), [logs]);
  const fractions = useMemo(() => {
    const map = new Map<DateStr, number | null>();
    for (const week of weeks)
      for (const cell of week)
        if (cell.inMonth)
          map.set(cell.date, missing ? null : fractionFor(routines, index, cell.date));
    return map;
  }, [weeks, routines, index, missing]);

  const full = (date: DateStr | undefined) =>
    date !== undefined && date <= today && (fractions.get(date) ?? 0) >= 0.999;
  const title = `${monthName(month)} ${year}`;

  return (
    <div data-testid="month-calendar">
      <h2 className="flex items-center gap-2 text-title3" aria-live="polite">
        {title}
        {coming && <Coming />}
      </h2>
      <div role="grid" aria-label={title} className="sp-ink sp-month mt-3.5">
        <div role="row" className="grid grid-cols-7">
          {weekdayOrder(weekStart).map((d) => (
            <span
              key={d}
              role="columnheader"
              aria-label={weekdayName(d)}
              className="pb-1 text-center text-[12px] font-semibold text-fg-2"
            >
              {weekdayName(d, true).charAt(0)}
            </span>
          ))}
        </div>
        {weeks.map((week) => (
          <div
            role="row"
            key={week[0]?.date}
            className="mt-2 grid grid-cols-7 justify-items-center"
          >
            {week.map((cell, i) => {
              if (!cell.inMonth) return <span key={cell.date} role="gridcell" aria-hidden="true" />;
              const value = fractions.get(cell.date) ?? null;
              const future = cell.date > today;
              const percent = value === null || future ? null : toPercent(value);
              const isToday = cell.date === today;
              const next = week[i + 1];
              const nextIsToday = next?.date === today && next.inMonth;
              return (
                <button
                  key={cell.date}
                  type="button"
                  role="gridcell"
                  aria-selected={cell.date === selected}
                  aria-current={isToday ? "date" : undefined}
                  aria-label={`${formatLongDate(cell.date)}${percent === null ? (future ? ", upcoming" : ", nothing scheduled") : `, ${percent}% complete`}`}
                  data-date={cell.date}
                  data-percent={percent ?? undefined}
                  data-bone="0.92"
                  data-full={full(cell.date) || undefined}
                  data-today={isToday || undefined}
                  data-ahead={future || undefined}
                  data-selected={(cell.date === selected && !isToday) || undefined}
                  onClick={() => onSelect(cell.date)}
                  className="sp-day tnum"
                  style={{ "--v": future ? 0 : (value ?? 0) } as CSSProperties}
                >
                  {full(cell.date) &&
                    !isToday &&
                    next?.inMonth &&
                    (nextIsToday || full(next.date)) && (
                      <span
                        className="sp-link"
                        aria-hidden="true"
                        data-next={nextIsToday || undefined}
                        data-closed={(nextIsToday && full(today)) || undefined}
                      />
                    )}
                  <Day day={cell.day} value={future ? null : value} today={isToday} />
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
