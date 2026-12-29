import { useRef } from "react";
import { type CollectionTable, findRow } from "../cache";
import { WORDS } from "../kept";
import { wroteOver } from "./core";

/**
 * A row as it was when its sheet was opened. What another device changes meanwhile does not touch
 * the form somebody is writing in: it is put together with it when they are done (`settled`).
 */
export function useOpened<T extends { id: string }>(open: boolean, row: T | null): T | null {
  const opened = useRef<{ open: boolean; row: T | null }>({ open: false, row: null });
  const was = opened.current;
  if (open && (!was.open || was.row?.id !== row?.id)) opened.current = { open, row };
  else if (!open && was.open) opened.current = { open, row: was.row };
  return opened.current.row;
}

/** The same value, however an empty one or a time of day is written. */
const same = (a: unknown, b: unknown): boolean => {
  const [x, y] = [a ?? "", b ?? ""];
  if (typeof x === "string" && typeof y === "string" && /^\d\d:\d\d(:00)?$/.test(x))
    return x.slice(0, 5) === y.slice(0, 5);
  return JSON.stringify(x) === JSON.stringify(y);
};

/**
 * What the owner wrote in a form, over the row as it is now: a field they left alone keeps what
 * another device has made of it, and words that both of them wrote are both kept.
 */
export function settled<T extends object>(
  table: CollectionTable,
  opened: { id: string },
  fields: T,
): T {
  const was = opened as unknown as Record<string, unknown>;
  const now = (findRow(table, opened.id) ?? opened) as unknown as Record<string, unknown>;
  const out = { ...fields } as Record<string, unknown>;
  for (const [column, mine] of Object.entries(fields)) {
    if (same(mine, was[column])) out[column] = now[column];
    else if (WORDS.has(column) && !same(now[column], was[column]) && !same(now[column], mine))
      wroteOver(table, opened.id, column, mine, now[column]);
  }
  return out as T;
}
