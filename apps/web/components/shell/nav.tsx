"use client";

import {
  type ComponentType,
  type CSSProperties,
  type MouseEvent,
  useLayoutEffect,
  useRef,
} from "react";
import { usePath } from "@/lib/client/path";
import { Link } from "@/components/ui/link";
import { cx } from "@/components/ui/cx";
import {
  FocusIcon,
  GearIcon,
  GoalsIcon,
  type IconProps,
  RoutinesIcon,
  TasksIcon,
  UniverseIcon,
} from "@/components/ui/icons";
import { Mark } from "@/components/ui/mark";
import { play, SPRING } from "@/lib/client/motion";
import { toSettingsList } from "@/lib/client/settings-list";
import { SkyStatus } from "./sky-status";

export interface NavItem {
  href: string;
  label: string;
  icon: ComponentType<IconProps>;
}

export const NAV: readonly NavItem[] = [
  { href: "/", label: "Universe", icon: UniverseIcon },
  { href: "/tasks", label: "Tasks", icon: TasksIcon },
  { href: "/goals", label: "Goals", icon: GoalsIcon },
  { href: "/routines", label: "Routines", icon: RoutinesIcon },
  { href: "/focus", label: "Focus", icon: FocusIcon },
];

export function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/** Tapping the tab you are already on scrolls to the top, as a native tab bar does. */
function onTab(e: MouseEvent<HTMLAnchorElement>, href: string, pathname: string) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  if (!isActive(pathname, href) || window.scrollY <= 4) return;
  e.preventDefault();
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
}

/**
 * The light behind the page you are on. It slides to the next one and stretches on the way.
 * Its resting place is CSS alone (`--at` steps along the axis), so it is right from the first
 * paint and at every size.
 */
function Thumb({ at, axis }: { at: number; axis: "X" | "Y" }) {
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef(at);
  useLayoutEffect(() => {
    const from = last.current;
    last.current = at;
    const el = ref.current;
    if (!el || from === at || from < 0 || at < 0 || el.offsetWidth === 0) return;
    const step = axis === "X" ? el.offsetWidth : el.offsetHeight + 4;
    const stretch = 1 + Math.min(0.5, (Math.abs(at - from) * step) / 420);
    const to = (n: number) => `translate${axis}(${n * step}px)`;
    play(
      el,
      [
        { transform: to(from) },
        { transform: `${to((from + at) / 2)} scale${axis}(${stretch})`, offset: 0.13 },
        { transform: to(at) },
      ],
      { duration: 520, easing: SPRING },
    );
  }, [at, axis]);
  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={cx(
        "sp-side__thumb",
        axis === "X"
          ? "h-full w-1/5 [transform:translateX(calc(var(--at)*100%))]"
          : "h-11 w-full [transform:translateY(calc(var(--at)*(100%+4px)))] lg:h-10",
        at < 0 && "opacity-0",
      )}
      style={{ "--at": Math.max(0, at) } as CSSProperties}
    />
  );
}

/** Phone: floating glass pill with five destinations. */
export function TabBar() {
  const pathname = usePath();
  return (
    <nav
      aria-label="Main"
      className="sp-tabbar fixed z-40 p-1.5 md:hidden"
      style={{
        height: "var(--tabbar-h)",
        bottom: "var(--tabbar-bottom)",
        left: "max(16px, var(--sal))",
        right: "max(16px, var(--sar))",
      }}
    >
      <div className="relative flex h-full items-stretch">
        <Thumb at={NAV.findIndex((n) => isActive(pathname, n.href))} axis="X" />
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              data-arrived={active || undefined}
              onClick={(e) => onTab(e, href, pathname)}
              draggable={false}
              data-press="scale"
              className={cx(
                "relative z-[1] flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-[27px] transition-colors duration-200",
                active ? "font-semibold text-accent" : "text-fg-2",
              )}
            >
              <Icon size={22} />
              <span className="text-[11px] leading-3">{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

const ITEM =
  "relative z-[1] flex h-11 items-center justify-center gap-3 rounded-[12px] text-[15px] leading-5 transition-colors duration-200 lg:h-10 lg:justify-start lg:px-3";

/** Tablet: icon rail. Desktop: sidebar with labels. */
export function SideNav() {
  const pathname = usePath();
  const settingsActive = isActive(pathname, "/settings");
  return (
    <nav
      aria-label="Main"
      data-universe-nav
      className="sp-side fixed inset-y-0 left-0 z-40 hidden flex-col md:flex"
      style={{
        width: "calc(var(--nav-w) + var(--sal))",
        paddingLeft: "var(--sal)",
        paddingTop: "max(26px, calc(var(--sat) + var(--edge)))",
        paddingBottom: "max(18px, var(--sab))",
      }}
    >
      <Link
        href="/"
        aria-label="Stellar"
        className="mx-3 mb-[22px] flex h-9 items-center justify-center gap-2.5 text-[17px] font-semibold tracking-[-0.012em] text-fg lg:justify-start lg:px-3"
      >
        <Mark />
        <span className="hidden whitespace-nowrap lg:inline">Stellar</span>
      </Link>
      <ul className="relative mx-3 flex flex-1 flex-col gap-1">
        <li aria-hidden="true" className="contents">
          <Thumb at={NAV.findIndex((n) => isActive(pathname, n.href))} axis="Y" />
        </li>
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                data-arrived={active || undefined}
                aria-label={label}
                title={label}
                onClick={(e) => onTab(e, href, pathname)}
                draggable={false}
                className={cx(ITEM, active ? "font-semibold text-fg" : "text-fg-2 hover:text-fg")}
              >
                <Icon size={20} className={active ? "text-accent" : undefined} />
                <span className="hidden lg:inline">{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-col px-3">
        <SkyStatus />
        <Link
          href="/settings"
          aria-current={settingsActive ? "page" : undefined}
          aria-label="Settings"
          title="Settings"
          onClick={(e) => {
            if (!settingsActive) return;
            e.preventDefault();
            toSettingsList();
          }}
          className={cx(ITEM, settingsActive ? "font-semibold text-fg" : "text-fg-2 hover:text-fg")}
        >
          <GearIcon size={20} className={settingsActive ? "text-accent" : undefined} />
          <span className="hidden lg:inline">Settings</span>
        </Link>
      </div>
    </nav>
  );
}
