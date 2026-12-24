import { create } from "zustand";

export type RealtimeStatus = "idle" | "connecting" | "connected" | "disconnected";

export interface SyncState {
  /** Browser connectivity, corrected by real request failures. */
  online: boolean;
  /** Mutations waiting in the outbox. */
  pending: number;
  /** Offline: the rows those mutations touch ("sp_tasks:<id>"), marked in the lists. */
  waiting: ReadonlySet<string>;
  /** True while the outbox is being sent. */
  syncing: boolean;
  realtime: RealtimeStatus;
  /** Devices currently connected (Realtime presence), including this one. */
  devices: number;
  /** This device had nothing stored when the app opened. */
  fresh: boolean;
  /** The server does not answer, and there is nothing stored to show instead. */
  lost: boolean;
  /** Their ids, where a device has one. */
  here: readonly string[];
}

const NONE: ReadonlySet<string> = new Set();

export const useSync = create<SyncState>(() => ({
  // Starts as the server rendered it ("online"), so hydration matches; the outbox sets the
  // real value as soon as it starts (see startOutbox).
  online: true,
  pending: 0,
  waiting: NONE,
  syncing: false,
  realtime: "idle",
  devices: 1,
  fresh: false,
  lost: false,
  here: [],
}));

export type SyncLabel = { tone: "live" | "offline" | "busy"; text: string };

/** What the sidebar says: everything is sent, or why it is not. */
export function syncLabel(s: SyncState): SyncLabel {
  if (!s.online)
    return { tone: "offline", text: s.pending > 0 ? `Offline, ${s.pending} waiting` : "Offline" };
  if (s.lost) return { tone: "busy", text: "No answer yet" };
  if (s.realtime === "disconnected") return { tone: "busy", text: "Reconnecting" };
  return { tone: "live", text: "In sync" };
}
