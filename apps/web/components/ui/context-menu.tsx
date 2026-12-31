"use client";

import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBack } from "@/lib/client/back";
import { cx } from "./cx";

export interface MenuItem {
  label: string;
  run: () => void;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
}

/**
 * A right-click menu for rows and cards on desktop: placed at the pointer and kept inside
 * the window; arrow keys move, Enter chooses, Escape and any outside click close, and
 * focus goes back to where it was. Touch devices never see it: there the same actions are
 * swipe actions and sheets. Loaded on demand by `useLazyContextMenu`.
 */
export function ContextMenu({
  request,
  onClose,
}: {
  request: { x: number; y: number; items: MenuItem[] };
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    returnTo.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const r = el.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(request.x, window.innerWidth - r.width - 8)),
      top: Math.max(8, Math.min(request.y, window.innerHeight - r.height - 8)),
    });
  }, [request]);

  useEffect(() => {
    const away = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("scroll", onClose, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("scroll", onClose, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  useBack(true, onClose);
  const close = () => {
    onClose();
    returnTo.current?.focus?.();
  };

  // Over a sheet the focus stays in that, so the keys are heard before anybody else hears them.
  const can = request.items.flatMap((item, i) => (item.disabled ? [] : [i]));
  const [at, setAt] = useState(can[0] ?? -1);
  const choose = (i: number) => {
    const item = request.items[i];
    if (!item || item.disabled) return;
    close();
    item.run();
  };
  const onKey = (e: KeyboardEvent) => {
    const n = can.indexOf(at);
    if (e.key === "Escape" || e.key === "Tab") close();
    else if (e.key === "ArrowDown") setAt(can[(n + 1) % can.length] ?? -1);
    else if (e.key === "ArrowUp") setAt(can[(n - 1 + can.length) % can.length] ?? -1);
    else if (e.key === "Home") setAt(can[0] ?? -1);
    else if (e.key === "End") setAt(can.at(-1) ?? -1);
    else if (e.key === "Enter" || e.key === " ") choose(at);
    // Any other key is for something else: the menu makes room for it.
    else return /^(Shift|Control|Alt|Meta)$/.test(e.key) ? undefined : close();
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const latest = useRef(onKey);
  useLayoutEffect(() => {
    latest.current = onKey;
  });
  useEffect(() => {
    const hear = (e: KeyboardEvent) => latest.current(e);
    window.addEventListener("keydown", hear, true);
    return () => window.removeEventListener("keydown", hear, true);
  }, []);
  const placed = pos !== null;
  useEffect(() => {
    if (placed) ref.current?.querySelectorAll<HTMLElement>("[role=menuitem]")[at]?.focus();
  }, [placed, at]);

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label="Actions"
      data-testid="context-menu"
      data-over-sheet=""
      className="glass-strong pointer-events-auto fixed z-[90] min-w-[200px] animate-fade rounded-[14px] p-1.5 shadow-[0_18px_50px_rgba(0,0,0,0.5)]"
      style={{
        left: pos?.left ?? request.x,
        top: pos?.top ?? request.y,
        visibility: pos ? "visible" : "hidden",
      }}
    >
      {request.items.map((item, i) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          aria-disabled={item.disabled || undefined}
          data-at={i === at || undefined}
          onClick={() => choose(i)}
          onPointerMove={() => !item.disabled && setAt(i)}
          className={cx(
            "flex h-9 w-full items-center gap-2.5 rounded-thumb px-2.5 text-left text-[14px] outline-none",
            "data-at:bg-fill-selected",
            item.danger ? "text-danger" : "text-fg",
            item.disabled && "opacity-40",
          )}
        >
          {item.icon && <span className="shrink-0 text-current opacity-80">{item.icon}</span>}
          {item.label}
        </button>
      ))}
    </div>,
    document.body,
  );
}
