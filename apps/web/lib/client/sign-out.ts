import { beginAnew } from "./anew";
import { queryClient } from "./cache";
import { api, ApiRequestError } from "./api";
import { here, isDemo } from "./demo";
import { forgetLock, LEFT_KEY } from "./lock";
import { clearLocalData } from "./persist";
import { clearSessionState } from "./session";

/**
 * Tells the server that this device has signed out, if it has not been told yet. Until it has, the
 * device keeps itself out by its own word (`LEFT_KEY`), whatever its cookie would open.
 */
export async function tellLeft(): Promise<boolean> {
  if (isDemo()) return true;
  try {
    if (!localStorage.getItem(LEFT_KEY)) return true;
    await api("/api/v1/auth/logout", { method: "POST", signal: AbortSignal.timeout(5000) });
  } catch (error) {
    // Only the server's own answer counts. With a session that is over already, it has one.
    if (!(error instanceof ApiRequestError) || error.code !== "unauthorized") return false;
  }
  localStorage.removeItem(LEFT_KEY);
  // A page opened since then was still let in, and is kept.
  clearPages();
  return true;
}

/** The cached page shells go. The keypad stays, so that it opens with no signal. */
const clearPages = () => navigator.serviceWorker?.controller?.postMessage({ type: "CLEAR_PAGES" });

/** Leaves this device: everything of the planner that is kept here goes, then the keypad shows. */
export async function leaveDevice(told: boolean): Promise<void> {
  // What is stored here is the owner's, and stays.
  if (isDemo()) return beginAnew(here("/lock"));
  clearSessionState();
  forgetLock();
  document.cookie = "sp-here=; path=/; max-age=0; samesite=lax";
  queryClient.clear();
  await clearLocalData();
  clearPages();
  window.location.replace(told ? "/lock" : "/lock?left");
}

/**
 * Signs this device out, at once, with a signal or without: the server is told when it can be. The
 * caller has already asked about what was not sent.
 */
export async function signOutHere(): Promise<void> {
  if (!isDemo()) localStorage.setItem(LEFT_KEY, "1");
  await leaveDevice(await tellLeft());
}
