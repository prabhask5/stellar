"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Key } from "@/components/ui/key";
import { Switch } from "@/components/ui/switch";
import { failed, said } from "@/lib/client/messages";
import {
  describeTest,
  disablePush,
  enablePush,
  type PushStatus,
  pushStatus,
  sendTestPush,
  syncPush,
} from "@/lib/client/push";

import { ApplePushRow } from "./apple-push";
import { Note, Row, Rows, Say } from "./parts";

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

const IOS_HINT =
  "On iPhone and iPad, first add Stellar to your Home Screen (Share, then Add to Home Screen). Notifications work from the installed app.";

/** Subscribe / unsubscribe for web push. Permission is only requested from this switch, never on load. */
export function Notifications() {
  const { status, busy, toggle } = usePush();
  const [testing, setTesting] = useState(false);

  const test = async () => {
    setTesting(true);
    try {
      const { ok, message } = describeTest(await sendTestPush());
      (ok ? said : failed)(message);
    } catch {
      failed("A test could not be sent.");
    }
    setTesting(false);
  };

  return (
    <>
      <Say>
        A short notification when a focus phase or a break ends. Nothing else is ever sent, and the
        app itself makes no sound.
      </Say>
      <Rows>
        {status?.support === "supported" || status === null ? (
          <Row
            htmlFor="set-push"
            name="When a phase ends"
            about={
              status?.permission === "denied"
                ? "Your browser has it blocked for this address."
                : status?.subscribed
                  ? "On, for this device."
                  : "Off, for this device."
            }
            end={
              <Switch
                id="set-push"
                label="When a phase ends"
                checked={Boolean(status?.subscribed)}
                waits={busy}
                disabled={status === null}
                onChange={(on) => void toggle(on)}
              />
            }
          />
        ) : (
          <p className="py-4 text-[15px] leading-[21px] text-fg-2" data-testid="push-unavailable">
            {status.support === "needs-install"
              ? IOS_HINT
              : "This browser has no notifications for web apps."}
          </p>
        )}
        {status?.subscribed && (
          <Row
            name="Send a test"
            about="It comes to every device that has them on."
            end={
              <Key small waits={testing} onClick={() => void test()}>
                Send
              </Key>
            }
          />
        )}
        <ApplePushRow />
      </Rows>
      {(status === null || status.support === "supported") && (
        // In the app from the Home Screen that is done.
        <div className="[@media(display-mode:standalone)]:hidden">
          <Note>{IOS_HINT}</Note>
        </div>
      )}
    </>
  );
}
