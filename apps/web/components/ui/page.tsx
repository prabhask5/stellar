"use client";

import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { loadLight, withLight } from "@/lib/client/light";
import { useSync } from "@/lib/client/sync-store";
import { isWide } from "@/lib/client/wide";
import { cx } from "./cx";

/** A page whose data arrives this quickly simply shows it. */
const DUST_AFTER_MS = 160;

/**
 * Page container: respects every safe area and leaves room for the tab bar.
 *
 * While `waiting`, the page is laid out with sample content nobody can see, and dust in the
 * same shape stands in for it (see lib/client/light/dust.ts).
 *
 * On phones it also gives the page the iOS large-title behaviour: once the large title
 * has scrolled under the status bar, a compact glass bar with the same title fades in at
 * the top. The bar is fixed and only its opacity and transform change, so scrolling
 * itself is never animated.
 */
export function Page({
  children,
  className,
  waiting = false,
}: {
  children: ReactNode;
  className?: string;
  waiting?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const titleEl = useRef<HTMLSpanElement>(null);
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const main = ref.current;
    if (!waiting || !main) return;
    const t = setTimeout(() => {
      void loadLight()
        // The page itself says whether it still waits: the answer may have come meanwhile.
        .then((light) => {
          if (!main.isConnected || !main.dataset.waiting) return;
          light.sleep(main);
          // Nobody answers, and that has been said already: no comet goes on looking.
          if (useSync.getState().lost) light.burnOut();
        })
        .catch(() => {});
    }, DUST_AFTER_MS);
    return () => clearTimeout(t);
  }, [waiting]);
  // Another tab of a page that waits has shapes of its own.
  useEffect(() => {
    const main = ref.current;
    if (waiting && main) withLight((light) => light.waiting() && light.sleep(main));
  });
  // The real rows are in the page now; the dust opens over them before they are painted.
  const waited = useRef(false);
  useLayoutEffect(() => {
    if (waiting) waited.current = true;
    else if (waited.current) {
      waited.current = false;
      withLight((light) =>
        light.waiting() ? light.wake() : ref.current && light.grow(ref.current),
      );
    }
  }, [waiting]);

  // Phones only; on wider screens the bar does not exist and nothing is observed. The heading
  // is looked up again after each render of the page (a list opening swaps it), which costs
  // one query; nothing watches the DOM in between.
  const watched = useRef<Element | null>(null);
  const observer = useRef<IntersectionObserver | null>(null);
  useEffect(() => {
    const main = ref.current;
    if (!main || typeof IntersectionObserver === "undefined") return;
    if (isWide()) return;
    const h1 = main.querySelector("h1");
    if (titleEl.current) titleEl.current.textContent = (h1?.textContent ?? "").trim();
    if (!h1 || h1 === watched.current) return;
    observer.current?.disconnect();
    watched.current = h1;
    // Where the small title stands: the large one is gone once it is above that.
    const inset = (titleEl.current?.parentElement?.offsetHeight ?? 44) - 38;
    observer.current = new IntersectionObserver(
      ([entry]) =>
        // (Gone with what was on the page before, it has not been scrolled away.)
        setCompact(
          Boolean(entry?.target.isConnected) &&
            !entry!.isIntersecting &&
            entry!.boundingClientRect.top < 100,
        ),
      { rootMargin: `-${Math.round(inset)}px 0px 0px 0px`, threshold: 0 },
    );
    observer.current.observe(h1);
  });
  useEffect(() => () => observer.current?.disconnect(), []);

  return (
    <>
      <div
        aria-hidden="true"
        data-testid="compact-title"
        data-shown={compact || undefined}
        className={cx(
          "sp-compact-bar pointer-events-none fixed inset-x-0 top-0 z-30 flex items-end justify-center md:hidden",
          // Hidden outright when not shown: an invisible blurred layer is still composited.
          "transition-[opacity,transform,visibility] duration-200 ease-out",
          compact ? "visible translate-y-0 opacity-100" : "invisible -translate-y-1 opacity-0",
        )}
        style={{
          height: "var(--bar-h)",
          paddingLeft: "max(56px, var(--sal))",
          paddingRight: "max(56px, var(--sar))",
        }}
      >
        <span
          ref={titleEl}
          className="flex h-11 min-w-0 items-center truncate text-headline text-fg"
        />
      </div>
      <main
        ref={ref}
        data-waiting={waiting || undefined}
        aria-busy={waiting || undefined}
        className={cx("w-full px-safe pb-clearance", className)}
        style={{ paddingTop: "var(--page-top)" }}
      >
        {waiting && (
          <p role="status" className="sr-only">
            Loading
          </p>
        )}
        {children}
      </main>
    </>
  );
}

/**
 * The large title. Each letter arrives by itself, so each is an element; it is read as one word, and a
 * line ends only between two of its words.
 */
export function PageTitle({ children, className }: { children: string; className?: string }) {
  let i = 0;
  const letters = (part: string) =>
    [...part].map((c) => (
      <span key={i} data-c={c} style={{ "--i": i++ } as CSSProperties}>
        {c}
      </span>
    ));
  return (
    <h1 className={cx("sp-title", className)} aria-label={children}>
      {children.split(/( )/).map((part, at) => (
        <span
          key={at}
          aria-hidden="true"
          className={part === " " ? undefined : "whitespace-nowrap"}
        >
          {part === " " ? part : letters(part)}
        </span>
      ))}
    </h1>
  );
}

export function PageHeader({
  title,
  eyebrow,
  actions,
  className,
}: {
  title: string;
  eyebrow?: string;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header
      data-page-head
      tabIndex={-1}
      className={cx(
        "mb-[18px] flex items-start justify-between gap-5 outline-none md:mb-[22px]",
        className,
      )}
    >
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow text-fg-2">{eyebrow}</p>}
        <PageTitle>{title}</PageTitle>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2.5">{actions}</div>}
    </header>
  );
}

/** The heading of a part of a page, with its one action. */
export function SectionTitle({
  children,
  id,
  action,
  className,
}: {
  children: ReactNode;
  id?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("flex min-h-9 items-center justify-between gap-4", className)}>
      <h2 id={id} data-arrive className="text-title3">
        {children}
      </h2>
      {action}
    </div>
  );
}

/** A calm, gently cosmic line for empty lists: a small sun on its way across an open sky. */
export function EmptyState({
  title,
  body,
  action,
  className,
}: {
  title: string;
  body?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("flex flex-col items-center px-6 pb-10 pt-11 text-center", className)}>
      <svg width="120" height="64" viewBox="0 0 120 64" className="mb-[18px]" aria-hidden="true">
        <path
          d="M8 50Q60 8 112 50"
          fill="none"
          stroke="var(--sp-lilac)"
          strokeOpacity=".5"
          strokeWidth="1.5"
          strokeDasharray="1 7"
          strokeLinecap="round"
        />
        <circle cx="60" cy="29" r="8" fill="var(--sp-accent)" />
        <circle cx="60" cy="29" r="16" fill="var(--sp-accent)" opacity=".16" />
      </svg>
      <p className="text-title3 text-fg">{title}</p>
      {body && <p className="mt-1 max-w-[320px] text-[15px] leading-[21px] text-fg-2">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
