"use client";

import { AnimatePresence, usePresence } from "motion/react";
import { type CSSProperties, useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { calm, OUT, play, SPRING } from "@/lib/client/motion";
import { useUi } from "@/lib/client/ui-store";
import { type Toast, type ToastTone, useToasts } from "@/lib/client/toast";

const LIGHT: Record<ToastTone, string> = {
  default: "var(--sp-star-0)",
  success: "var(--sp-mint)",
  quiet: "var(--sp-lilac)",
  error: "var(--sp-danger)",
};

function ToastItem({ toast, waits }: { toast: Toast; waits: boolean }) {
  const dismiss = useToasts((s) => s.dismiss);
  const [present, remove] = usePresence();
  const ref = useRef<HTMLDivElement>(null);

  // `shownAt` changes when the same toast is replaced ("2 tasks completed" → "3 tasks
  // completed"), which must give its Undo the full time again. Behind a sheet its time stands
  // still: what it offers is still there when the sheet is gone.
  const left = useRef({ of: toast.shownAt, ms: toast.duration });
  useEffect(() => {
    if (left.current.of !== toast.shownAt) left.current = { of: toast.shownAt, ms: toast.duration };
    if (waits) return;
    const since = Date.now();
    const t = setTimeout(() => dismiss(toast.id), left.current.ms);
    return () => {
      clearTimeout(t);
      left.current.ms = Math.max(1500, left.current.ms - (Date.now() - since));
    };
  }, [toast.id, toast.duration, toast.shownAt, waits, dismiss]);

  // It springs up from below the edge, and sinks back.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rise = play(
      el,
      [
        { opacity: 0, transform: "translateY(90px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 500, easing: SPRING },
    );
    // On its way it passes over the tab bar, and does not take a tap that is meant for that.
    if (!rise) return;
    el.style.pointerEvents = "none";
    rise.onfinish = rise.oncancel = () => (el.style.pointerEvents = "");
  }, []);
  useEffect(() => {
    if (present || !remove) return;
    const gone = setTimeout(remove, 400);
    ref.current?.animate(
      [{}, { opacity: 0, ...(calm() ? {} : { transform: "translateY(90px)" }) }],
      { duration: 250, easing: OUT, fill: "forwards" },
    );
    return () => clearTimeout(gone);
  }, [present, remove]);

  const action = toast.undo
    ? { label: "Undo", run: toast.undo }
    : toast.action && { label: toast.action.label, run: toast.action.run };
  return (
    <div
      ref={ref}
      role={toast.tone === "error" ? "alert" : "status"}
      inert={!present}
      className="glass-strong pointer-events-auto flex min-h-[50px] max-w-full items-center gap-3 rounded-[25px] py-1 pl-[18px] pr-[18px] text-[14px] font-medium leading-5"
    >
      <span
        className="sp-dot"
        style={{ "--c": LIGHT[toast.tone] } as CSSProperties}
        aria-hidden="true"
      />
      <p className="min-w-0 py-2 text-fg">{toast.message}</p>
      {action && (
        <button
          type="button"
          onClick={() => {
            action.run();
            dismiss(toast.id);
          }}
          className="-mr-1.5 h-10 shrink-0 rounded-chip px-1.5 font-semibold text-accent"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

/** What just happened, and its Undo, above the tab bar and the home indicator. */
export function Toaster() {
  const toasts = useToasts((s) => s.toasts);
  const waits = useUi((s) => s.sheets > 0 || s.commandOpen);
  return createPortal(
    <div
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      data-toasts
      // They belong to the page: a sheet over it has the screen, and its keyboard, to itself.
      data-waits={waits || undefined}
      inert={waits}
      className="pointer-events-none fixed right-0 z-[59] flex flex-col items-center gap-2 px-4 transition-[opacity,translate] duration-200 data-[waits]:translate-y-6 data-[waits]:opacity-0"
      style={{ left: "var(--nav-w)", bottom: "calc(var(--toast-bottom) + var(--kb))" }}
    >
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} waits={waits} />
        ))}
      </AnimatePresence>
    </div>,
    document.body,
  );
}
