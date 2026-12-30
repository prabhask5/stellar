import { DEMO, demoPath, isDemoPath } from "@/lib/paths";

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
 * The demo is every page under `/demo` (lib/paths.ts), open to anybody. It lasts until its tab is
 * closed or left: in that tab every other address of the app leads into it too (`DEMO_SCRIPT`).
 */
export const isDemo = (): boolean =>
  typeof window !== "undefined" && isDemoPath(window.location.pathname);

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

/** Everything the demo keeps in its tab begins with this. */
const KEPT = "sp-demo";

/**
 * Runs before anything else of a page (app/layout.tsx). A tab in which the demo is on never shows
 * the owner's planner by mistake, whatever address is typed into it.
 */
export const DEMO_SCRIPT = `(function(){try{var l=location,p=l.pathname,s=sessionStorage;if(p==="/demo"||p.slice(0,6)==="/demo/")return s.setItem("${KEPT}","1");if(!s.getItem("${KEPT}"))return;if(p==="/lock"){var n=new URLSearchParams(l.search).get("next")||"/";l.replace("/demo"+(n==="/"?"":n))}else l.replace("/demo"+(p==="/"?"":p)+l.search)}catch(e){}})()`;

/** Forgets that the demo was on, and where in it one was. */
function forget(): void {
  for (const key of Object.keys(sessionStorage))
    if (key.startsWith(KEPT)) sessionStorage.removeItem(key);
}

/** Asked for in the demo itself: its sign opens (components/demo/sign.tsx). */
export const DEMO_ASKED = "sp-demo-asked";

/** A page of its own on purpose: nothing of the planner is in it. Answers whether one comes. */
export function enterDemo(): boolean {
  if (isDemo()) {
    window.dispatchEvent(new Event(DEMO_ASKED));
    return false;
  }
  forget();
  window.location.assign(DEMO);
  return true;
}

/** Out of it: to the planner of whoever is signed in here, and to its passcode for anybody else. */
export function exitDemo(): void {
  forget();
  try {
    // Whoever it was shown to has the device in their hand: a lock that is on asks at once.
    const lock = JSON.parse(localStorage.getItem("sp-lock") ?? "null") as {
      after?: unknown;
    } | null;
    if (lock && lock.after !== null) localStorage.removeItem("sp-lock-seen");
  } catch {
    // Nothing is kept here, so there is no lock.
  }
  window.location.assign(new URL("/", window.location.origin));
}
