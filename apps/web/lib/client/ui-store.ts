import { create } from "zustand";

interface UiState {
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  /** Bumped to ask the Tasks page to focus its quick-add input. */
  quickAddNonce: number;
  focusQuickAdd: () => void;
  /** Ids of tasks that were just completed and should linger briefly before leaving the list. */
  lingering: ReadonlySet<string>;
  linger: (id: string) => void;
  unlinger: (id: string) => void;
  /** The task row whose swipe actions are showing; only one is open at a time. */
  openRow: string | null;
  setOpenRow: (id: string | null) => void;
  /** Which take of the page this is: the demo's scenes make the page anew for each of theirs. */
  take: number;
  /** How many sheets are open: messages wait until there is none. */
  sheets: number;
  /** Inactivity lock overlay. */
  locked: boolean;
  setLocked: (locked: boolean) => void;
}

/**
 * How long a completed task stays where it was, struck through, before it leaves. Counted
 * from the last one completed, so several done in a row leave together and nothing slides
 * under the next tap.
 */
export const LINGER_MS = 1750;

let lingerTimer: ReturnType<typeof setTimeout> | null = null;

export const useUi = create<UiState>((set, get) => ({
  commandOpen: false,
  setCommandOpen: (commandOpen) => set({ commandOpen }),
  quickAddNonce: 0,
  focusQuickAdd: () => set((s) => ({ quickAddNonce: s.quickAddNonce + 1 })),
  lingering: new Set<string>(),
  // Ticking off several in a row, nothing leaves until a moment after the last one: a list that
  // closes up under the finger puts another task where the next tap lands.
  linger: (id) => {
    set((s) => ({ lingering: new Set(s.lingering).add(id) }));
    if (lingerTimer) clearTimeout(lingerTimer);
    lingerTimer = setTimeout(() => {
      lingerTimer = null;
      set({ lingering: new Set() });
    }, LINGER_MS);
  },
  unlinger: (id) => {
    if (!get().lingering.has(id)) return;
    const next = new Set(get().lingering);
    next.delete(id);
    set({ lingering: next });
  },
  openRow: null,
  setOpenRow: (openRow) => set({ openRow }),
  take: 0,
  sheets: 0,
  locked: false,
  setLocked: (locked) => set({ locked }),
}));
