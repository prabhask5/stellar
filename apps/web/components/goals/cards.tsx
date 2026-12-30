"use client";

import { timeProgress, toPercent } from "@stellar/shared";
import { useMemo, useState } from "react";
import { Link } from "@/components/ui/link";
import { ProgressBar } from "@/components/ui/progress";
import { useCollection, useMinute, useSettings } from "@/lib/client/data/hooks";
import { serverNow } from "@/lib/client/session";

const SAMPLE_QUOTE = {
  text: "Somewhere, something incredible is waiting to be known.",
  author: "Carl Sagan",
};

/** A quote chosen at random each time the page is opened, over a nebula that never stops drifting. */
export function QuoteCard() {
  const { rows, loading } = useCollection("sp_quotes");
  // One random draw per visit; it stays put while the page is open.
  const [seed] = useState(() => Math.random());
  const quote = loading
    ? SAMPLE_QUOTE
    : rows.length > 0
      ? rows[Math.floor(seed * rows.length) % rows.length]
      : null;
  return (
    <section
      aria-label="Quote"
      className="glass flex min-h-[92px] rounded-card px-[26px] pb-[22px] pt-[26px]"
      data-testid="quote-card"
    >
      <span className="sp-nebula" aria-hidden="true">
        <i />
      </span>
      {quote && (
        <figure className="sp-ink flex flex-col justify-between gap-5">
          <blockquote className="text-balance [overflow-wrap:anywhere] text-[23px] font-medium leading-[31px] tracking-[-0.016em] text-fg">
            “{quote.text}”
          </blockquote>
          {quote.author && (
            <figcaption className="text-[13px] leading-[18px] text-[#d8d2f2]">
              {quote.author}
            </figcaption>
          )}
        </figure>
      )}
    </section>
  );
}

const ROWS = [
  { key: "day", label: "Day", color: "var(--sp-accent)", sample: 0.4 },
  { key: "week", label: "Week", color: "var(--sp-peach)", sample: 0.5 },
  { key: "month", label: "Month", color: "var(--sp-rose)", sample: 0.6 },
  { key: "year", label: "Year", color: "var(--sp-lilac)", sample: 0.7 },
  { key: "life", label: "Life", color: "var(--sp-azure)", sample: 0.36 },
] as const;

/** Day, Week, Month, Year and Life progress in the owner's time zone and week start. */
export function TimeProgressCard() {
  const settings = useSettings();
  const minute = useMinute();
  const progress = useMemo(() => {
    if (!settings) return null;
    return timeProgress(
      minute || serverNow(),
      settings.timezone,
      settings.week_start,
      settings.birthdate,
      settings.lifespan_years,
    );
  }, [settings, minute]);

  return (
    <section
      aria-label="Time progress"
      className="glass rounded-card px-6 py-[22px]"
      data-testid="time-card"
    >
      <div className="sp-ink flex flex-col gap-[15px]">
        {ROWS.map((row) => {
          const value = progress ? progress[row.key] : row.sample;
          return (
            <div key={row.key} className="flex items-center gap-4">
              <span className="w-[46px] shrink-0 whitespace-nowrap text-fg-2">{row.label}</span>
              {value === null ? (
                <Link href="/settings#general" className="text-accent hover:underline">
                  Add your birthdate
                </Link>
              ) : (
                <>
                  <ProgressBar
                    value={value}
                    color={row.color}
                    label={`${row.label} progress`}
                    className="flex-1"
                  />
                  <span className="w-[42px] shrink-0 text-right font-semibold text-fg tnum">
                    {toPercent(value)}%
                  </span>
                </>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
