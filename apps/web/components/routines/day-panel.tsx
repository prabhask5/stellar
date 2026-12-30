"use client";

import type { Routine, RoutineLog } from "@stellar/db";
import {
  type DateStr,
  formatAmount,
  formatShortDate,
  toPercent,
  weekdayName,
  dayOfWeek,
} from "@stellar/shared";
import { originOf } from "@stellar/universe/bus";
import { type CSSProperties, useMemo } from "react";
import { AmountLabel } from "@/components/ui/amount";
import { Checkbox } from "@/components/ui/checkbox";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/page";
import { ProgressBar } from "@/components/ui/progress";
import { Roll } from "@/components/ui/roll";
import { Stepper } from "@/components/ui/stepper";
import { setRoutineLog } from "@/lib/client/data/routines";
import { type DayInstance, fractionFor, indexLogs, instancesFor } from "./model";

export function dayTitle(date: DateStr, today: DateStr): string {
  const short = formatShortDate(date, today);
  if (date === today) return "Today";
  return `${weekdayName(dayOfWeek(date))}, ${short}`;
}

const Emoji = ({ children }: { children: string | null }) =>
  children ? (
    <span className="mr-2" data-bone="tile" aria-hidden="true">
      {children}
    </span>
  ) : null;

function InstanceRow({
  instance,
  date,
  disabled,
}: {
  instance: DayInstance;
  date: DateStr;
  disabled: boolean;
}) {
  const { routine, completed, amount } = instance;
  const label = routine.name;
  if (routine.type === "todo") {
    return (
      <div
        className="sp-row flex min-h-[66px] items-center gap-1.5 pl-2 pr-[18px]"
        data-testid="routine-row"
        data-routine={label}
        data-flip={`routine:${routine.id}`}
      >
        <Checkbox
          checked={completed}
          disabled={disabled}
          label={completed ? `Mark “${label}” as not done` : `Complete “${label}”`}
          onChange={(checked, el) =>
            setRoutineLog(routine.id, date, { completed: checked }, originOf(el))
          }
        />
        <span className="flex min-w-0 flex-1 gap-1.5 py-2 text-fg">
          <Emoji>{routine.emoji}</Emoji>
          <span dir="auto" className="truncate">
            {label}
          </span>
        </span>
      </div>
    );
  }
  const total = routine.total_amount ?? 0;
  return (
    <div
      className="sp-row flex min-h-[66px] items-center gap-1.5 pl-5 pr-[18px]"
      data-testid="routine-row"
      data-routine={label}
      data-flip={`routine:${routine.id}`}
    >
      <div className="min-w-0 flex-1 py-2">
        <p className="flex min-w-0 items-baseline gap-1">
          <span dir="auto" className="truncate text-fg">
            <Emoji>{routine.emoji}</Emoji>
            {label}
          </span>
          <AmountLabel
            current={amount}
            total={routine.total_amount}
            unit={routine.unit}
            unitClassName="hidden max-w-[12ch] truncate align-bottom md:inline-block"
            label={label}
            onSet={
              disabled
                ? undefined
                : (v, el) => setRoutineLog(routine.id, date, { amount: v }, originOf(el))
            }
          />
        </p>
        <div className="mr-[18px] mt-[9px]">
          <ProgressBar
            value={total > 0 ? amount / total : 0}
            label={`${label} progress`}
            valueText={`${formatAmount(amount)} of ${formatAmount(total)}${routine.unit ? ` ${routine.unit}` : ""}`}
          />
        </div>
      </div>
      {!disabled && (
        <Stepper
          label={label}
          value={amount}
          unit={routine.unit}
          onStep={(delta, el) =>
            setRoutineLog(routine.id, date, { amount: Math.max(0, amount + delta) }, originOf(el))
          }
        />
      )}
    </div>
  );
}

/**
 * The day's colour: from rose at nothing done, through peach and honey, to mint at everything
 * done. Mixed in OKLCH so the steps in between stay as soft as the ends.
 */
function toneStyle(percent: number): CSSProperties {
  const tone =
    percent < 50
      ? `color-mix(in oklch, var(--sp-peach) ${percent * 2}%, var(--sp-coral))`
      : `color-mix(in oklch, var(--sp-mint) ${(percent - 50) * 2}%, var(--sp-honey))`;
  return { "--tone": tone } as CSSProperties;
}

/** How much of the day is done: the count, a large number, and a bar the width of the card. */
function DaySummary({
  title,
  percent,
  done,
  total,
}: {
  title: string | null;
  percent: number;
  done: number;
  total: number;
}) {
  return (
    <div className="px-[18px] pb-3.5" data-testid="day-summary">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          {title && <h2 className="truncate text-title3">{title}</h2>}
          <p className="text-[13px] leading-[18px] text-fg-2 tnum">
            <Roll value={done} /> of {total} done
          </p>
        </div>
        <span
          className="text-[44px] font-semibold leading-[44px] tracking-[-0.035em] text-(--tone) tnum"
          aria-label={`${percent}% complete`}
          data-testid="day-percent"
        >
          <Roll value={percent} />
          <span className="text-[22px] font-medium">%</span>
        </span>
      </div>
      <ProgressBar
        value={percent / 100}
        label="Routines done"
        valueText={percent === 100 ? "All done" : `${done} of ${total} done`}
        color="var(--tone)"
        className="mt-3"
      />
    </div>
  );
}

export interface DayPanelProps {
  date: DateStr;
  today: DateStr;
  routines: Routine[];
  logs: RoutineLog[];
  /** Hide the heading when the panel is inside a sheet that already has a title. */
  bare?: boolean;
}

/**
 * One day's routines with a live summary, on glass that takes the day's colour. Past days are
 * editable; future days are a preview.
 */
export function DayPanel({ date, today, routines, logs, bare }: DayPanelProps) {
  const index = useMemo(() => indexLogs(logs), [logs]);
  const instances = useMemo(() => instancesFor(routines, index, date), [routines, index, date]);
  const fraction = useMemo(() => fractionFor(routines, index, date), [routines, index, date]);
  const future = date > today;
  const percent = fraction === null || future ? null : toPercent(fraction);
  const done = instances.filter((i) => i.completed).length;
  const title = bare ? null : dayTitle(date, today);

  const body = (
    <div className="sp-ink">
      {percent !== null ? (
        <DaySummary title={title} percent={percent} done={done} total={instances.length} />
      ) : (
        <div className="flex items-center justify-between px-[18px] pb-2">
          {title && <h2 className="text-title3">{title}</h2>}
          {future && instances.length > 0 && (
            <span className="text-footnote text-fg-2">Scheduled</span>
          )}
        </div>
      )}
      {instances.length === 0 ? (
        <EmptyState
          title={routines.length === 0 ? "No routines yet" : "A free day"}
          body={routines.length === 0 ? "Add one below." : "Nothing is scheduled."}
        />
      ) : (
        <div className="sp-lines">
          {instances.map((i) => (
            <InstanceRow key={i.routine.id} instance={i} date={date} disabled={future} />
          ))}
        </div>
      )}
    </div>
  );
  const tone = percent === null ? undefined : toneStyle(percent);
  const shared = {
    "data-testid": "day-panel",
    "data-date": date,
    "data-percent": percent ?? undefined,
    style: tone,
  };
  if (bare)
    return (
      <div {...shared} className="-mx-3">
        {body}
      </div>
    );
  return (
    <section
      {...shared}
      className={cx("glass min-w-0 rounded-card px-1.5 pb-2 pt-[22px]", tone && "day-panel")}
    >
      {body}
    </section>
  );
}
