"use client";

import type { Instance } from "@stellar/shared";
import { Suspense, useEffect, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/client/api";
import { useFreshSettings } from "@/lib/client/data/hooks";
import { isDemo } from "@/lib/client/demo";
import { withLight } from "@/lib/client/light";
import { isLocked, readLock, stampSeen, updateLock, writeLock } from "@/lib/client/lock";
import { preloadable } from "@/lib/client/preloadable";
import { useUi } from "@/lib/client/ui-store";

// The keypad is fetched when there is a lock, not with every page.
const { Component: Unlock, preload: preloadUnlock } = preloadable(() =>
  import("@/components/auth/unlock").then((m) => m.Unlock),
);

/**
 * With a network, the device asks whether the passcode it knows is still the one. A device that
 * was signed in before there was a lock of its own begins one here: it asks the server once.
 */
async function askPasscode(): Promise<void> {
  if (isDemo()) return;
  const { passcode_length, passcode_version, passkeys } = await api<Instance>("/api/v1/instance");
  const known = readLock();
  if (!known) {
    writeLock({
      verifier: "",
      length: passcode_length ?? 6,
      after: null,
      version: passcode_version,
      stale: true,
      fails: 0,
      until: 0,
      passkeys,
    });
    // It is on screen now: a lock that has never been seen would ask at once.
    stampSeen();
  } else if (passcode_version !== known.version)
    updateLock({
      stale: true,
      length: passcode_length ?? known.length,
      version: passcode_version,
      passkeys,
    });
  else updateLock({ passkeys });
}

/**
 * The lock: at once, or after 1 minute, 5 minutes or an hour out of sight, the app is covered by
 * the keypad until the passcode is entered. It needs no network.
 */
export function AppLock() {
  const after = useFreshSettings()?.lock_after_minutes;
  const locked = useUi((s) => s.locked);
  const setLocked = useUi((s) => s.setLocked);

  // Before the first paint of the app: whether it opens locked is this device's to know.
  useLayoutEffect(() => {
    if (isLocked()) setLocked(true);
    else {
      delete document.documentElement.dataset.locked;
      stampSeen();
    }
    const onVisible = () => {
      if (useUi.getState().locked) return;
      if (document.visibilityState === "visible" && isLocked()) return setLocked(true);
      // Seen until now, or from now on.
      stampSeen();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pagehide", onVisible);
    // An app that is ended while it is in front says nothing: what is known then is this.
    const beat = setInterval(() => {
      if (document.visibilityState === "visible" && !useUi.getState().locked) stampSeen();
    }, 15_000);
    void askPasscode().catch(() => {});
    return () => {
      clearInterval(beat);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pagehide", onVisible);
    };
  }, [setLocked]);

  // What the owner chose, on whichever device, holds here. What was kept from an earlier page may be
  // older than what this device knows, and would switch the lock off for a moment.
  useEffect(() => {
    if (after === undefined) return;
    if (after !== null) void preloadUnlock().catch(() => {});
    updateLock({ after });
  }, [after]);

  // Everything under the lock is taken out of reach: no focus, no clicks, no keys, nothing
  // read out by a screen reader. Sheets and menus opened before the lock live in portals
  // beside the app, so every other child of <body> is made inert, not just the shell.
  useLayoutEffect(() => {
    if (!locked) return;
    // Nothing of the planner is left to see either: only the sky (see `data-locked` in CSS).
    document.documentElement.dataset.locked = "";
    useUi.getState().setCommandOpen(false);
    const overlay = document.querySelector<HTMLElement>("[data-app-lock]");
    const others = [...document.body.children].filter(
      (el): el is HTMLElement =>
        el instanceof HTMLElement &&
        el !== overlay &&
        !el.inert &&
        !el.hasAttribute("data-demo-tools"),
    );
    for (const el of others) el.inert = true;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    return () => {
      delete document.documentElement.dataset.locked;
      const app = document.querySelector<HTMLElement>(".sp-app");
      withLight((light) => app && light.arrive(app, 1));
      for (const el of others) el.inert = false;
    };
  }, [locked]);

  if (!locked) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[100] overflow-y-auto overscroll-contain"
      data-testid="app-lock"
      data-app-lock=""
    >
      <Suspense fallback={null}>
        <Unlock
          onSuccess={() => {
            stampSeen();
            setLocked(false);
          }}
        />
      </Suspense>
    </div>,
    document.body,
  );
}
