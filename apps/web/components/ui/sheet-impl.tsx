"use client";

import {
  AnimatePresence,
  LazyMotion,
  type MotionValue,
  useIsPresent,
  useMotionValue,
  usePresence,
  useReducedMotion,
} from "motion/react";
import * as m from "motion/react-m";
import { Dialog } from "radix-ui";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { calm, OUT, play, SOFT } from "@/lib/client/motion";
import { motionFeatures, preloadAnimate, withAnimate } from "@/lib/client/motion-animate";
import { pressed } from "@/lib/client/pressed";
import { cx } from "./cx";
import { IconButton } from "./button";
import { XIcon } from "./icons";
import { useIsWide } from "./use-media";

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Hide the title visually (it is still announced). */
  hideTitle?: boolean;
  description?: string;
  children: ReactNode;
  /** Phone detent: "auto" hugs the content, "large" fills most of the screen. */
  detent?: "auto" | "large";
  /** Desktop dialog width. */
  width?: number;
  footer?: ReactNode;
  className?: string;
  /** Before the title: a list's emoji. */
  leading?: ReactNode;
  /** Beside Close. */
  actions?: ReactNode;
  "data-testid"?: string;
}

/**
 * iOS draws the caret where the field was when it took focus. A field focused while its
 * sheet was still sliding up keeps a caret far below the text; re-stating the selection
 * once the sheet has come to rest makes iOS place it again.
 */
function settleCaret(): void {
  const el = document.activeElement;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
  try {
    el.setSelectionRange(el.selectionStart, el.selectionEnd);
  } catch {
    // Field types without a text selection (number, date) have no caret to move.
  }
}

interface GestureOptions {
  enabled: boolean;
  /** The sheet element. State, not a ref: the dialog mounts it a tick after `open` turns true. */
  sheet: HTMLDivElement | null;
  scrollerRef: RefObject<HTMLDivElement | null>;
  y: MotionValue<number>;
  /** Large sheets rest at two heights: full, and a medium detent part-way down. */
  twoDetents: boolean;
  onClose: () => void;
}

/**
 * The bottom sheet's touch gesture, the way a native sheet behaves:
 *  - it follows the finger from anywhere on the sheet, not just the grabber;
 *  - inside scrolling content (the sheet's, or a list nested in it), a pull down only drags the sheet once the content is
 *    at its top (otherwise it scrolls), and a push up scrolls unless the sheet can rise;
 *  - past its top detent it rubber-bands;
 *  - on release it flings by velocity to the nearest detent, or away;
 *  - touching it mid-animation takes over from where it is.
 */
function useSheetGesture({ enabled, sheet, scrollerRef, y, twoDetents, onClose }: GestureOptions) {
  useEffect(() => {
    const el = sheet;
    if (!enabled || !el) return;
    let startX = 0;
    let startY = 0;
    let base = 0;
    let lastY = 0;
    let lastT = 0;
    let velocity = 0;
    let decided = false;
    let dragging = false;
    let blocked = false;
    /** The scrolling area the touch began in: the sheet's own, or one nested in its content. */
    let inner: HTMLElement | null = null;

    const height = () => el.offsetHeight;
    const medium = () => (twoDetents ? Math.round(height() * 0.42) : 0);
    const rest = (to: number, v = 0) => {
      el.style.setProperty("--sheet-rest", `${Math.max(0, Math.round(to))}px`);
      withAnimate((animate) => {
        void animate(y, to, { type: "spring", stiffness: 300, damping: 32, velocity: v });
      });
    };

    const begin = (px: number, py: number, time: number, target: Element | null) => {
      // Interruptible: whatever the sheet was doing, it is now under the finger.
      y.stop();
      base = y.get();
      startX = px;
      startY = lastY = py;
      lastT = time;
      velocity = 0;
      decided = false;
      dragging = false;
      // Things that own vertical or free movement keep it: sliders, wheels, drag handles.
      blocked = Boolean(
        target?.closest('[data-sheet-no-drag], input[type="range"], [role="slider"]') ||
        (target?.closest(".touch-none") && !target.closest("[data-sheet-grabber]")),
      );
      // The nearest area under the finger that can actually scroll (an emoji grid inside the
      // sheet scrolls by itself); failing that, the sheet's own content area.
      inner = null;
      const sc = scrollerRef.current;
      if (target && sc?.contains(target)) {
        inner = sc;
        for (let n: Element | null = target; n && n !== sc; n = n.parentElement) {
          if (!(n instanceof HTMLElement) || n.scrollHeight <= n.clientHeight + 1) continue;
          const overflow = getComputedStyle(n).overflowY;
          if (overflow === "auto" || overflow === "scroll") {
            inner = n;
            break;
          }
        }
      }
    };

    /** Returns true when the sheet has taken the gesture (the caller should stop the page reacting). */
    const move = (px: number, py: number, time: number): boolean => {
      if (blocked) return false;
      const dx = px - startX;
      const dy = py - startY;
      if (!decided) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return false;
        decided = true;
        if (Math.abs(dx) > Math.abs(dy)) return false;
        const scrollable = Boolean(inner && inner.scrollHeight > inner.clientHeight + 1);
        if (dy > 0) dragging = !inner || inner.scrollTop <= 0;
        else dragging = base > 1 || !scrollable;
        // Start from here, so taking over does not jump by the distance already travelled.
        if (dragging) startY = py;
      }
      if (!dragging) return false;
      let next = base + (py - startY);
      // Rubber band above the top detent.
      if (next < 0) next = -Math.pow(-next, 0.72);
      y.set(next);
      const dt = time - lastT;
      if (dt > 0) velocity = 0.75 * (((py - lastY) / dt) * 1000) + 0.25 * velocity;
      lastY = py;
      lastT = time;
      return true;
    };

    const end = () => {
      if (!dragging) return;
      dragging = false;
      const h = height();
      const med = medium();
      const at = y.get();
      const projected = at + velocity * 0.18;
      const dismissAt = twoDetents ? med + (h - med) * 0.4 : h * 0.33;
      if (projected > dismissAt || (velocity > 1000 && at > (twoDetents ? med * 0.7 : 24))) {
        onClose();
        return;
      }
      rest(twoDetents && projected > med * 0.5 ? med : 0, velocity);
    };

    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (e.touches.length === 1 && t)
        begin(t.clientX, t.clientY, e.timeStamp, e.target as Element);
    };
    const onMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (e.touches.length !== 1 || !t) return;
      if (move(t.clientX, t.clientY, e.timeStamp) && e.cancelable) e.preventDefault();
    };
    const onEnd = () => end();

    // A mouse drags the sheet by its grabber (a narrow desktop window).
    let mouse = false;
    const onMouseDown = (e: PointerEvent) => {
      if (
        e.pointerType !== "mouse" ||
        !(e.target as Element | null)?.closest("[data-sheet-grabber]")
      )
        return;
      mouse = true;
      begin(e.clientX, e.clientY, e.timeStamp, e.target as Element);
    };
    const onMouseMove = (e: PointerEvent) => {
      if (mouse) move(e.clientX, e.clientY, e.timeStamp);
    };
    const onMouseUp = () => {
      if (!mouse) return;
      mouse = false;
      end();
    };

    el.style.setProperty("--sheet-rest", "0px");
    el.addEventListener("touchstart", onStart, { passive: true });
    // Not passive: once the sheet is being dragged, the page must not scroll with it.
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd, { passive: true });
    el.addEventListener("touchcancel", onEnd, { passive: true });
    el.addEventListener("pointerdown", onMouseDown);
    window.addEventListener("pointermove", onMouseMove);
    window.addEventListener("pointerup", onMouseUp);
    return () => {
      el.removeEventListener("pointerdown", onMouseDown);
      window.removeEventListener("pointermove", onMouseMove);
      window.removeEventListener("pointerup", onMouseUp);
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [enabled, sheet, scrollerRef, y, twoDetents, onClose]);
}

const OPEN_MS = 640;
const CLOSE_MS = 380;

const boxOf = (el: Element, radius: string): Keyframe => {
  const r = el.getBoundingClientRect();
  return {
    left: `${r.left}px`,
    top: `${r.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
    borderRadius: radius,
  };
};
/** While it changes shape the sheet is placed by its corner, whatever places it at rest. */
const FREE: Keyframe = {
  right: "auto",
  bottom: "auto",
  maxWidth: "none",
  maxHeight: "none",
  translate: "none",
  transform: "none",
};

/**
 * A sheet grows out of what was pressed and goes back into it. Opened by something that is
 * not on the screen (a link, a shortcut), it rises from just below its place.
 */
function useGrowth(sheet: HTMLDivElement | null, scrim: RefObject<HTMLDivElement | null>) {
  const [present, remove] = usePresence();
  const source = useRef<HTMLElement | null>(null);
  // Taken while the press is fresh: by the time the sheet is measured, focus has moved.
  useState(() => void (source.current = pressed()));

  useLayoutEffect(() => {
    if (!sheet) return;
    play(scrim.current, [{ opacity: 0 }, { opacity: 1 }], 300);
    if (calm()) {
      sheet.animate([{ opacity: 0 }, { opacity: 1 }], 150);
      return;
    }
    const from = source.current;
    const rest = { ...boxOf(sheet, getComputedStyle(sheet).borderRadius), ...FREE };
    const opening = from
      ? play(sheet, [{ ...boxOf(from, getComputedStyle(from).borderRadius), ...FREE }, rest], {
          duration: OPEN_MS,
          easing: SOFT,
        })
      : play(
          sheet,
          [
            { opacity: 0, translate: "var(--at-x, 0) calc(var(--at-y, 0%) + 40px)" },
            { opacity: 1 },
          ],
          { duration: 460, easing: SOFT },
        );
    if (opening) opening.onfinish = settleCaret;
    if (from?.classList.contains("sp-tile")) from.style.visibility = "hidden";
    const rows = sheet.querySelectorAll(".sp-row");
    [...(rows.length ? rows : (sheet.querySelector("[data-sheet-body]")?.children ?? []))]
      .slice(0, 12)
      .forEach((el, i) =>
        play(el, [{ opacity: 0, transform: "translateY(14px)" }, {}], {
          duration: 460,
          delay: 170 + i * 38,
          fill: "backwards",
        }),
      );
    const tile = source.current;
    return () => {
      if (tile) tile.style.visibility = "";
    };
  }, [sheet, scrim]);

  useEffect(() => {
    if (present || !remove) return;
    const tile = source.current;
    if (!sheet) return remove();
    const done = () => {
      if (tile) tile.style.visibility = "";
      remove();
    };
    // Whatever happens to the animation (a hidden tab ends none), the sheet goes.
    const last = setTimeout(done, CLOSE_MS + 250);
    const into = tile?.isConnected && tile.getBoundingClientRect().width > 0 ? tile : null;
    const fill = "forwards" as const;
    scrim.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 280, fill });
    if (calm() || !into) {
      const down = calm() ? {} : { translate: "var(--at-x, 0) calc(var(--at-y, 0%) + 60px)" };
      sheet.animate([{}, { opacity: 0, ...down }], { duration: 180, easing: OUT, fill }).onfinish =
        done;
    } else {
      sheet
        .querySelector("[data-sheet-body]")
        ?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 130, fill });
      sheet.animate(
        [
          { ...boxOf(sheet, getComputedStyle(sheet).borderRadius), ...FREE },
          { ...boxOf(into, getComputedStyle(into).borderRadius), ...FREE },
        ],
        { duration: CLOSE_MS, easing: OUT, fill },
      ).onfinish = done;
    }
    return () => clearTimeout(last);
  }, [present, remove, sheet, scrim]);
}

/**
 * A sheet that hugs its content, near the bottom edge on phones (drag it down to dismiss) and
 * in the middle of the page from 768px up. It respects the home indicator and the keyboard.
 * Focus is trapped and restored by Radix Dialog.
 */
export function Sheet(props: SheetProps) {
  return (
    <Dialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <AnimatePresence>
        {props.open && (
          <Dialog.Portal forceMount>
            <LazyMotion features={motionFeatures} strict>
              <Pane {...props} />
            </LazyMotion>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}

function Pane({
  open,
  onOpenChange,
  title,
  hideTitle,
  description,
  children,
  detent = "auto",
  width = 480,
  footer,
  className,
  leading,
  actions,
  "data-testid": testId,
}: SheetProps) {
  const wide = useIsWide();
  const reduce = useReducedMotion();
  const y = useMotionValue(0);
  const [sheetEl, setSheetEl] = useState<HTMLDivElement | null>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);
  useEffect(preloadAnimate, []);
  useGrowth(sheetEl, scrim);
  useSheetGesture({
    enabled: open && !wide && !reduce,
    sheet: sheetEl,
    scrollerRef,
    y,
    twoDetents: detent === "large",
    onClose: close,
  });

  return (
    <>
      <Dialog.Overlay asChild forceMount>
        <div ref={scrim} className="sp-scrim fixed inset-0 z-[60]" />
      </Dialog.Overlay>
      <Dialog.Content
        asChild
        forceMount
        // An Undo beside the sheet is not a way out of it.
        onInteractOutside={(e) => {
          if ((e.target as Element | null)?.closest("[data-toasts]")) e.preventDefault();
        }}
        // Focus goes to the sheet itself, unless a field in it has already taken it: a ring
        // around the first button would say that something is chosen.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          sheetEl?.focus({ preventScroll: true });
        }}
      >
        <m.div
          ref={setSheetEl}
          data-testid={testId}
          className={cx(
            "sp-sheet fixed z-[61] flex flex-col overflow-hidden rounded-hero outline-none",
            wide
              ? "left-[calc(50%+var(--nav-w)/2)] top-1/2 max-h-[min(86dvh,760px)] w-[calc(100vw-var(--nav-w)-48px)] translate-x-(--at-x) translate-y-(--at-y) [--at-x:-50%] [--at-y:-50%]"
              : "bottom-[calc(max(8px,var(--kb))+0px)] left-[max(8px,var(--sal))] right-[max(8px,var(--sar))]",
            !wide && (detent === "large" ? "h-[88dvh]" : "max-h-[calc(100dvh-var(--sat)-24px)]"),
            className,
          )}
          style={wide ? { maxWidth: width } : { y }}
        >
          <ExitGuard>
            {!wide && (
              <div
                className="absolute inset-x-0 top-0 z-[1] flex h-6 cursor-grab touch-none items-start justify-center pt-2 active:cursor-grabbing"
                data-sheet-grabber=""
                aria-hidden="true"
              >
                <span className="h-[5px] w-9 rounded-full bg-white/20" />
              </div>
            )}
            <div className="flex shrink-0 items-center gap-3.5 px-[22px] pb-3.5 pt-[22px]">
              {leading && (
                <span className="shrink-0 text-[30px] leading-9" aria-hidden="true">
                  {leading}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <Dialog.Title className={cx("truncate text-title3", hideTitle && "sr-only")}>
                  {title}
                </Dialog.Title>
                <Dialog.Description
                  className={description ? "mt-1 text-subhead text-fg-2" : "sr-only"}
                >
                  {description ?? title}
                </Dialog.Description>
              </div>
              {actions}
              <IconButton label="Close" size={36} onClick={close} className="shrink-0">
                <XIcon size={17} />
              </IconButton>
            </div>
            <div
              ref={scrollerRef}
              data-sheet-body
              className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-[22px]"
              style={{
                // At the medium detent the sheet hangs below the screen by --sheet-rest;
                // the same amount of padding keeps the end of the content reachable.
                paddingBottom: footer
                  ? "calc(14px + var(--sheet-rest, 0px))"
                  : `calc(${wide ? "22px" : "max(18px, calc(var(--sab) - 8px))"} + var(--sheet-rest, 0px))`,
              }}
            >
              {children}
            </div>
            {footer && (
              <div
                className="border-t border-separator px-[22px] pt-3"
                style={{ paddingBottom: wide ? 14 : "max(14px, calc(var(--sab) - 8px))" }}
              >
                {footer}
              </div>
            )}
          </ExitGuard>
        </m.div>
      </Dialog.Content>
    </>
  );
}

/**
 * A sheet stays mounted while it animates out. During that time it must not take
 * input: a second tap on "Add list" a few frames after the first would submit twice.
 */
function ExitGuard({ children }: { children: ReactNode }) {
  const present = useIsPresent();
  return (
    <div
      className="contents"
      inert={!present}
      onClickCapture={
        present
          ? undefined
          : (e) => {
              e.preventDefault();
              e.stopPropagation();
            }
      }
    >
      {children}
    </div>
  );
}
