import { create } from "zustand";

/**
 * What the app says by itself: one box at the foot of the page, one at a time. The words are the
 * same in all of the owner's apps. `components/shell/messages.tsx` draws it.
 */
export interface Message {
  /** What it is about: a newer one about the same thing takes its place without a word. */
  about: string;
  text: string;
  /** What follows from it, in a line under it. */
  more?: string;
  /** The dot before it: something is away, is well again, or went wrong. */
  dot?: "lost" | "good" | "bad";
  /** What it leads to. While that is under way its button shows it; `goes` means until the page is another. */
  action?: { name: string; run: () => unknown; goes?: true };
  /** How long it stays, in milliseconds. Left out: until it is answered or put away. */
  stays?: number;
  /** It says how things are, and not what has happened: it gives way to whatever else there is to say. */
  state?: true;
}

const STAYS_MS = 4000;
export const UNDO_MS = 6000;

const things = (many: number): string => `${many} ${many === 1 ? "thing" : "things"}`;

export const MESSAGES = {
  lost: (): Message => ({
    about: "signal",
    text: "No signal.",
    more: "Keep going. It is sent later.",
    dot: "lost",
    stays: STAYS_MS,
  }),
  server: (again: () => unknown): Message => ({
    about: "signal",
    text: "Your server isn’t answering.",
    more: "Nothing is lost. It keeps trying.",
    dot: "lost",
    state: true,
    action: { name: "Try now", run: again },
  }),
  /** Of what was pressed with no signal nothing is left to be seen. */
  timerElsewhere: (): Message => ({
    about: "timer",
    text: "Your timer was used elsewhere meanwhile.",
    more: "That one counts.",
    stays: STAYS_MS,
  }),
  back: (sent: number): Message => ({
    about: "signal",
    text: "Back online.",
    more: sent > 0 ? `${sent} sent.` : undefined,
    dot: "good",
    stays: STAYS_MS,
  }),
  signedOut: (waiting: number, signIn: () => void): Message => ({
    about: "signed-out",
    text: "You are signed out.",
    more: waiting > 0 ? `Sign in to send ${things(waiting)}.` : "Sign in to go on.",
    state: true,
    action: { name: "Sign in", run: signIn, goes: true },
  }),
  /** `what` is what it was: "A task", "A goal". */
  refused: (what: string, look: () => void): Message => ({
    about: "refused",
    text: `${what} was not taken.`,
    more: "It is kept here.",
    dot: "bad",
    action: { name: "Look", run: look },
  }),
  more: (show: () => void): Message => ({
    about: "more",
    text: "Changed on another device.",
    stays: UNDO_MS,
    action: { name: "Show", run: show },
  }),
  both: (look: () => void): Message => ({
    about: "both",
    text: "Changed on two devices.",
    more: "Both are kept.",
    action: { name: "Look", run: look },
  }),
  stays: (name: string): Message => ({
    about: "stays",
    text: `“${name}” stays.`,
    more: "It was changed on another device after you deleted it here.",
    stays: UNDO_MS,
  }),
  version: (reload: () => void): Message => ({
    about: "version",
    text: "A new version is ready.",
    action: { name: "Reload", run: reload, goes: true },
  }),
  home: (): Message => ({
    about: "home-screen",
    text: "Keep Stellar as an app.",
    more: "Share, then Add to Home Screen.",
  }),
};

/**
 * What can be undone comes first, then what there is to answer, then how things are; and how to keep
 * the app is for when there is nothing else to say.
 */
const rank = (message: Message): number =>
  message.about === "home-screen"
    ? 3
    : message.state
      ? 2
      : message.stays === undefined || message.about === "more"
        ? 1
        : 0;

/** Puts one among those that wait. One that can be undone is said at once, over whatever was. */
export function queued(waiting: readonly Message[], next: Message): Message[] {
  const others = waiting.filter((each) => each.about !== next.about);
  const wasShown = waiting[0]?.about === next.about;
  const at = others.findIndex((each) =>
    wasShown || rank(next) === 0 ? rank(each) >= rank(next) : rank(each) > rank(next),
  );
  return at < 0 ? [...others, next] : others.toSpliced(at, 0, next);
}

export const useMessages = create<{ waiting: readonly Message[] }>(() => ({ waiting: [] }));

/** So many that can be undone wait for their turn; an older one has had its time. */
const UNDO_MOST = 3;
export const say = (message: Message): void =>
  useMessages.setState(({ waiting }) => {
    let undos = 0;
    return {
      waiting: queued(waiting, message).filter(
        (each) => !each.about.startsWith("undo") || ++undos <= UNDO_MOST,
      ),
    };
  });

/** Nothing more is said about it. */
export const unsay = (about: string): void =>
  useMessages.setState(({ waiting }) =>
    waiting.some((each) => each.about === about)
      ? { waiting: waiting.filter((each) => each.about !== about) }
      : {},
  );

/** Something was done. */
export const said = (text: string): void => say({ about: "said", text, stays: STAYS_MS });
let undos = 0;
/**
 * Something was done that can be undone. Each is offered in its turn; with a `name`, a newer one
 * of that name takes the place of the older.
 */
export const undoable = (text: string, undo: () => void, name = String(++undos)): void =>
  say({ about: `undo:${name}`, text, stays: UNDO_MS, action: { name: "Undo", run: undo } });
/** Something could not be done, and why. (The next thing that is said takes its place, and it does not come back.) */
export const failed = (text: string): void =>
  say({ about: "said", text, dot: "bad", stays: UNDO_MS });
