"use client";

import type { CountdownEvent } from "@stellar/db";
import {
  type Countdown,
  countdown,
  type CountdownUnit,
  countdownUnits,
  type DateStr,
  diffDays,
  eventInstant,
  formatLongDate,
  formatTime,
} from "@stellar/shared";
import { useEffect, useMemo, useState } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { Limb } from "@/components/ui/celestial";
import { cx } from "@/components/ui/cx";
import { DateChip } from "@/components/ui/date-chip";
import type { DateValue } from "@/components/ui/date-picker";
import { EmojiPicker } from "@/components/ui/emoji-picker";
import { TextField } from "@/components/ui/field";
import { PlusIcon } from "@/components/ui/icons";
import { SectionTitle } from "@/components/ui/page";
import { Roll } from "@/components/ui/roll";
import { Sheet } from "@/components/ui/sheet";
import { useIsWide } from "@/components/ui/use-media";
import { settled, useOpened } from "@/lib/client/data/draft";
import { createEvent, deleteEvent, updateEvent } from "@/lib/client/data/events";
import {
  useCollection,
  useTick,
  useTimeZone,
  useToday,
  useWeekStart,
} from "@/lib/client/data/hooks";
import { sampleEvents } from "@/lib/client/data/sample";

const DEFAULT_EMOJI = "📅";
const NAMES: Record<CountdownUnit, [one: string, many: string, short: string]> = {
  years: ["year", "years", "y"],
  months: ["month", "months", "mo"],
  weeks: ["week", "weeks", "w"],
  days: ["day", "days", "d"],
  hours: ["hour", "hours", "h"],
  minutes: ["min", "min", "m"],
  seconds: ["sec", "sec", "s"],
};
const CLOCK: ReadonlySet<CountdownUnit> = new Set(["hours", "minutes", "seconds"]);
const two = (n: number) => String(n).padStart(2, "0");
const unitName = (unit: CountdownUnit, n: number) => NAMES[unit][n === 1 ? 0 : 1];

/** "Thursday, Dec 30, 2027 · 5:00 PM": the year is said once it would not be clear without. */
function when(event: CountdownEvent, today: DateStr): string {
  const year = event.date.slice(0, 4);
  const day =
    year === today.slice(0, 4) || Math.abs(diffDays(today, event.date)) < 300
      ? formatLongDate(event.date)
      : `${formatLongDate(event.date)}, ${year}`;
  return event.time ? `${day} · ${formatTime(event.time)}` : day;
}

/** "in 1 year, 2 months, 3 days, 4 hours" for screen readers: the two or three largest units. */
function spoken(c: Countdown): string {
  if (c.today) return "today";
  return `in ${countdownUnits(c)
    .filter((u) => c[u] > 0)
    .slice(0, 3)
    .map((u) => `${c[u]} ${unitName(u, c[u])}`)
    .join(", ")}`;
}

/** The short form for a row: the two largest units, or a running clock on the last day. */
function brief(c: Countdown): string {
  if (c.today) return "Today";
  const units = countdownUnits(c);
  if (CLOCK.has(units[0]!)) return `${two(c.hours)}:${two(c.minutes)}:${two(c.seconds)}`;
  return units
    .filter((u) => !CLOCK.has(u) && c[u] > 0)
    .slice(0, 2)
    .map((u) => `${c[u]}${NAMES[u][2]}`)
    .join(" ");
}

/** The five largest units, each in a tile of its own, the largest in gold. A phone shows four. */
function Tiles({ c }: { c: Countdown }) {
  return (
    <div
      className="sp-counts flex w-full gap-1.5 md:w-auto md:gap-2"
      aria-hidden="true"
      data-testid="event-tiles"
    >
      {countdownUnits(c)
        .slice(0, 5)
        .map((u, i) => (
          <div
            key={u}
            data-lead={i === 0 || undefined}
            data-bone="box"
            className={cx(
              "sp-count flex h-[74px] min-w-0 flex-1 flex-col items-center justify-center gap-1 md:h-[84px] md:w-[76px] md:flex-none",
              i === 4 && "max-lg:hidden",
            )}
          >
            <span
              data-unit={u}
              className={cx(
                "block overflow-hidden text-[25px] font-semibold leading-[29px] tnum md:text-[31px] md:leading-[34px]",
                i === 0 ? "text-accent" : "text-fg",
              )}
            >
              <Roll value={c[u]} />
            </span>
            <span className="text-[10px] font-semibold uppercase leading-[22px] tracking-[0.03em] text-[#cbc6e6] md:text-[11px] md:leading-5 md:tracking-[0.06em]">
              {unitName(u, c[u])}
            </span>
          </div>
        ))}
    </div>
  );
}

const emojiTile =
  "sp-ink grid shrink-0 place-items-center bg-[rgba(255,255,255,0.09)] leading-none";

/** The next event, large, over the edge of the planet it is on. */
function Featured({
  event,
  c,
  wide,
  today,
  onEdit,
}: {
  event: CountdownEvent;
  c: Countdown;
  wide: boolean;
  today: DateStr;
  onEdit: () => void;
}) {
  return (
    <div className="glass wash-gold mt-3 min-h-[138px] rounded-card-large">
      <Limb size={wide ? 520 : 340} right={wide ? -70 : -130} top={wide ? 40 : 96} />
      <button
        type="button"
        onClick={onEdit}
        aria-label={`${event.name}, ${when(event, today)}, ${spoken(c)}. Edit`}
        data-testid="event-featured"
        className="no-hit flex min-h-[138px] w-full flex-wrap items-center gap-3.5 rounded-[inherit] px-5 pb-[18px] pt-5 text-left md:flex-nowrap md:gap-[18px] md:px-6 md:py-[22px]"
      >
        <span className={cx(emojiTile, "size-14 rounded-[17px] text-[28px]")} aria-hidden="true">
          <span data-bone="tile">{event.emoji}</span>
        </span>
        <span className="sp-ink min-w-0 flex-1 basis-[60%] md:basis-0">
          <span className="eyebrow block text-accent">Next up</span>
          <span
            dir="auto"
            className="block truncate text-[24px] font-semibold leading-[30px] tracking-[-0.014em] text-fg"
          >
            {event.name}
          </span>
          <span className="block text-[14px] leading-[18px] text-[#cbc6e6]">
            {when(event, today)}
          </span>
        </span>
        <span className="sp-ink w-full md:w-auto">
          {c.today ? (
            <span className="sp-counts flex w-full md:w-auto" data-one="" data-testid="event-today">
              <span
                data-lead=""
                className="sp-count flex h-[74px] flex-1 items-center justify-center text-[31px] font-semibold tracking-[-0.02em] text-accent md:h-[84px] md:px-9"
              >
                Today
              </span>
            </span>
          ) : (
            <Tiles c={c} />
          )}
        </span>
      </button>
    </div>
  );
}

const LESSER_WASH = ["wash-lilac", "wash-rose", "wash-blue", "wash-mint"] as const;

/** Every other event. */
function Lesser({
  event,
  c,
  index,
  today,
  onEdit,
}: {
  event: CountdownEvent;
  c: Countdown;
  index: number;
  today: DateStr;
  onEdit: () => void;
}) {
  return (
    <div
      className={cx("sp-tile glass rounded-card", LESSER_WASH[index % 4], c.past && "opacity-55")}
    >
      <button
        type="button"
        onClick={onEdit}
        aria-label={`${event.name}, ${when(event, today)}, ${c.past ? "passed" : spoken(c)}. Edit`}
        data-testid="event-item"
        className="no-hit flex w-full items-center gap-3.5 rounded-[inherit] px-[18px] py-3.5 text-left"
      >
        <span
          className={cx(emojiTile, "size-[42px] rounded-[13px] text-[21px]")}
          aria-hidden="true"
        >
          <span data-bone="tile">{event.emoji}</span>
        </span>
        <span className="sp-ink min-w-0 flex-1">
          <span dir="auto" className="block truncate text-fg">
            {event.name}
          </span>
          <span className="block text-[13px] leading-[18px] text-fg-2">{when(event, today)}</span>
        </span>
        <span
          className={cx(
            "sp-ink shrink-0 text-right font-semibold tnum",
            c.past ? "text-fg-2" : "text-fg",
          )}
          aria-hidden="true"
        >
          {c.past ? "Passed" : brief(c)}
        </span>
      </button>
    </div>
  );
}

function EventSheet({
  open,
  onOpenChange,
  event: current,
  today,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  event: CountdownEvent | null;
  today: DateStr;
}) {
  const event = useOpened(open, current);
  const weekStart = useWeekStart();
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState(DEFAULT_EMOJI);
  const [date, setDate] = useState<DateValue>({ date: null, time: null });

  useEffect(() => {
    if (!open) return;
    setName(event?.name ?? "");
    setEmoji(event?.emoji ?? DEFAULT_EMOJI);
    setDate({ date: event?.date ?? null, time: event?.time?.slice(0, 5) ?? null });
  }, [open, event]);

  const ready = Boolean(name.trim() && date.date);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || !date.date) return;
    const input = { name: name.trim(), emoji, date: date.date, time: date.time };
    if (event) updateEvent(event.id, settled("sp_events", event, input));
    else createEvent(input);
    onOpenChange(false);
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={event ? "Edit event" : "New event"}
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
              placeholder="A date or a deadline"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DateChip
            beside
            required
            value={date}
            onChange={setDate}
            today={today}
            weekStart={weekStart}
            label="Date"
          />
          {!date.date && (
            <span className="text-footnote text-fg-2">Pick the day to count down to.</span>
          )}
        </div>
        <div className="flex gap-3">
          {event && (
            <Button
              variant="danger"
              size="lg"
              onClick={() => {
                deleteEvent(event.id);
                onOpenChange(false);
              }}
            >
              Delete
            </Button>
          )}
          <Button type="submit" variant="primary" size="lg" className="flex-1" disabled={!ready}>
            {event ? "Save" : "Add event"}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

/**
 * Upcoming events: dates and deadlines counted down live, in the owner's time zone. The
 * nearest one is shown large; the rest follow in order, and ones that have passed sink to
 * the end until they are deleted.
 */
export function UpcomingEvents() {
  const { rows, loading } = useCollection("sp_events");
  const tz = useTimeZone();
  const today = useToday();
  const wide = useIsWide();
  const now = useTick(1000, rows.length > 0, 0);
  const [editing, setEditing] = useState<CountdownEvent | "new" | null>(null);

  const ordered = useMemo(
    () =>
      (loading ? sampleEvents(today) : [...rows]).sort(
        (a, b) => eventInstant(a, tz) - eventInstant(b, tz),
      ),
    [rows, loading, today, tz],
  );
  const counted = ordered.map((event) => ({ event, c: countdown(now, event, tz) }));
  const upcoming = counted.filter((x) => !x.c.past);
  const passed = counted.filter((x) => x.c.past).reverse();
  const [next, ...later] = upcoming;
  const rest = [...later, ...passed];

  return (
    <section aria-labelledby="events-title" data-testid="upcoming-events">
      <SectionTitle
        id="events-title"
        action={
          <IconButton label="New event" size={36} onClick={() => setEditing("new")}>
            <PlusIcon size={18} />
          </IconButton>
        }
      >
        Upcoming events
      </SectionTitle>
      {ordered.length === 0 ? (
        <p className="glass mt-3 rounded-card px-6 py-5 text-subhead text-fg-2">
          Nothing to count down to yet. Add a date or a deadline and watch it approach.
        </p>
      ) : (
        <>
          {next && (
            <Featured
              event={next.event}
              c={next.c}
              wide={wide}
              today={today}
              onEdit={() => setEditing(next.event)}
            />
          )}
          {rest.length > 0 && (
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
              {rest.map(({ event, c }, i) => (
                <Lesser
                  key={event.id}
                  event={event}
                  c={c}
                  index={i}
                  today={today}
                  onEdit={() => setEditing(event)}
                />
              ))}
            </div>
          )}
        </>
      )}
      <EventSheet
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        event={editing === "new" ? null : editing}
        today={today}
      />
    </section>
  );
}
