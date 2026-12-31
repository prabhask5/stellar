"use client";

import {
  AnimatePresence,
  LazyMotion,
  type MotionValue,
  useIsPresent,
  useMotionValue,
  usePresence,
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
import { useBack } from "@/lib/client/back";
import { calm, OUT, play, SOFT } from "@/lib/client/motion";
import { motionFeatures, preloadAnimate, withAnimate } from "@/lib/client/motion-animate";
import { pressed } from "@/lib/client/pressed";
import { useUi } from "@/lib/client/ui-store";
import { escapeIsTaken, useCameFrom } from "./came-from";
import { cx } from "./cx";
import { IconButton } from "./button";
import { XIcon } from "./icons";
import { KEYBOARD, useIsWide } from "./use-media";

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
  /** It is a question: its answers are what closes it, and there is no cross. */
  alert?: boolean;
  /** The address says that it is open, so Back closes it by itself. */
  inAddress?: boolean;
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
  /** Its way in, while it lasts. */
  opening: RefObject<Animation | null>;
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
 *  - touching it mid-animation takes over from where it is; when it is only landing and the finger
 *    wants to scroll, it lands by itself.
 */
function useSheetGesture({
  enabled,
  sheet,
  scrollerRef,
  y,
  opening,
  twoDetents,
  onClose,
}: GestureOptions) {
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
    let settling = false;
    /** The scrolling area the touch began in: the sheet's own, or one nested in its content. */
    let inner: HTMLElement | null = null;

    const height = () => el.offsetHeight;
    const medium = () => (twoDetents ? Math.round(height() * 0.42) : 0);
    const rest = (to: number, v = 0) => {
      el.style.setProperty("--sheet-rest", `${Math.max(0, Math.round(to))}px`);
      if (calm()) return y.set(to);
      withAnimate((animate) => {
        void animate(y, to, { type: "spring", stiffness: 300, damping: 32, velocity: v });
      });
    };

    const begin = (px: number, py: number, time: number, target: Element | null) => {
      // Interruptible: whatever the sheet was doing, it is now under the finger.
      y.stop();
      const rising = opening.current;
      if (rising?.playState === "running") {
        const at = new DOMMatrixReadOnly(getComputedStyle(el).transform).m42;
        rising.cancel();
        y.jump(at);
        el.style.transform = `translateY(${at}px)`;
        settling = true;
      }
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
        // A sheet that has not quite landed is not one that was pulled down: pushing up scrolls.
        else dragging = (base > 1 && !settling) || !scrollable;
        // Start from here, so taking over does not jump by the distance already travelled.
        if (dragging) startY = py;
        else if (settling) {
          settling = false;
          rest(0);
        }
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
      if (!dragging) {
        // Touched on its way in and let go: it goes on.
        if (settling) rest(0);
        settling = false;
        return;
      }
      settling = false;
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
  }, [enabled, sheet, scrollerRef, y, opening, twoDetents, onClose]);
}

/** How a sheet comes and goes on a phone: iOS's own curve, which answers at once and lands softly. */
const SLIDE = "cubic-bezier(0.32, 0.72, 0, 1)";
const RISE_MS = 520;
const SINK_MS = 360;
/** On wider screens it grows out of what was pressed. */
const GROW_MS = 460;
const SHRINK_MS = 240;
/** Below the edge of the screen: its own height, and the gap that is under it. */
const BELOW = "translateY(calc(100% + 24px))";

/** The sheet, small, where what was pressed is. Only drawn there: nothing in it is laid out anew. */
function smallAt(sheet: HTMLElement, el: HTMLElement): Keyframe {
  const from = el.getBoundingClientRect();
  const to = sheet.getBoundingClientRect();
  const x = from.left + from.width / 2 - (to.left + to.width / 2);
  const y = from.top + from.height / 2 - (to.top + to.height / 2);
  const scale = Math.min(0.9, Math.max(0.25, from.width / to.width));
  return { transform: `translate(${x}px, ${y}px) scale(${scale})`, opacity: 0 };
}

const sheets: (() => void)[] = [];
/**
 * Closes the sheet that lies on top, whichever is asked. The library asks the one below for a moment
 * after another has come over it, and one on its way out until it is gone.
 */
function useTopmost(present: boolean, close: () => void): () => void {
  const now = useRef(close);
  useLayoutEffect(() => {
    now.current = close;
  });
  useLayoutEffect(() => {
    if (!present) return;
    const mine = () => now.current();
    sheets.push(mine);
    return () => void sheets.splice(sheets.indexOf(mine), 1);
  }, [present]);
  return useCallback(() => sheets.at(-1)?.(), []);
}

/**
 * On a phone a sheet slides up from below the screen and back down. In a wider window it grows
 * out of what was pressed and goes back into it; opened by something that is not on the screen
 * (a link, a shortcut), it rises from just below its place. All of it is `transform` and
 * `opacity`: a sheet that changes its size on the way wraps its text again in every frame.
 */
function useEntrance(
  sheet: HTMLDivElement | null,
  scrim: RefObject<HTMLDivElement | null>,
  wide: boolean,
) {
  const [present, remove] = usePresence();
  const source = useRef<HTMLElement | null>(null);
  const opening = useRef<Animation | null>(null);
  // Taken while the press is fresh: by the time the sheet is measured, focus has moved.
  useState(() => void (source.current = pressed()));
  const onPhone = useRef(!wide);
  useLayoutEffect(() => void (onPhone.current = !wide), [wide]);

  useLayoutEffect(() => {
    if (!sheet) return;
    play(scrim.current, [{ opacity: 0 }, { opacity: 1 }], 300);
    if (calm()) {
      sheet.animate([{ opacity: 0 }, { opacity: 1 }], 150);
      return;
    }
    if (onPhone.current)
      opening.current = play(sheet, [{ transform: BELOW }, { transform: "none" }], {
        duration: RISE_MS,
        easing: SLIDE,
      });
    else {
      const from = source.current;
      opening.current = play(
        sheet,
        [
          from ? smallAt(sheet, from) : { opacity: 0, transform: "translateY(40px)" },
          { opacity: 1, offset: 0.35 },
          { opacity: 1, transform: "none" },
        ],
        { duration: GROW_MS, easing: SOFT },
      );
    }
    if (opening.current) opening.current.onfinish = settleCaret;
  }, [sheet, scrim]);

  useEffect(() => {
    if (present || !remove) return;
    if (!sheet) return remove();
    // Whatever happens to the animation (a hidden tab ends none), the sheet goes.
    const last = setTimeout(remove, SINK_MS + 250);
    const fill = "forwards" as const;
    scrim.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 280, fill });
    const { transform, opacity } = getComputedStyle(sheet);
    const now = { transform, opacity };
    const into = source.current;
    const leaving = calm()
      ? sheet.animate([{}, { opacity: 0 }], { duration: 180, easing: OUT, fill })
      : onPhone.current
        ? sheet.animate(
            // A keyboard held it up; it goes as far below the edge as ever.
            [{ transform }, { transform: `translateY(calc(100% + 24px + ${liftOf(sheet)}px))` }],
            { duration: SINK_MS, easing: SLIDE, fill },
          )
        : sheet.animate(
            [
              now,
              into?.isConnected && into.getBoundingClientRect().width > 0
                ? smallAt(sheet, into)
                : { opacity: 0, transform: "translateY(60px)" },
            ],
            { duration: SHRINK_MS, easing: OUT, fill },
          );
    leaving.onfinish = remove;
    return () => clearTimeout(last);
  }, [present, remove, sheet, scrim]);

  return opening;
}

const liftOf = (sheet: HTMLElement): number => Number(sheet.dataset.lift) || 0;

/**
 * Above the keyboard, on a phone. The sheet moves up by the keyboard's height, together with it,
 * and stops below the top of the screen; what is then still covered is taken off its height.
 */
function useAboveKeyboard(sheet: HTMLDivElement | null, wide: boolean) {
  useLayoutEffect(() => {
    if (!sheet || wide) return;
    const place = () => {
      const root = getComputedStyle(document.documentElement);
      const read = (name: string) => parseFloat(root.getPropertyValue(name)) || 0;
      const covered = Math.max(0, read("--kb") - GAP);
      sheet.style.paddingBottom = sheet.style.maxHeight = "";
      const top = read("--sat") + GAP;
      const free = window.innerHeight - GAP - top - sheet.offsetHeight;
      const lift = Math.round(Math.min(covered, Math.max(0, free)));
      sheet.dataset.lift = String(lift);
      sheet.style.translate = lift ? `0 ${-lift}px` : "";
      if (covered > lift) {
        sheet.style.maxHeight = `${window.innerHeight - GAP - top - lift}px`;
        sheet.style.paddingBottom = `${covered - lift}px`;
      }
    };
    place();
    window.addEventListener(KEYBOARD, place);
    return () => {
      window.removeEventListener(KEYBOARD, place);
      delete sheet.dataset.lift;
      sheet.style.translate = sheet.style.paddingBottom = sheet.style.maxHeight = "";
    };
  }, [sheet, wide]);
}
/**
 * iOS scrolls the page to show it a field that is written in, although the sheet the field is in has
 * long moved above the keyboard. Nobody else can scroll it while a sheet lies over it: so when the
 * sheet goes, the page is where it was.
 */
function usePageStays(there: boolean): void {
  useLayoutEffect(() => {
    if (!there) return;
    const { scrollY, location } = window;
    const { pathname } = location;
    return () => {
      if (location.pathname === pathname && Math.abs(window.scrollY - scrollY) > 1)
        window.scrollTo({ top: scrollY, behavior: "instant" });
    };
  }, [there]);
}
/** Between the sheet and the edges of the screen. */
const GAP = 8;

/**
 * A sheet that hugs its content, near the bottom edge on phones (drag it down to dismiss) and
 * in the middle of the page from 900px up. It respects the home indicator and the keyboard.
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
  alert,
  inAddress,
  "data-testid": testId,
}: SheetProps) {
  const wide = useIsWide();
  const y = useMotionValue(0);
  const [sheetEl, setSheetEl] = useState<HTMLDivElement | null>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const goBack = useCameFrom();
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);
  useEffect(preloadAnimate, []);
  // (On its way out it has still been told that it is open.)
  const present = useIsPresent();
  useBack(present && !inAddress, close);
  const escape = useTopmost(present, close);
  usePageStays(present && !wide);
  // From the moment it is asked to close, the page is what counts again.
  useEffect(() => {
    if (!open) return;
    useUi.setState((s) => ({ sheets: s.sheets + 1 }));
    return () => useUi.setState((s) => ({ sheets: s.sheets - 1 }));
  }, [open]);
  // Before it comes in, so that it comes to the right place.
  useAboveKeyboard(sheetEl, wide);
  const opening = useEntrance(sheetEl, scrim, wide);
  useSheetGesture({
    // It follows the finger with less motion, too: only what it does by itself is left out.
    enabled: open && !wide,
    sheet: sheetEl,
    scrollerRef,
    y,
    opening,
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
        // Focus goes to the sheet itself, unless a field in it has already taken it: a ring
        // around the first button would say that something is chosen.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          // Over another sheet, that one has taken the focus back from a field by now.
          const field = sheetEl?.querySelector<HTMLElement>("[data-first]");
          (field ?? sheetEl)?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          goBack();
        }}
        onEscapeKeyDown={(e) => {
          e.preventDefault();
          if (!escapeIsTaken()) escape();
        }}
        // A right-click menu lies over it, and is not outside it.
        onInteractOutside={(e) => {
          // Only what is under this one is outside of it. Another that is on its way out still lies here
          // for a moment, with its shade, and takes what is pressed on it.
          const on = (e.target as Element | null)?.closest?.(
            "[data-over-sheet], .sp-sheet, .sp-scrim",
          );
          if (on && on !== scrim.current) e.preventDefault();
        }}
      >
        <m.div
          ref={setSheetEl}
          role={alert ? "alertdialog" : "dialog"}
          data-testid={testId}
          className={cx(
            "sp-sheet fixed z-[61] flex flex-col overflow-clip rounded-hero outline-none",
            wide
              ? "left-1/2 top-1/2 max-h-[min(86dvh,760px)] w-[calc(100vw-48px)] translate-x-(--at-x) translate-y-(--at-y) [--at-x:-50%] [--at-y:-50%]"
              : "bottom-2 left-[max(8px,var(--sal))] right-[max(8px,var(--sar))]",
            !wide &&
              (detent === "large"
                ? "h-[88dvh]"
                : "max-h-[calc(100dvh-var(--sat)-max(24px,var(--edge)))]"),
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
            <div
              className={cx(
                "flex shrink-0 items-center gap-3.5 px-[22px] pt-[22px]",
                alert ? "pb-2" : "pb-3.5",
              )}
            >
              {leading && (
                <span className="shrink-0 text-[30px] leading-9" aria-hidden="true">
                  {leading}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <Dialog.Title
                  dir="auto"
                  className={cx("line-clamp-2 text-left text-title3", hideTitle && "sr-only")}
                >
                  {title}
                </Dialog.Title>
                <Dialog.Description
                  className={description ? "mt-1 text-subhead text-fg-2" : "sr-only"}
                >
                  {description ?? title}
                </Dialog.Description>
              </div>
              {actions}
              {!alert && (
                <IconButton label="Close" size={36} onClick={close} className="shrink-0">
                  <XIcon size={17} />
                </IconButton>
              )}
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
