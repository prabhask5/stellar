import type { Quote, Settings } from "@stellar/db";
import { keys, queryClient } from "../cache";
import { noticed } from "@stellar/universe/bus";
import { enqueue } from "../outbox";
import { undoable } from "../messages";
import {
  changed,
  currentUserId,
  hardDeleteRow,
  insertRow,
  newId,
  nowIso,
  rememberTimeZone,
  touched,
} from "./core";

export type SettingsPatch = Partial<
  Pick<
    Settings,
    | "timezone"
    | "week_start"
    | "birthdate"
    | "lifespan_years"
    | "quality_tier"
    | "show_completed"
    | "lock_after_minutes"
    | "sky_neighbours"
    | "sky_remote"
    | "sky_aside"
  >
>;

export function updateSettings(patch: SettingsPatch): void {
  const before = queryClient.getQueryData<Settings>(keys.settings);
  queryClient.setQueryData<Settings>(keys.settings, (prev) =>
    prev ? { ...prev, ...patch } : prev,
  );
  if (patch.timezone) rememberTimeZone(patch.timezone);
  enqueue({ kind: "update_singleton", table: "sp_settings", ...changed(before ?? {}, patch) });
  noticed("settings", touched());
}

export function addQuote(text: string, author: string): Quote {
  const now = nowIso();
  const row: Quote = {
    id: newId(),
    user_id: currentUserId(),
    text: text.trim(),
    author: author.trim(),
    is_builtin: false,
    created_at: now,
    updated_at: now,
  };
  insertRow("sp_quotes", row, { id: row.id, text: row.text, author: row.author });
  return row;
}

export function deleteQuote(id: string): void {
  const removed = hardDeleteRow("sp_quotes", id);
  if (!removed) return;
  undoable("The quote is removed.", () =>
    insertRow("sp_quotes", removed, {
      id: removed.id,
      text: removed.text,
      author: removed.author,
    }),
  );
}
