import { create } from "zustand";

export type RealtimeStatus = "idle" | "connecting" | "connected" | "disconnected";

export interface SyncState {
  /** Whether the server can be reached: the browser's word, corrected by what requests come to. */
  online: boolean;
  /** Whether the browser says that there is signal at all. */
  signal: boolean;
  /** The server no longer knows this device. All that is here can still be read. */
  signedOut: boolean;
  /** Mutations waiting in the outbox. */
  pending: number;
  /** Changes the server refused, and words changed on two devices: both kept (kept.ts). */
  refused: number;
  twice: number;
  /** Presses of the timer that no longer counted, since the server was last heard. */
  unheard: number;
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
  signal: true,
  signedOut: false,
  pending: 0,
  refused: 0,
  twice: 0,
  unheard: 0,
  waiting: NONE,
  syncing: false,
  realtime: "idle",
  devices: 1,
  fresh: false,
  lost: false,
  here: [],
}));

export type SyncLabel = { tone: "live" | "offline" | "busy"; text: string };

/** How it stands in a few words: the small sign on the page and the sidebar say the same. */
export const waitingWords = (s: Pick<SyncState, "pending" | "signal">): string => {
  const away = s.signal ? "No answer" : "No signal";
  return s.pending > 0 ? `${away}, ${s.pending > 99 ? "99+" : s.pending} waiting` : away;
};

/** What the sidebar says: everything is sent, or why it is not. */
export function syncLabel(s: SyncState): SyncLabel {
  if (!s.online) return { tone: "offline", text: waitingWords(s) };
  if (s.signedOut) return { tone: "offline", text: "Signed out" };
  if (s.lost) return { tone: "busy", text: "No answer yet" };
  if (s.realtime === "disconnected") return { tone: "busy", text: "Reconnecting" };
  return { tone: "live", text: "In sync" };
}
