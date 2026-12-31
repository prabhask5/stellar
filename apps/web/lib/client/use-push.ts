import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { failed, said } from "./messages";
import { disablePush, enablePush, type PushStatus, pushStatus, syncPush } from "./push";

// One status for the whole app, so the switch in Settings and the prompt on Focus can never
// disagree: both read this, and a change made through either updates both.
let shared: PushStatus | null = null;
let started = false;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

function refresh(): void {
  pushStatus()
    .catch((): PushStatus => ({ support: "unsupported", permission: "default", subscribed: false }))
    .then((next) => {
      shared = next;
      for (const fn of listeners) fn();
    });
}

function start(): void {
  if (started) return;
  started = true;
  refresh();
  // The first look can come before the service worker exists; look again once it does, and
  // make sure a device that is "on" is still registered with the server.
  if ("serviceWorker" in navigator)
    void navigator.serviceWorker.ready
      .then(() => syncPush())
      .catch(() => {})
      .then(refresh);
  // Permission can be changed in the browser's own settings while the app is in the background.
  document.addEventListener("visibilitychange", () => !document.hidden && refresh());
}

export function usePush() {
  const status = useSyncExternalStore(
    subscribe,
    () => shared,
    () => null,
  );
  const [busy, setBusy] = useState(false);
  useEffect(start, []);

  const toggle = useCallback(async (on: boolean) => {
    setBusy(true);
    try {
      if (on) {
        await enablePush();
        said("Notifications are on.");
      } else {
        await disablePush();
        said("Notifications are off.");
      }
    } catch (err) {
      failed(err instanceof Error ? err.message : "Could not change notifications.");
    }
    setBusy(false);
    refresh();
  }, []);
  return { status, busy, toggle };
}
