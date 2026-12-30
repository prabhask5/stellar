"use client";

import type { BlockList, BlockListSite, FocusSettings, FocusState } from "@stellar/db";
import { isBlockingActive } from "@stellar/shared";
import { useMemo, useState } from "react";
import { applyMove, ListFormSheet, rebalance } from "@/components/tasks/lists";
import { Button, IconButton } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { cx } from "@/components/ui/cx";
import { inputClass } from "@/components/ui/field";
import { GlassCard } from "@/components/ui/glass-card";
import { ChevronDownIcon, DragIcon, EditIcon, PlusIcon, XIcon } from "@/components/ui/icons";
import { Sheet } from "@/components/ui/sheet";
import { Sortable, SortableItem } from "@/components/ui/sortable";
import { Switch } from "@/components/ui/switch";
import {
  addSites,
  createBlockList,
  deleteBlockList,
  removeSite,
  toggleBlockList,
  updateBlockList,
} from "@/lib/client/data/focus";
import { updateRow } from "@/lib/client/data/core";
import { rankBetween } from "@stellar/shared";

export interface BlockingProps {
  state: FocusState;
  settings: FocusSettings;
  lists: BlockList[];
  sites: BlockListSite[];
}

function siteCounts(sites: readonly BlockListSite[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const s of sites) map.set(s.block_list_id, (map.get(s.block_list_id) ?? 0) + 1);
  return map;
}

/**
 * Which lists are blocked. During focus (running or paused) it reads "Blocking
 * now"; during breaks "Sites open during break". Chips toggle lists at any time.
 */
export function BlockingCard({ state, settings, lists, sites }: BlockingProps) {
  const [managing, setManaging] = useState(false);
  const sorted = useMemo(() => [...lists].sort((a, b) => a.sort_order - b.sort_order), [lists]);
  const counts = useMemo(() => siteCounts(sites), [sites]);
  const active = new Set(settings.active_block_list_ids);
  const blocking = isBlockingActive(state);
  const onBreak = state.phase !== "focus" && state.status !== "idle";
  const anyActive = sorted.some((l) => active.has(l.id));
  const title = blocking
    ? anyActive
      ? "Blocking now"
      : "Nothing is blocked"
    : onBreak
      ? "Sites open during break"
      : "Will block";

  return (
    <GlassCard
      radius="card"
      as="section"
      aria-labelledby="blocking-title"
      className="wash-gold px-5 py-[18px]"
      data-testid="blocking-card"
      data-blocking={blocking && anyActive}
    >
      <div className="sp-ink">
        <div className="mb-3 flex min-h-9 items-center justify-between gap-4">
          <h2 id="blocking-title" className="text-title3">
            {title}
          </h2>
          <button
            type="button"
            onClick={() => setManaging(true)}
            className="-mr-2.5 flex h-9 items-center rounded-chip px-2.5 font-medium text-accent hover:bg-fill-selected"
          >
            Edit lists
          </button>
        </div>
        {sorted.length === 0 ? (
          <p className="text-subhead text-fg-2">
            No block lists yet. Create one to keep distracting sites closed while you focus.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Block lists">
            {sorted.map((l) => {
              const n = counts.get(l.id) ?? 0;
              const on = active.has(l.id);
              return (
                <Chip
                  key={l.id}
                  active={on}
                  onClick={() => toggleBlockList(l.id)}
                  aria-label={`${l.name}, ${n} ${n === 1 ? "site" : "sites"}, ${on ? "on" : "off"}`}
                  className={cx(
                    "!h-[34px] max-w-full !gap-1 !rounded-full",
                    on && "!text-[#fbd793]",
                  )}
                >
                  {l.emoji && <span aria-hidden="true">{l.emoji}</span>}
                  <span className="min-w-0 truncate tnum">
                    {l.name}
                    {on && ` · ${n} ${n === 1 ? "site" : "sites"}`}
                  </span>
                </Chip>
              );
            })}
          </div>
        )}
        {sorted.length > 0 && !onBreak && (
          <p className="mt-3 text-[13px] leading-[18px] text-fg-2">
            Blocking stays on while paused. It lifts when the focus phase ends, on every device.
          </p>
        )}
      </div>
      <BlockListsSheet
        open={managing}
        onOpenChange={setManaging}
        lists={sorted}
        sites={sites}
        active={active}
      />
    </GlassCard>
  );
}

function ListEditor({
  list,
  sites,
  handle,
  on,
}: {
  /** Switched on: its sites are blocked during focus. Off keeps the list and its sites. */
  on: boolean;
  list: BlockList;
  sites: BlockListSite[];
  handle: React.HTMLAttributes<HTMLElement>;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [message, setMessage] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const mine = useMemo(
    () =>
      sites
        .filter((s) => s.block_list_id === list.id)
        .sort((a, b) => a.pattern.localeCompare(b.pattern)),
    [sites, list.id],
  );

  const add = (value: string) => {
    if (!value.trim()) return;
    const r = addSites(list.id, value);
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
    <div data-testid="block-list" data-list={list.name}>
      <div className="flex min-h-[56px] items-center gap-1 pl-3 pr-1">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 text-left sm:gap-3"
        >
          <span
            className={cx(
              "flex size-9 shrink-0 items-center justify-center rounded-chip bg-fill-subtle text-[18px] transition-opacity duration-200",
              !on && "opacity-45 grayscale",
            )}
            aria-hidden="true"
          >
            {list.emoji ?? "🚫"}
          </span>
          <span className="min-w-0 flex-1">
            <span dir="auto" className={cx("block truncate", on ? "text-fg" : "text-fg-2")}>
              {list.name}
            </span>
            <span className="block truncate text-footnote text-fg-2 tnum">
              {mine.length === 1 ? "1 site" : `${mine.length} sites`} · {on ? "On" : "Off"}
            </span>
          </span>
          <ChevronDownIcon
            size={16}
            className={cx(
              "shrink-0 text-fg-2 transition-transform duration-200 max-[429px]:hidden",
              open && "rotate-180",
            )}
          />
        </button>
        <span className="flex h-11 shrink-0 items-center px-1 sm:px-1.5">
          <Switch
            checked={on}
            onChange={() => toggleBlockList(list.id)}
            label={`Block ${list.name} during focus`}
          />
        </span>
        <IconButton
          label={`Edit ${list.name}`}
          variant="plain"
          size={40}
          className="max-[359px]:!w-8"
          onClick={() => setEditing(true)}
        >
          <EditIcon size={18} />
        </IconButton>
        <button
          type="button"
          {...handle}
          aria-label={`Reorder ${list.name}`}
          className="sp-quiet flex size-9 cursor-grab touch-none items-center justify-center rounded-chip text-fg-2/70 hover:bg-fill-selected active:cursor-grabbing touch:size-11 max-[359px]:!w-8"
        >
          <DragIcon size={18} />
        </button>
      </div>
      {open && (
        <div className="border-t border-separator px-3 pb-3 pt-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              add(text);
            }}
            className="flex items-start gap-2"
          >
            <label htmlFor={`sites-${list.id}`} className="sr-only">
              Websites to block in {list.name}
            </label>
            <textarea
              autoComplete="off"
              enterKeyHint="enter"
              id={`sites-${list.id}`}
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
              placeholder="youtube.com, x.com"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={message?.tone === "error" || undefined}
              aria-describedby={message ? `sites-msg-${list.id}` : undefined}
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
              id={`sites-msg-${list.id}`}
              role={message.tone === "error" ? "alert" : "status"}
              className={cx(
                "mt-2 text-footnote",
                message.tone === "error" ? "text-danger" : "text-fg-2",
              )}
            >
              {message.text}
            </p>
          )}
          {mine.length > 0 ? (
            <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={`Sites in ${list.name}`}>
              {mine.map((s) => (
                <li
                  key={s.id}
                  className="flex h-9 max-w-full items-center gap-0.5 rounded-full border border-hairline bg-fill-subtle pl-3 pr-0.5 text-[14px] text-fg"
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
      )}
      <ListFormSheet
        open={editing}
        onOpenChange={setEditing}
        list={list}
        noun="block list"
        table="sp_block_lists"
        defaultEmoji="🚫"
        onCreate={() => {}}
        onUpdate={updateBlockList}
        onDelete={deleteBlockList}
        deleteWarning={
          mine.length
            ? `Its ${mine.length === 1 ? "site goes" : `${mine.length} sites go`} with it.`
            : "There is nothing in it."
        }
      />
    </div>
  );
}

/** Block list manager: create, switch on and off, rename, pick an emoji, delete, and edit each list's sites. */
export function BlockListsSheet({
  open,
  onOpenChange,
  lists,
  sites,
  active,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lists: BlockList[];
  sites: BlockListSite[];
  /** Ids of the lists that are switched on. */
  active: ReadonlySet<string>;
}) {
  const [creating, setCreating] = useState(false);
  return (
    <>
      <Sheet
        open={open}
        onOpenChange={onOpenChange}
        title="Block lists"
        description="Sites in the lists you switch on are blocked by the browser extension while a focus phase runs. Switch a list off to keep it without blocking it."
        detent={lists.length > 0 ? "large" : undefined}
        width={520}
      >
        <div className="flex flex-col gap-3" data-testid="block-lists">
          {lists.length > 0 && (
            <Sortable
              ids={lists.map((l) => l.id)}
              onMove={(id, b, a) =>
                applyMove(
                  lists,
                  id,
                  b,
                  a,
                  (moved, before, after) =>
                    updateRow("sp_block_lists", moved, { sort_order: rankBetween(before, after) }),
                  () => rebalance("sp_block_lists"),
                )
              }
            >
              <div className="soft sp-lines overflow-hidden rounded-list">
                {lists.map((l) => (
                  <SortableItem key={l.id} id={l.id}>
                    {({ handle, dragging }) => (
                      <div className={dragging ? "bg-[#241e52]" : undefined}>
                        <ListEditor list={l} sites={sites} handle={handle} on={active.has(l.id)} />
                      </div>
                    )}
                  </SortableItem>
                ))}
              </div>
            </Sortable>
          )}
          <Button
            variant="tinted"
            block
            icon={<PlusIcon size={18} />}
            onClick={() => setCreating(true)}
          >
            New block list
          </Button>
        </div>
      </Sheet>
      <ListFormSheet
        open={creating}
        onOpenChange={setCreating}
        noun="block list"
        table="sp_block_lists"
        defaultEmoji="🚫"
        onCreate={(name, emoji) => createBlockList(name, emoji)}
        onUpdate={updateBlockList}
      />
    </>
  );
}
