"use client";

import type { FocusSession, FocusState } from "@stellar/db";
import {
  addDays,
  formatDuration,
  formatShortDate,
  isBlockingActive,
  phaseLabel,
  todayIn,
} from "@stellar/shared";
import { useQuery } from "@tanstack/react-query";
import { type CSSProperties, useEffect, useMemo, useState } from "react";
import { cx } from "@/components/ui/cx";
import { SectionHeader } from "@/components/ui/grouped-list";
import { queryClient } from "@/lib/client/cache";
import { focusStats } from "@/lib/client/data/focus-stats";
import { sampleSessions, sampleStats } from "@/lib/client/data/sample";
import { useReady, useTimeZone, useToday } from "@/lib/client/data/hooks";
import { serverNow } from "@/lib/client/session";
import { phaseColor } from "./timer";

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="sp-stat min-w-0 !rounded-[15px] px-2.5 py-3 md:px-3.5">
      <p className="text-[13px] text-fg-2">{label}</p>
      <p className="mt-0.5 truncate text-[17px] font-semibold leading-[26px] tracking-tight text-fg tnum md:text-[20px] md:tracking-normal">
        {value}
      </p>
    </div>
  );
}

function clock(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export interface FocusStatsProps {
  state: FocusState;
  sessions: FocusSession[];
  days: 7 | 30;
  /** Laid out with sample numbers nobody sees while the real ones load. */
  waiting?: boolean;
}

/** Today's focus minutes, a 7- or 30-day chart, the daily streak, and the recent session log. */
export function FocusStats({ state, sessions: known, days, waiting }: FocusStatsProps) {
  const ready = useReady((s) => s.ready);
  const tz = useTimeZone();
  const today = useToday();
  const { data } = useQuery({ ...focusStats, enabled: ready });
  const stats = waiting ? sampleStats(today) : data;
  const sessions = waiting ? sampleSessions(today) : known;

  // Finished phases change the totals.
  const lastSession = known[0]?.id;
  useEffect(() => {
    if (lastSession) void queryClient.invalidateQueries({ queryKey: ["focus_stats"] });
  }, [lastSession]);

  // Add the phase in flight so "today" moves while you focus.
  const liveMinutes = useMemo(() => {
    if (state.phase !== "focus" || !isBlockingActive(state) || !state.phase_total_ms) return 0;
    const remaining =
      state.status === "running" && state.phase_ends_at
        ? Math.max(0, Date.parse(state.phase_ends_at) - serverNow())
        : (state.paused_remaining_ms ?? 0);
    return Math.max(0, state.phase_total_ms - remaining) / 60_000;
  }, [state]);

  const series = useMemo(() => (stats?.days ?? []).slice(-days), [stats, days]);
  const max = Math.max(25, ...series.map((d) => d.minutes));
  const todayMinutes = (stats?.today === today ? stats.today_minutes : 0) + liveMinutes;
  const [more, setMore] = useState(false);
  const recent = sessions.slice(0, more ? 12 : 4);

  return (
    <section aria-label="Stats" data-testid="focus-stats">
      <div className="glass wash-lilac rounded-card px-5 py-[18px]">
        <div className="sp-ink">
          <div className="grid grid-cols-3 gap-2">
            <Tile label="Today" value={formatDuration(todayMinutes)} />
            <Tile
              label="Streak"
              value={
                stats ? (stats.streak_days === 1 ? "1 day" : `${stats.streak_days} days`) : "…"
              }
            />
            <Tile
              label="All time"
              value={stats ? formatDuration(stats.total_minutes + liveMinutes) : "…"}
            />
          </div>
          <div
            className={cx(
              "sp-week mt-[18px] flex h-[150px] items-end",
              days === 7 ? "gap-2.5" : "gap-[3px]",
            )}
            role="img"
            aria-label={`Focus minutes for the last ${days} days`}
            data-testid="focus-chart"
          >
            {series.map((d) => {
              const minutes = d.date === today ? d.minutes + liveMinutes : d.minutes;
              return (
                <div
                  key={d.date}
                  data-now={d.date === today || undefined}
                  data-zero={minutes <= 0 || undefined}
                  className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2 text-[12px] leading-5 text-fg-2"
                  title={`${formatShortDate(d.date, today)}: ${formatDuration(minutes)}`}
                >
                  <i
                    data-bone="block"
                    className="transition-[height] duration-[350ms] ease-out"
                    style={{ height: `${Math.max(3, (minutes / max) * 82)}%` }}
                    data-minutes={Math.round(minutes)}
                  />
                  {days === 7 && (
                    <span>
                      {new Date(`${d.date}T00:00:00Z`).toLocaleDateString("en-US", {
                        weekday: "narrow",
                        timeZone: "UTC",
                      })}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        {/* The wrapper is what hides this: a table's caption is not clipped by rules on the table itself. */}
        <div className="sr-only">
          <table>
            <caption>Focus minutes per day</caption>
            <tbody>
              {series.map((d) => (
                <tr key={d.date}>
                  <th scope="row">{formatShortDate(d.date, today)}</th>
                  <td>{Math.round(d.minutes)} minutes</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <SectionHeader className="mt-6">Recent sessions</SectionHeader>
      {recent.length === 0 ? (
        <p className="glass rounded-list px-5 py-5 text-subhead text-fg-2">
          No sessions yet. Your first focus phase will appear here.
        </p>
      ) : (
        <div className="glass rounded-list">
          <ul
            className="sp-ink sp-lines overflow-clip rounded-[inherit]"
            aria-label="Recent sessions"
            data-testid="session-log"
          >
            {recent.map((s) => {
              const day = todayIn(tz, Date.parse(s.ended_at));
              return (
                <li
                  key={s.id}
                  className="sp-row flex min-h-[54px] items-center gap-3.5 pl-5 pr-[18px]"
                >
                  <span
                    className="sp-dot"
                    data-bone="0.92"
                    style={
                      {
                        "--c": s.completed ? phaseColor(s.phase) : "#8d87b4",
                      } as CSSProperties
                    }
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-fg">{phaseLabel(s.phase)}</span>
                    <span className="block truncate text-[13px] leading-[18px] text-fg-2 tnum">
                      {day === today
                        ? "Today"
                        : day === addDays(today, -1)
                          ? "Yesterday"
                          : formatShortDate(day, today)}
                      , {clock(s.started_at, tz)} · {formatDuration(s.actual_seconds / 60)}
                    </span>
                  </span>
                  <span
                    className={cx(
                      "shrink-0 text-[13px] leading-[18px]",
                      s.completed ? "text-mint" : "text-fg-2",
                    )}
                  >
                    {s.completed ? "Completed" : "Ended early"}
                  </span>
                </li>
              );
            })}
          </ul>
          {!more && sessions.length > 4 && (
            <button
              type="button"
              onClick={() => setMore(true)}
              className="sp-ink flex min-h-11 w-full items-center px-5 text-[13px] text-accent"
            >
              Show more
            </button>
          )}
        </div>
      )}
    </section>
  );
}
