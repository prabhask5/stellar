"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { isStandalone } from "@/lib/client/device";
import { onLook } from "@/lib/client/data/core";
import { here } from "@/lib/client/demo";
import { withLight } from "@/lib/client/light";
import { MESSAGES, say, unsay } from "@/lib/client/messages";
import { sendNow } from "@/lib/client/outbox";
import { HOME_KEY, readPref, writePref } from "@/lib/client/prefs";
import { goToLock } from "@/lib/client/session";
import { useSync } from "@/lib/client/sync-store";

/** How often a first load that failed is tried again by itself. */
const RETRY_MS = 5000;
/** A server that is started anew is back sooner than this, and nobody has to know. */
const AWAY_MS = 4000;
/** What waited is mostly sent within this. */
const SENDS_MS = 3000;
/** The page is read first; then it says how to keep the app. */
const HOME_MS = 6000;

function inSafariOnIphone(): boolean {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  return ios && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua) && !isStandalone();
}

/** Says how things are between this device and the server, whenever that changes. */
export function DataStatus() {
  const client = useQueryClient();
  const router = useRouter();
  const signal = useSync((s) => s.signal);
  const online = useSync((s) => s.online);
  const pending = useSync((s) => s.pending);
  const signedOut = useSync((s) => s.signedOut);
  const lost = useSync((s) => s.lost);

  useEffect(() => onLook(() => router.push(here("/settings#kept"))), [router]);

  // A first load that failed: there is nothing to show instead of it.
  useEffect(() => {
    const cache = client.getQueryCache();
    const check = () => {
      const before = useSync.getState().lost;
      const now = cache.getAll().some(({ state }) => {
        if (state.data !== undefined) return false;
        // Asked again, it is not back yet: nothing else is said until there is an answer.
        return state.status === "error" || (before && state.errorUpdateCount > 0);
      });
      if (now !== before) useSync.setState({ lost: now });
    };
    check();
    return cache.subscribe(check);
  }, [client]);
  useEffect(() => {
    if (!lost) return;
    withLight((light) => light.burnOut());
    const again = () =>
      void client.refetchQueries({ type: "all", predicate: (q) => q.state.data === undefined });
    const timer = setInterval(again, RETRY_MS);
    return () => clearInterval(timer);
  }, [lost, client]);

  const waited = useRef(0);
  const told = useRef<"lost" | "server" | null>(null);
  useEffect(() => {
    if (!online) waited.current = Math.max(waited.current, pending);
  }, [online, pending]);
  const away = signal && (!online || lost);
  useEffect(() => {
    if (!signal) {
      told.current = "lost";
      say(MESSAGES.lost());
      return;
    }
    if (away) {
      const timer = setTimeout(() => {
        told.current = "server";
        say(
          MESSAGES.server(() => {
            sendNow();
            return Promise.all([
              client.refetchQueries({
                type: "all",
                predicate: (q) => q.state.data === undefined,
              }),
              client.invalidateQueries(),
            ]);
          }),
        );
      }, AWAY_MS);
      return () => clearTimeout(timer);
    }
    // Back: said only to whoever was told that it was away, and when what waited is through, so that what
    // is counted has been sent.
    const back = () => {
      off();
      clearTimeout(timer);
      const { unheard, pending: still } = useSync.getState();
      if (told.current) say(MESSAGES.back(Math.max(0, waited.current - unheard - still)));
      useSync.setState({ unheard: 0 });
      told.current = null;
      waited.current = 0;
    };
    const timer = setTimeout(back, SENDS_MS);
    const off = useSync.subscribe((s) => s.pending === 0 && back());
    if (!told.current || useSync.getState().pending === 0) back();
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [signal, away, client]);

  useEffect(() => {
    if (!signedOut) return unsay("signed-out");
    say(MESSAGES.signedOut(pending, goToLock));
  }, [signedOut, pending]);

  // Once, in Safari on an iPhone.
  useEffect(() => {
    if (!inSafariOnIphone()) return;
    const timer = setTimeout(() => {
      if (readPref(HOME_KEY) === "1") return;
      writePref(HOME_KEY, "1");
      say(MESSAGES.home());
    }, HOME_MS);
    return () => clearTimeout(timer);
  }, []);

  return null;
}
