import { isDemo } from "./demo";

/**
 * The lock of the app: what the device keeps so that it can lock and unlock by itself, and the
 * rule for when it is locked. Everything here is this device's own, and nothing waits on the
 * network. It is a screen before what the device has already, and no encryption.
 */
export interface LockState {
  /** argon2id of the passcode with a salt of this device's, encoded. Empty until it is known. */
  verifier: string;
  /** How many digits the passcode has: the last one sends it. */
  length: number;
  /** Minutes out of sight before it asks. 0: at once. Null: never. */
  after: number | null;
  /** Which passcode the verifier was made from, as the server counts them. */
  version: number;
  /** The server has a newer passcode, or this device never saw the one there is: asked there once. */
  stale: boolean;
  /** Wrong passcodes in a row on this device, and until when it takes no other. */
  fails: number;
  until: number;
  /** The passkeys of this address that open it as well (passkey.ts). */
  passkeys: string[];
}

export const LOCK_KEY = "sp-lock";
/** When the app was last on screen, in epoch milliseconds. Its own key: it is written often. */
export const SEEN_KEY = "sp-lock-seen";

/** This device has signed out, and the server does not know it yet (sign-out.ts). */
export const LEFT_KEY = "sp-left";

/** The demo keeps its own in the tab's memory, and never looks at the owner's. */
const demoKeeps = new Map<string, string>();
const read = (key: string): string | null => {
  if (isDemo()) return demoKeeps.get(key) ?? null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string): void => {
  if (isDemo()) return void demoKeeps.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage is not to be had: the device can't lock, and nothing else is lost.
  }
};

/** Whether the app is locked now, given what the device keeps and when it was last on screen. */
export function shouldLock(
  state: Pick<LockState, "after"> | null,
  seen: number | null,
  now: number,
): boolean {
  // Nobody has signed in on this device, or its owner wants no lock.
  if (!state || state.after === null) return false;
  return seen === null || now - seen >= state.after * 60_000;
}

/**
 * The same rule as a script that runs before the page is painted, so that a locked app never
 * shows what is behind the lock, not even for a frame. A unit test holds the two together.
 */
export const LOCK_SCRIPT = `(function(){try{var p=location.pathname;if(p==="/demo"||/^\\/(demo\\/|lock|setup)/.test(p))return;if(localStorage.getItem("${LEFT_KEY}"))return location.replace("/lock?left");var s=JSON.parse(localStorage.getItem("${LOCK_KEY}")||"null");if(!s||s.after===null)return;var t=Number(localStorage.getItem("${SEEN_KEY}"));if(!t||Date.now()-t>=s.after*60000)document.documentElement.dataset.locked=""}catch(e){}})()`;

export function readLock(): LockState | null {
  try {
    const state = JSON.parse(read(LOCK_KEY) ?? "null") as LockState | null;
    return state && typeof state.verifier === "string" ? state : null;
  } catch {
    return null;
  }
}

export const writeLock = (state: LockState): void => write(LOCK_KEY, JSON.stringify(state));

export function updateLock(patch: Partial<LockState>): LockState | null {
  const now = readLock();
  if (!now) return null;
  const next = { ...now, ...patch };
  writeLock(next);
  return next;
}

export function stampSeen(now = Date.now()): void {
  // (A device that has just signed out keeps nothing, and its last page says goodbye after that.)
  if (readLock()) write(SEEN_KEY, String(now));
}

export function isLocked(now = Date.now()): boolean {
  const seen = Number(read(SEEN_KEY));
  return shouldLock(readLock(), seen > 0 ? seen : null, now);
}

/** Leaves nothing of the lock behind, when the device is signed out. */
export function forgetLock(): void {
  if (isDemo()) return demoKeeps.clear();
  try {
    for (const key of [LOCK_KEY, SEEN_KEY]) localStorage.removeItem(key);
  } catch {
    // There was nothing.
  }
}

// Wrong passcodes on the device: four are free, the fifth costs 30 seconds, and every one after
// that twice as long, up to an hour. The server's rule (lib/server/lockout.ts), kept by the device.
const FREE = 5;

export const waitAfter = (fails: number): number =>
  fails < FREE ? 0 : Math.min(30_000 * 2 ** Math.min(fails - FREE, 20), 3_600_000);

/** Counts a wrong passcode. Gives how long the device now waits, in milliseconds. */
export function countFailure(now = Date.now()): number {
  const state = readLock();
  if (!state) return 0;
  const fails = state.fails + 1;
  const wait = waitAfter(fails);
  writeLock({ ...state, fails, until: wait ? now + wait : 0 });
  return wait;
}

/** How long the device still waits before it takes a passcode, in milliseconds. */
export const waiting = (now = Date.now()): number => Math.max(0, (readLock()?.until ?? 0) - now);
