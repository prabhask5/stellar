import { useSyncExternalStore } from "react";
import { goBack } from "@/lib/client/back";
import { SETTINGS_PAGE } from "@/lib/client/settings-list";
import { isPage, type SettingsPage } from "./pages";

/**
 * Which page of Settings is open. It is in the address after the `#`, so the browser's own way
 * back works, a page can be linked to, and all of Settings is one page for the service worker.
 */

const read = (): SettingsPage | null => {
  const id = window.location.hash.slice(1);
  return isPage(id) ? id : null;
};
const subscribe = (tell: () => void) => {
  const events = ["popstate", "hashchange", SETTINGS_PAGE];
  for (const e of events) window.addEventListener(e, tell);
  return () => {
    for (const e of events) window.removeEventListener(e, tell);
  };
};

export const useSettingsPage = (): SettingsPage | null =>
  useSyncExternalStore(subscribe, read, () => null);

/** Where the list stood when a page was opened from it. */
let listAt = 0;

export function openPage(page: SettingsPage | null): void {
  if (read() === page) return;
  if (read() === null) listAt = window.scrollY;
  const { pathname, search } = window.location;
  window.history.pushState(
    { ...window.history.state, inSettings: true },
    "",
    `${pathname}${search}${page ? `#${page}` : ""}`,
  );
  window.dispatchEvent(new Event(SETTINGS_PAGE));
}

/** Back to where one came from: with the browser's own step when the page was opened from there. */
export function leavePage(up: SettingsPage | null): void {
  if ((window.history.state as { inSettings?: boolean } | null)?.inSettings) return goBack();
  const { pathname, search } = window.location;
  window.history.replaceState(
    window.history.state,
    "",
    `${pathname}${search}${up ? `#${up}` : ""}`,
  );
  window.dispatchEvent(new Event(SETTINGS_PAGE));
}

export const listWasAt = (): number => listAt;
