"use client";

import type { Task } from "@stellar/db";
import {
  LazyMotion,
  type PanInfo,
  useMotionValue,
  useMotionValueEvent,
  useTransform,
} from "motion/react";
import * as m from "motion/react-m";
import { type ReactNode, type RefObject, useEffect, useState } from "react";
import { cx } from "@/components/ui/cx";
import { CalendarIcon, CheckIcon, TrashIcon } from "@/components/ui/icons";
import { toggleTask } from "@/lib/client/complete";
import { deleteTask } from "@/lib/client/data/tasks";
import { haptic } from "@/lib/client/haptics";
import { motionFeatures, preloadAnimate, withAnimate } from "@/lib/client/motion-animate";
import { useUi } from "@/lib/client/ui-store";

/** One of the two actions. */
const ACTION = 74;
const COMPLETE_AT = 84;
/** Dragging this far to the left on release deletes, like a full swipe in Mail. */
const FULL_SWIPE = 232;
const MAX_LEFT = 300;

export interface SwipeRowProps {
  task: Task;
  done: boolean;
  checkbox: RefObject<HTMLButtonElement | null>;
  onReschedule?: (task: Task) => void;
  children: ReactNode;
}

/** A row under a finger: right to complete, left for Reschedule and Delete, all the way to delete. */
export function SwipeRow({ task, done, checkbox, onReschedule, children }: SwipeRowProps) {
  const x = useMotionValue(0);
  const [dragging, setDragging] = useState(false);
  // A task of a list has no date, so there is nothing to change about it.
  const dated = task.list_id === null && onReschedule !== undefined;
  const actions = dated ? 2 * ACTION : ACTION;
  const open = useUi((s) => s.openRow === task.id);
  const setOpenRow = useUi((s) => s.setOpenRow);
  // The row is clear glass at rest; it gets a ground of its own while something is behind it.
  const [moving, setMoving] = useState(false);
  useMotionValueEvent(x, "change", (v) => setMoving(Math.abs(v) > 0.5));
  const shown = open || dragging || moving;
  // The actions tray grows with the drag so nothing bare shows behind the row; past the
  // full-swipe point the Delete side takes over, which is the cue that letting go deletes.
  const trayWidth = useTransform(x, (v) => Math.max(actions, -v));
  const rescheduleOpacity = useTransform(x, [-FULL_SWIPE, -FULL_SWIPE + 40], [0, 1]);
  const rescheduleWidth = useTransform(x, [-FULL_SWIPE, -FULL_SWIPE + 40], [0, ACTION]);
  const completeOpacity = useTransform(x, [0, 28, COMPLETE_AT], [0, 0.5, 1]);
  const completeScale = useTransform(x, [0, COMPLETE_AT], [0.6, 1]);

  useEffect(preloadAnimate, []);

  const settle = (to: number) => {
    withAnimate((animate) => {
      void animate(x, to, { type: "spring", stiffness: 400, damping: 36 });
    });
    const current = useUi.getState().openRow;
    if (to !== 0) setOpenRow(task.id);
    else if (current === task.id) setOpenRow(null);
  };

  // Another row opened, or this one was closed from outside: slide back.
  useEffect(() => {
    if (!open && x.get() !== 0)
      withAnimate((animate) => {
        void animate(x, 0, { type: "spring", stiffness: 400, damping: 36 });
      });
  }, [open, x]);

  // Scrolling the list puts an open row away.
  useEffect(() => {
    if (!open) return;
    const close = () => useUi.getState().setOpenRow(null);
    window.addEventListener("scroll", close, { passive: true, capture: true });
    return () => window.removeEventListener("scroll", close, { capture: true });
  }, [open]);

  const onDragEnd = (_: unknown, info: PanInfo) => {
    // Decide from where the row ended up, not from how far the finger travelled: a row
    // that was open at −148 and is pushed back to rest has moved +148 without ever
    // showing the "complete" side.
    const at = x.get();
    if (at < -FULL_SWIPE) {
      // A full swipe commits the destructive action (with Undo, like the button).
      haptic("success");
      settle(0);
      deleteTask(task.id);
    } else if (at > COMPLETE_AT && !done && !open) {
      settle(0);
      toggleTask(task, checkbox.current);
    } else if (at < -64 && (open || info.offset.x < 0)) {
      settle(-actions);
    } else {
      settle(0);
    }
  };

  return (
    <LazyMotion features={motionFeatures} strict>
      <div data-testid="task-row" data-task={task.name} className="relative overflow-hidden">
        <m.div
          aria-hidden="true"
          data-bone="none"
          style={{ opacity: completeOpacity }}
          className="absolute inset-y-0 left-0 flex w-full items-center bg-accent/90 pl-6 text-accent-ink"
        >
          <m.span style={{ scale: completeScale }}>
            <CheckIcon size={24} strokeWidth={2.4} />
          </m.span>
        </m.div>
        <m.div
          data-bone="none"
          className={cx("absolute inset-y-0 right-0 flex", !shown && "invisible")}
          style={{ width: trayWidth }}
        >
          {dated && (
            <m.button
              type="button"
              tabIndex={open ? 0 : -1}
              aria-hidden={!open}
              style={{ width: rescheduleWidth }}
              aria-label={`Reschedule “${task.name}”`}
              onClick={() => {
                settle(0);
                onReschedule(task);
              }}
              className="flex shrink-0 flex-col items-center justify-center gap-1 bg-[color-mix(in_srgb,var(--sp-accent)_22%,transparent)] text-[11px] font-medium overflow-clip text-accent"
            >
              <m.span
                style={{ opacity: rescheduleOpacity }}
                className="flex flex-col items-center gap-1"
              >
                <CalendarIcon size={20} />
                Reschedule
              </m.span>
            </m.button>
          )}
          <button
            type="button"
            tabIndex={open ? 0 : -1}
            aria-hidden={!open}
            aria-label={`Delete “${task.name}”`}
            onClick={() => {
              settle(0);
              deleteTask(task.id);
            }}
            className="flex flex-1 flex-col items-center justify-center gap-1 bg-[color-mix(in_srgb,var(--sp-danger)_24%,transparent)] text-[11px] font-medium text-danger"
          >
            <TrashIcon size={20} />
            Delete
          </button>
        </m.div>
        <m.div
          drag="x"
          dragDirectionLock
          dragConstraints={{ left: -MAX_LEFT, right: done ? 0 : 120 }}
          dragElastic={{ left: 0.12, right: 0.15 }}
          dragMomentum={false}
          onDragStart={() => setDragging(true)}
          onDragEnd={(e, info) => {
            setDragging(false);
            onDragEnd(e, info);
          }}
          style={{ x, touchAction: "pan-y" }}
          className={cx("relative", shown && "bg-[#17133a]")}
        >
          {children}
        </m.div>
      </div>
    </LazyMotion>
  );
}
