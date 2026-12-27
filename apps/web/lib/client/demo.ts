import { DEMO, DEMO_START, demoPath, isDemoPath } from "@/lib/paths";

/**
 * Demo mode: the real interface running on made-up data that lives only in this tab.
 *
 * It exists so a visitor can try the app on the owner's instance, and so that every screen
 * and moment of it can be looked at (see `components/demo`). The rule is absolute: in demo
 * mode the browser never asks the server or the database for anything. That is enforced at
 * the three places every request passes through: `ask()` is answered in this tab by a
 * stand-in for the server (demo-server.ts), `getSession()` and `getSupabase()` refuse before
 * touching the network, and the sync queue neither stores nor sends. A visitor has no session
 * to begin with, so even a bug here could only produce "not signed in"; it also keeps the
 * owner's own data out of the demo when the owner turns it on in a signed-in browser.
 *
 * The demo is every page under `/demo` (lib/paths.ts). It is turned on and off with one
 * cookie: while it is on, the page gate leads the app's own pages into the demo too.
 */
export const DEMO_COOKIE = "sp-demo";
const FROM = "sp-demo-from";
/** What a signed-in planner leaves on its device (session.ts, lock-screen.tsx). The demo writes neither. */
const OWNER_KEYS = ["sp-session-meta", "sp-pin-length"];

export const isDemo = (): boolean =>
  typeof window !== "undefined" && isDemoPath(window.location.pathname);

/** Whether the demo is turned on. */
export const demoOn = (): boolean => /(?:^|;\s*)sp-demo=1(?:;|$)/.test(document.cookie);

export class DemoError extends Error {
  constructor() {
    super("Not available in the demo.");
    this.name = "DemoError";
  }
}

/** Throws in demo mode. Called first thing by everything that would reach the database. */
export function refuseInDemo(): void {
  if (isDemo()) throw new DemoError();
}

/** Every request to our own server. In demo mode the stand-in answers it, and nothing is sent. */
export async function ask(path: string, init?: RequestInit): Promise<Response> {
  return isDemo() ? (await import("./demo-server")).answer(path, init) : fetch(path, init);
}

/** A path of the app, or one of its files, from here: in the demo it is the demo's. */
export const here = (path: string): string => (isDemo() ? demoPath(path) : path);

const go = (path: string) => window.location.assign(path);

/** `owner`: from a signed-in planner, which is where leaving the demo leads back to. */
export function enterDemo(owner = false): void {
  document.cookie = `${DEMO_COOKIE}=1; path=/; max-age=${30 * 86_400}; samesite=lax`;
  if (owner) sessionStorage.setItem(FROM, "1");
  // A full load on purpose: the app must start clean.
  go(DEMO);
}

/**
 * Whether the owner has been signed in on this device. An app on the Home Screen is closed and
 * opened again with the demo still on, and by then the tab has forgotten where it came from.
 */
function ownersDevice(): boolean {
  try {
    return (
      sessionStorage.getItem(FROM) !== null ||
      OWNER_KEYS.some((key) => localStorage.getItem(key) !== null)
    );
  } catch {
    return false;
  }
}

/** Turns the demo off. A full load: every sample row held in memory goes with the page. */
function leave(path: string): void {
  document.cookie = `${DEMO_COOKIE}=; path=/; max-age=0; samesite=lax`;
  go(path);
}

/** A visitor stays where the public may be; the owner goes home. */
export function exitDemo(): void {
  const home = ownersDevice();
  sessionStorage.removeItem(FROM);
  leave(home ? "/" : DEMO_START);
}

/** Out of the demo and into the planner, which asks for the PIN if it has to. */
export const leaveForPlanner = (): void => leave("/");
