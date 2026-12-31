"use client";

import type { BlockedSite, FocusSettings, FocusState, SiteList } from "@stellar/db";
import { isBlockingActive } from "@stellar/shared";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { inputClass } from "@/components/ui/field";
import { GlassCard } from "@/components/ui/glass-card";
import { FocusIcon, XIcon } from "@/components/ui/icons";
import { NuclearIcon } from "@/components/ui/icons-more";
import { Sheet } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { addSites, removeSite, updateFocusSettings } from "@/lib/client/data/focus";

/** What each list is, in words. */
const LISTS = {
  focus: {
    name: "Focus block list",
    Icon: FocusIcon,
    on: "focus_list_on",
    empty: "Sites you put here are blocked while you focus.",
    about: "Blocked in every browser with Stellar Focus while you focus, and while you pause.",
    off: "Off. These sites stay open.",
    example: "youtube.com, x.com",
  },
  nuclear: {
    name: "Nuclear block list",
    Icon: NuclearIcon,
    on: "nuclear_list_on",
    empty: "Sites you put here are blocked all the time, timer or not.",
    about: "Blocked in every browser with Stellar Focus, all the time.",
    off: "Off. These sites are open.",
    example: "tiktok.com, reddit.com",
  },
} as const;

export interface BlockingProps {
  state: FocusState;
  settings: FocusSettings;
  sites: readonly BlockedSite[];
}

/** The two block lists, a card each: what is blocked while you focus, and what always is. */
export function BlockLists({ state, settings, sites }: BlockingProps) {
  const focusing = isBlockingActive(state);
  const onBreak = state.phase !== "focus" && state.status !== "idle";
  return (
    <div className="flex flex-col gap-3" data-testid="block-lists">
      <ListCard
        list="focus"
        settings={settings}
        sites={sites}
        tone={onBreak ? "break" : "focus"}
        line={
          focusing
            ? "Blocking now, paused or not."
            : onBreak
              ? "Open during your break."
              : "Blocked while you focus."
        }
      />
      <ListCard
        list="nuclear"
        settings={settings}
        sites={sites}
        tone="nuclear"
        line="Blocked all the time."
      />
    </div>
  );
}

function ListCard({
  list,
  settings,
  sites,
  tone,
  line,
}: {
  list: SiteList;
  settings: FocusSettings;
  sites: readonly BlockedSite[];
  tone: "focus" | "break" | "nuclear";
  /** What is true of its sites now. */
  line: string;
}) {
  const [editing, setEditing] = useState(false);
  const { name, Icon, on: column, empty, off } = LISTS[list];
  // Kept from before there was a switch, it is not there yet: then it is on, as in the database.
  const on = settings[column] !== false;
  const mine = useMemo(
    () =>
      sites
        .filter((s) => s.list === list)
        .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0)),
    [sites, list],
  );
  const patterns = useMemo(() => mine.map((s) => s.pattern), [mine]);
  return (
    <GlassCard
      radius="card"
      as="section"
      aria-labelledby={`list-${list}`}
      className="wash-tone px-5 py-[18px]"
      data-testid={`${list}-list`}
      data-tone={on ? tone : "off"}
    >
      <div className="sp-ink">
        <div className="mb-3 flex min-h-9 items-center justify-between gap-3">
          <h2 id={`list-${list}`} className="flex min-w-0 items-center gap-2.5 text-title3">
            <Icon
              size={24}
              className="shrink-0 text-[var(--tone)] transition-[color] duration-300"
            />
            <span>{name}</span>
          </h2>
          <Switch
            checked={on}
            onChange={(checked) => updateFocusSettings({ [column]: checked })}
            label={name}
          />
        </div>
        {patterns.length > 0 ? (
          <SomeSites key={patterns.join()} patterns={patterns} label={`Sites in ${name}`} />
        ) : (
          <p className="text-subhead text-fg-2">{empty}</p>
        )}
        <div className="mt-2.5 flex items-center justify-between gap-3">
          <p className="text-footnote text-fg-2">
            {patterns.length === 0 ? "No sites yet" : on ? line : off}
          </p>
          <button
            type="button"
            onClick={() => setEditing(true)}
            aria-label={`${patterns.length ? "Edit" : "Add"} sites, ${name}`}
            className="-mr-2.5 flex h-9 shrink-0 items-center rounded-chip px-2.5 font-medium text-accent hover:bg-fill-selected touch:-my-1 touch:h-11"
          >
            {patterns.length ? "Edit sites" : "Add sites"}
          </button>
        </div>
      </div>
      <SitesSheet open={editing} onOpenChange={setEditing} list={list} sites={mine} />
    </GlassCard>
  );
}

const SITE = "sp-site flex h-[34px] items-center rounded-full px-[13px] text-[14px] font-medium";
const GAP = 8;
/** More than this are never on one line. */
const MOST = 12;

/** As many of the sites as one line has room for, the newest first, and how many more there are. */
function SomeSites({ patterns, label }: { patterns: readonly string[]; label: string }) {
  const row = useRef<HTMLUListElement>(null);
  const widths = useRef<number[]>([]);
  const [shown, setShown] = useState(MOST);
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    // All of them are there once, before anything is painted, to be measured.
    if (!widths.current.length)
      widths.current = [...el.children].map((c) => c.getBoundingClientRect().width);
    const fit = () => {
      const all = widths.current.slice(0, Math.min(MOST, patterns.length));
      const more = 34 + 8 * String(patterns.length).length;
      let used = 0;
      let n = 0;
      for (const width of all) {
        const rest = n + 1 < patterns.length ? GAP + more : 0;
        if (n > 0 && used + width + rest > el.clientWidth) break;
        used += width + GAP;
        n++;
      }
      setShown(n);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [patterns]);
  const more = patterns.length - Math.min(shown, patterns.length);
  return (
    <ul ref={row} aria-label={label} className="flex gap-2 overflow-hidden">
      {patterns.slice(0, shown).map((pattern) => (
        <li key={pattern} className={cx(SITE, shown === 1 ? "min-w-0" : "shrink-0")}>
          <span className="truncate">{pattern}</span>
        </li>
      ))}
      {more > 0 && (
        <li className={cx(SITE, "shrink-0 tnum")} aria-label={`and ${more} more`}>
          +{more}
        </li>
      )}
    </ul>
  );
}

/** The websites of one list: put some in, take some out. */
function SitesSheet({
  open,
  onOpenChange,
  list,
  sites,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  list: SiteList;
  sites: readonly BlockedSite[];
}) {
  const { name, about, example } = LISTS[list];
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={name} description={about} width={520}>
      <SitesEditor list={list} name={name} example={example} sites={sites} />
    </Sheet>
  );
}

function SitesEditor({
  list,
  name,
  example,
  sites,
}: {
  list: SiteList;
  name: string;
  example: string;
  sites: readonly BlockedSite[];
}) {
  const [text, setText] = useState("");
  const [message, setMessage] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  /** Put in while this sheet is open. */
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const sorted = useMemo(
    () => [...sites].sort((a, b) => a.pattern.localeCompare(b.pattern)),
    [sites],
  );

  const add = (value: string) => {
    if (!value.trim()) return;
    const r = addSites(list, value);
    setAdded((before) => new Set([...before, ...r.added]));
    const notes: string[] = [];
    if (r.invalid.length)
      notes.push(
        r.invalid.length === 1
          ? (r.invalid[0]?.message ?? "")
          : `${r.invalid.length} entries are not valid websites: ${r.invalid.map((i) => i.input).join(", ")}.`,
      );
    if (r.duplicates.length)
      notes.push(
        r.duplicates.length === 1
          ? `${r.duplicates[0]} is already in this list.`
          : `${r.duplicates.length} were already in this list.`,
      );
    setMessage(
      notes.length ? { tone: r.invalid.length ? "error" : "info", text: notes.join(" ") } : null,
    );
    // Keep only what still needs fixing in the box.
    setText(r.invalid.map((i) => i.input).join("\n"));
  };

  return (
    <div className="soft rounded-list p-3" data-testid="sites-editor">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          add(text);
        }}
        className="flex items-start gap-2"
      >
        <label htmlFor={`sites-${list}`} className="sr-only">
          Websites for {name}
        </label>
        <textarea
          autoComplete="off"
          enterKeyHint="enter"
          id={`sites-${list}`}
          rows={text.includes("\n") ? 3 : 1}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (message) setMessage(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              add(text);
            }
          }}
          onPaste={(e) => {
            const pasted = e.clipboardData?.getData("text") ?? "";
            // Several lines pasted at once are added straight away.
            if (/[\n,]/.test(pasted.trim())) {
              e.preventDefault();
              add(`${text}\n${pasted}`);
            }
          }}
          placeholder={example}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={message?.tone === "error" || undefined}
          aria-describedby={message ? `sites-msg-${list}` : undefined}
          className={cx(
            inputClass,
            "h-auto min-h-11 min-w-0 flex-1 resize-none py-2.5 leading-snug placeholder:whitespace-nowrap",
          )}
        />
        <Button type="submit" variant="tinted" disabled={!text.trim()}>
          Add
        </Button>
      </form>
      {message && (
        <p
          id={`sites-msg-${list}`}
          role={message.tone === "error" ? "alert" : "status"}
          className={cx(
            "mt-2 text-footnote [overflow-wrap:anywhere]",
            message.tone === "error" ? "text-danger" : "text-fg-2",
          )}
        >
          {message.text}
        </p>
      )}
      {sorted.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Its sites">
          {sorted.map((s) => (
            <li
              key={s.id}
              className={cx(
                "flex h-9 max-w-full items-center gap-0.5 rounded-full border border-hairline bg-fill-subtle pl-3 pr-0.5 text-[14px] text-fg",
                added.has(s.pattern) && "sp-site-new",
              )}
            >
              <span className="min-w-0 truncate" title={s.pattern}>
                {s.pattern}
              </span>
              <button
                type="button"
                aria-label={`Remove ${s.pattern}`}
                onClick={() => removeSite(s.id)}
                className="flex size-8 shrink-0 items-center justify-center rounded-full text-fg-2 hover:bg-fill-selected hover:text-fg"
              >
                <XIcon size={14} strokeWidth={2.2} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-footnote text-fg-2">
          No sites yet. A domain covers all of its subdomains.
        </p>
      )}
    </div>
  );
}
