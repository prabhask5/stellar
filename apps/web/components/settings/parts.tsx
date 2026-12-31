"use client";

import { Orbiting } from "@stellar/ui-tokens/orbiting";
import { type ReactNode, useId } from "react";
import { cx } from "@/components/ui/cx";
import { ChevronDownIcon, ChevronRightIcon } from "@/components/ui/icons";
import { keyClass } from "@/components/ui/key";

/** At the end of a row that has no key of its own: something about it is under way. */
export const Working = () => (
  <span className="relative block h-11 w-9 shrink-0">
    <Orbiting />
  </span>
);

/** Rows on one card of glass, divided by hairlines. */
export function Rows({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div
      className="glass rounded-list px-4 py-0.5 [&>div>*+*]:border-t [&>div>*+*]:border-separator"
      role={label ? "list" : undefined}
      aria-label={label}
    >
      <div>{children}</div>
    </div>
  );
}

export interface RowProps {
  name: ReactNode;
  about?: ReactNode;
  /** What stands at its end: a switch, a small key, a value. */
  end?: ReactNode;
  /** The whole row is pressed, and leads somewhere. */
  onPress?: () => void;
  href?: string;
  /** Its control lives at its end, and the row belongs to it. */
  htmlFor?: string;
  /** Before the name. */
  leading?: ReactNode;
  item?: boolean;
  /** Which one it is, for whoever has to find it (`rowGoes`). */
  id?: string;
}

export function Row({ name, about, end, onPress, href, htmlFor, leading, item, id }: RowProps) {
  const inside = (
    <>
      {leading}
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-semibold leading-[21px] text-fg [overflow-wrap:anywhere]">
          {name}
        </span>
        {about && (
          <span className="mt-px block text-[13.5px] leading-[18px] text-fg-2">{about}</span>
        )}
      </span>
      {end ?? ((onPress || href) && <ChevronRightIcon size={20} className="shrink-0 text-fg" />)}
    </>
  );
  const shape = "flex min-h-[62px] w-full items-center gap-3 py-[11px] text-left";
  if (onPress)
    return (
      <button type="button" data-press="row" className={shape} onClick={onPress}>
        {inside}
      </button>
    );
  if (href)
    return (
      <a data-press="row" className={shape} href={href} target="_blank" rel="noreferrer">
        {inside}
      </a>
    );
  if (htmlFor)
    return (
      <label className={cx(shape, "cursor-pointer")} htmlFor={htmlFor}>
        {inside}
      </label>
    );
  return (
    <div className={shape} role={item ? "listitem" : undefined} data-row={id}>
      {inside}
    </div>
  );
}

/** Under the title of a page: what it is about. */
export const Say = ({ children }: { children: ReactNode }) => (
  <p className="sp-over-sky mb-3 text-[15px] leading-[21px] text-fg-2">{children}</p>
);
/** A heading between two cards of a page. */
export const Heading = ({ children, id }: { children: ReactNode; id?: string }) => (
  <h2 id={id} className="sp-over-sky mb-2 mt-[22px] text-title3">
    {children}
  </h2>
);
/** What is good to know, at the end of a page. */
export const Note = ({ children, live }: { children: ReactNode; live?: boolean }) => (
  <p
    className="sp-over-sky mt-3 text-[13.5px] leading-[19px] text-fg-2 [&_code]:font-mono [&_code]:text-[13px] [&_code]:text-fg"
    role={live ? "status" : undefined}
  >
    {children}
  </p>
);

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  /** What the closed control shows when the full label is too long for a row. */
  short?: string;
}

/**
 * A choice at the end of a row. What is seen is a small key, as wide as the chosen value; the
 * select itself lies invisible on top of it and still opens the system's picker. A bare select is
 * as wide as its longest option, and iOS ignores its text alignment.
 */
export function InlineSelect<T extends string>({
  value,
  onChange,
  options,
  label,
  id,
}: {
  value: T;
  onChange: (value: T) => void;
  options: readonly SelectOption<T>[];
  label: string;
  id?: string;
}) {
  const own = useId();
  const chosen = options.find((o) => o.value === value);
  const current = chosen?.label ?? value;
  return (
    <span
      className={cx(
        keyClass({ small: true }),
        "max-w-[52vw] !gap-1 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent md:max-w-[280px]",
      )}
    >
      <span aria-hidden className="min-w-0 truncate">
        {chosen?.short ?? current}
      </span>
      <ChevronDownIcon size={14} className="shrink-0" />
      <select
        id={id ?? own}
        aria-label={label}
        // The full text of a value too long for the row.
        title={current}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </span>
  );
}

export const rowInput =
  "-mr-2 h-11 rounded-chip bg-transparent px-2 text-right text-fg-2 outline-none [color-scheme:dark] hover:text-fg focus-visible:outline-2 focus-visible:outline-accent";

/** "just now", "5 minutes ago", "3 hours ago", "yesterday", "on December 3". */
export function relativeTime(iso: string, now = Date.now()): string {
  const minutes = Math.floor(Math.max(0, now - Date.parse(iso)) / 60_000);
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? "an hour ago" : `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return days === 1 ? "yesterday" : `${days} days ago`;
  return `on ${new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric" })}`;
}

/** The day alone: "today", "yesterday", "December 3". */
export function dayInWords(iso: string, now = Date.now()): string {
  const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(now) - midnight(Date.parse(iso))) / 86_400_000);
  if (days < 1) return "today";
  if (days === 1) return "yesterday";
  return new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric" });
}

/** Names on the left, what is so on the right. */
export const Facts = ({ children }: { children: ReactNode }) => (
  <dl className="[&>*+*]:border-t [&>*+*]:border-separator">{children}</dl>
);
export const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="flex min-h-[43px] items-center justify-between gap-4 py-2 text-[15px] leading-5">
    <dt className="shrink-0 text-fg-2">{name}</dt>
    <dd className="min-w-0 text-right font-semibold tnum [overflow-wrap:anywhere]">{children}</dd>
  </div>
);
