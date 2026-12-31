"use client";

import type { CountdownEvent, Task } from "@stellar/db";
import {
  type DateStr,
  diffDays,
  eventInstant,
  formatDuration,
  formatLongDate,
  greetingFor,
  isBlockingActive,
  nextDue,
  todayIn,
  todayStats,
  toPercent,
  zonedParts,
} from "@stellar/shared";
import type { Reach } from "@stellar/universe/modes";
import {
  getUniverseState,
  onUniverseState,
  sendStageInput,
  setUniverseState,
} from "@stellar/universe/state";
import {
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Link } from "@/components/ui/link";
import { Slide } from "@/components/light/slide";
import { TaskRow } from "@/components/tasks/task-row";
import { Arc, Limb, Orbit } from "@/components/ui/celestial";
import { cx } from "@/components/ui/cx";
import { GlassCard } from "@/components/ui/glass-card";
import { GearIcon } from "@/components/ui/icons";
import { EmptyState, Page, PageHeader } from "@/components/ui/page";
import { Roll } from "@/components/ui/roll";
import { SegmentedControl } from "@/components/ui/segmented";
import { useMounted } from "@/components/ui/use-media";
import { withLingering } from "@/lib/client/complete";
import {
  useCollection,
  useFocus,
  useMinute,
  useTimeZone,
  useToday,
  useWaiting,
} from "@/lib/client/data/hooks";
import { dayFraction } from "@/lib/client/data/routines";
import { sampleEvents, sampleTasks } from "@/lib/client/data/sample";
import { serverNow } from "@/lib/client/session";
import { whenIdle } from "@/lib/client/idle";
import { preloadable } from "@/lib/client/preloadable";
import { useUi } from "@/lib/client/ui-store";

/** One of the three numbers of the day, with the drawing that stands for it. */
function StatTile({
  label,
  compact,
  picture,
  children,
}: {
  label: string;
  /** Long values (three-digit counts) step down a size so they fit on a 320px phone. */
  compact?: boolean;
  picture: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="sp-stat min-w-0 px-3 pb-[11px] pt-3 max-[359px]:px-2.5">
      <p>
        <span className="whitespace-nowrap text-[13px] leading-[18px] text-fg-2">{label}</span>
      </p>
      <p
        className={cx(
          "mt-0.5 truncate font-semibold leading-8 tracking-[-0.02em] text-fg tnum",
          compact ? "text-[19px] min-[375px]:text-[22px]" : "text-[24px] min-[390px]:text-[26px]",
        )}
      >
        {children}
      </p>
      <span
        className={cx(
          "absolute right-2 max-[374px]:hidden md:bottom-auto md:right-2.5 md:top-3 max-md:[&_svg]:size-[26px] max-[389px]:[&_svg]:size-5",
          // A long value has the line to itself.
          compact ? "top-2" : "bottom-3",
          // …and a long name has its own.
          compact && label.length > 6 && "max-[399px]:hidden",
        )}
      >
        {picture}
      </span>
    </div>
  );
}

const small = "text-[15px] font-normal tracking-normal text-fg-2";

/** The next date you are counting down to, over the edge of the planet it is on. */
function NextUp({ event, today }: { event: CountdownEvent; today: DateStr }) {
  const days = diffDays(today, event.date);
  return (
    <Link
      href="/goals"
      className="glass wash-blue block min-h-32 rounded-[24px] px-5 py-[18px]"
      data-testid="next-up"
    >
      <Limb size={230} right={-74} top={58} />
      <span className="sp-ink block">
        <span className="block text-[13px] leading-[18px] text-fg-2">Next up</span>
        <span dir="auto" className="block truncate text-[15px] font-semibold leading-5">
          {event.name}
        </span>
        <span className="mt-3 block text-[34px] font-semibold leading-[38px] tracking-[-0.025em] tnum">
          {days > 0 ? days : "Today"}
          {days > 0 && (
            <span className="ml-[5px] text-[17px] font-medium tracking-normal">
              {days === 1 ? "day" : "days"}
            </span>
          )}
        </span>
      </span>
    </Link>
  );
}

const REACHES = [
  { value: "home", label: "Galaxy" },
  { value: "group", label: "Neighbours" },
  { value: "web", label: "Everything" },
] as const satisfies readonly { value: Reach; label: string }[];

/** How far out the sky looks. It is remembered by the sky, not by the page. */
function ReachControl({ even }: { even?: boolean }) {
  const reach = useSyncExternalStore(
    onUniverseState,
    () => getUniverseState().reach,
    () => "home" as Reach,
  );
  return (
    <SegmentedControl
      label="How far to look"
      fit={even ? "equal" : "content"}
      className="!w-full"
      value={reach}
      onChange={(next) => setUniverseState({ reach: next })}
      options={REACHES}
    />
  );
}

// The calendar is not of the first page's making: it comes when there is nothing else to do.
const { Component: Reschedule, preload: preloadReschedule } = preloadable(() =>
  import("@/components/tasks/reschedule").then((m) => m.Reschedule),
);

/** Universe home: greeting and the glass Today card over the interactive galaxy. */
export function Home() {
  const mounted = useMounted();
  const tz = useTimeZone();
  const today = useToday();
  const minute = useMinute();
  const { rows, loading: tasksLoading } = useCollection("sp_tasks");
  const { rows: events } = useCollection("sp_events");
  const { rows: routines, loading: routinesLoading } = useCollection("sp_routines");
  const waiting = useWaiting(tasksLoading, routinesLoading);
  const tasks = useMemo(() => (waiting ? sampleTasks(today) : rows), [waiting, rows, today]);
  const { rows: logs } = useCollection("sp_routine_logs");
  const { rows: sessions } = useCollection("sp_focus_sessions");
  const focus = useFocus();
  const lingering = useUi((s) => s.lingering);
  const [moving, setMoving] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  const onReschedule = useCallback((t: Task) => {
    setAsked(true);
    setMoving(t.id);
  }, []);
  useEffect(() => whenIdle(() => void preloadReschedule().catch(() => {}), 4000), []);

  const now = minute || serverNow();
  const hour = zonedParts(now, tz).hour;

  const upcoming = useMemo(
    () => nextDue(withLingering(tasks, lingering), today, 3),
    [tasks, lingering, today],
  );
  const stats = useMemo(() => {
    if (waiting) return { done: 1, total: 5 };
    const doneToday = new Set(
      tasks
        .filter(
          (t) => t.completed && t.completed_at && todayIn(tz, Date.parse(t.completed_at)) === today,
        )
        .map((t) => t.id),
    );
    return todayStats(tasks, today, doneToday);
  }, [tasks, today, tz, waiting]);

  // Recomputed whenever routines or logs change.
  const routinesFraction = useMemo(
    () => (waiting ? 0.47 : dayFraction(today)),
    [waiting, today, routines, logs], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const focusMinutes = useMemo(() => {
    if (waiting) return 50;
    let seconds = 0;
    for (const s of sessions) {
      if (s.phase === "focus" && todayIn(tz, Date.parse(s.ended_at)) === today)
        seconds += s.actual_seconds;
    }
    const state = focus?.state;
    if (state && state.phase === "focus" && isBlockingActive(state) && state.phase_total_ms) {
      const remaining =
        state.status === "running" && state.phase_ends_at
          ? Math.max(0, Date.parse(state.phase_ends_at) - now)
          : (state.paused_remaining_ms ?? 0);
      seconds += Math.max(0, state.phase_total_ms - remaining) / 1000;
    }
    return seconds / 60;
  }, [sessions, focus, tz, today, now, waiting]);

  const [next] = useMemo(
    () =>
      (waiting ? sampleEvents(today) : [...events])
        .filter((e) => e.date >= today)
        .sort((x, y) => (eventInstant(x, tz) < eventInstant(y, tz) ? -1 : 1)),
    [events, waiting, today, tz],
  );
  const share = routinesFraction ?? 0;

  return (
    <Page waiting={waiting} className="relative flex min-h-dvh flex-col md:!pb-9">
      {/* The sky is behind everything on this page, and interactive here only. */}
      <UniverseStage />
      <PageHeader
        className="pointer-events-none relative [&_a]:pointer-events-auto"
        title={mounted ? greetingFor(hour) : "Good evening"}
        eyebrow={mounted ? formatLongDate(today) : "\u00a0"}
        actions={
          <Link
            href="/settings"
            aria-label="Settings"
            data-arrive
            className="bubble grid size-11 place-items-center rounded-full text-fg transition-transform duration-100 active:scale-95 md:hidden"
          >
            <GearIcon size={20} />
          </Link>
        }
      />

      {/* The galaxy shows through this gap. */}
      <div
        className="pointer-events-none min-h-[170px] flex-1 md:min-h-[130px]"
        data-universe-gap
      />

      {/* On a wide screen it is beside the card. */}
      <div className="relative mb-3 w-full md:max-w-[460px] lg:hidden" data-reach="">
        <ReachControl even />
      </div>
      <div className="pointer-events-none flex items-end justify-between gap-7 [&>*]:pointer-events-auto">
        <GlassCard
          radius="hero"
          as="section"
          aria-labelledby="today-title"
          className="wash-gold min-w-0 flex-1 p-5 md:max-w-[460px]"
          data-testid="today-card"
        >
          <div className="flex min-h-9 items-center justify-between gap-4">
            <h2 id="today-title" className="text-title3">
              Today
            </h2>
            <Link
              href="/tasks"
              className="-mr-2.5 flex h-9 items-center rounded-chip px-2.5 font-medium text-accent hover:bg-fill-selected"
            >
              See all
            </Link>
          </div>
          <div className="sp-ink mt-3 grid grid-cols-3 gap-2">
            <StatTile
              label="Tasks"
              compact={`${stats.done}${stats.total}`.length > 3}
              picture={<Orbit total={stats.total} done={stats.done} />}
            >
              <Roll value={stats.done} />
              <span className={small}>
                {`${stats.done}${stats.total}`.length > 4 ? "/" : " / "}
                {stats.total}
              </span>
            </StatTile>
            <StatTile
              label="Routines"
              compact={toPercent(share) === 100}
              picture={<Arc value={share} color="var(--sp-mint)" />}
            >
              {routinesFraction === null ? (
                <span className={small}>None</span>
              ) : (
                <>
                  <Roll value={toPercent(share)} />
                  <span className={small}>%</span>
                </>
              )}
            </StatTile>
            <StatTile
              label="Focus"
              compact={focusMinutes >= 60}
              picture={<Arc value={focusMinutes / 60} color="var(--sp-lilac)" moon />}
            >
              {formatFocus(focusMinutes)}
            </StatTile>
          </div>
          <Slide order={upcoming.map((t) => t.id).join()}>
            {upcoming.length === 0 ? (
              <div className="sp-ink">
                <EmptyState title="Clear skies" body="Nothing left in orbit today." />
              </div>
            ) : (
              <div
                role="list"
                aria-label="Next tasks"
                className="sp-ink sp-lines sp-lines--top -mx-3 -mb-1.5 mt-3.5"
              >
                {upcoming.map((t) => (
                  <div key={t.id} role="listitem" data-flip={`task:${t.id}`}>
                    <TaskRow
                      task={t}
                      today={today}
                      context="home"
                      compact
                      onReschedule={onReschedule}
                    />
                  </div>
                ))}
              </div>
            )}
          </Slide>
        </GlassCard>
        <div className="hidden w-[300px] shrink-0 flex-col gap-3 lg:flex">
          {next && <NextUp event={next} today={today} />}
          <ReachControl />
        </div>
      </div>
      {asked && (
        <Suspense>
          <Reschedule
            task={rows.find((t) => t.id === moving) ?? null}
            today={today}
            onClose={() => setMoving(null)}
          />
        </Suspense>
      )}
    </Page>
  );
}

/**
 * The open sky on the Universe home: the whole page behind the greeting and the Today card.
 * Drag to orbit, pinch or scroll to zoom, double tap to return to the designed view. It is
 * only there to be looked at: nothing in the galaxy is a control.
 */
function UniverseStage() {
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const moved = useRef(0);
  const lastTap = useRef({ at: 0, x: 0, y: 0 });

  useEffect(() => () => sendStageInput({ type: "release" }), []);

  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  return (
    <div
      className="absolute inset-0 cursor-grab touch-none select-none active:cursor-grabbing"
      data-universe-stage
      role="img"
      aria-label="A spiral galaxy. Drag to look around."
      onPointerDown={(e) => {
        // Not for a finger that the demo makes up.
        if (e.isTrusted) e.currentTarget.setPointerCapture(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        pinch.current = spread();
        moved.current = 0;
        if (pointers.current.size === 1) sendStageInput({ type: "grab" });
      }}
      onPointerMove={(e) => {
        const prev = pointers.current.get(e.pointerId);
        if (!prev) return;
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.current.size >= 2) {
          const d = spread();
          if (pinch.current > 0 && d > 0)
            sendStageInput({ type: "zoom", factor: d / pinch.current });
          pinch.current = d;
        } else {
          const dx = e.clientX - prev.x;
          const dy = e.clientY - prev.y;
          moved.current += Math.abs(dx) + Math.abs(dy);
          sendStageInput({ type: "drag", dx, dy });
        }
      }}
      onPointerUp={(e) => {
        pointers.current.delete(e.pointerId);
        pinch.current = spread();
        if (pointers.current.size > 0) return;
        sendStageInput({ type: "release" });
        if (moved.current >= 8) return;
        // Two taps close together in time and place: back to the designed view.
        const tap = lastTap.current;
        const again =
          e.timeStamp - tap.at < 350 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 32;
        lastTap.current = { at: again ? 0 : e.timeStamp, x: e.clientX, y: e.clientY };
        if (again) sendStageInput({ type: "reset" });
      }}
      onPointerCancel={(e) => {
        pointers.current.delete(e.pointerId);
        if (pointers.current.size === 0) sendStageInput({ type: "release" });
      }}
      onWheel={(e) => sendStageInput({ type: "zoom", factor: Math.exp(-e.deltaY * 0.0012) })}
    />
  );
}

function formatFocus(minutes: number): ReactNode {
  const text = formatDuration(minutes);
  // "1h 15m" → large digits, small unit letters.
  return text.split(/(\d+)/).map((part, i) =>
    /\d/.test(part) ? (
      <span key={i}>{part}</span>
    ) : (
      <span key={i} className={small}>
        {part}
      </span>
    ),
  );
}
