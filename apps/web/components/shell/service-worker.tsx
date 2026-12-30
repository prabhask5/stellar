"use client";

import { useEffect } from "react";
import { ask, here } from "@/lib/client/demo";
import { MESSAGES, say } from "@/lib/client/messages";
import { useSync } from "@/lib/client/sync-store";

/** How often an app that is in front the whole time asks which build its server runs. */
const ASK_MS = 30_000;

/**
 * Registers the service worker (production builds only) and says when there is a new version. It
 * looks when the app is opened, when it comes back to the screen, and when the live updates come
 * back; and an app that stays open asks its server for the name of the build it runs. The new
 * version is loaded when the owner says "Reload", and never by itself.
 */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    /** This page asked for the new version, so it loads itself again with it. */
    let asked = false;
    /**
     * Whether this page already runs on its own worker. The demo is within the reach of the
     * app's, which has it until the demo's own arrives: that is no new version of anything.
     */
    const url = new URL(here("/sw.js"), window.location.origin).href;
    const controlled = () => navigator.serviceWorker.controller?.scriptURL === url;
    const wasControlled = controlled();
    const stops: (() => void)[] = [];
    let registration: ServiceWorkerRegistration | undefined;

    const offer = () => {
      if (!controlled()) return;
      say(
        MESSAGES.version(() => {
          asked = true;
          if (registration?.waiting) {
            registration.waiting.postMessage({ type: "SKIP_WAITING" });
            // It takes over at once. Should it not, the page is loaded all the same.
            setTimeout(() => window.location.reload(), 5000);
          }
          // Another window has let the new one in already.
          else window.location.reload();
        }),
      );
    };
    const onControllerChange = () => {
      if (asked) window.location.reload();
      // Asked for in another window: this one goes on as it is, until its owner says so too.
      else if (wasControlled) offer();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    stops.push(() =>
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange),
    );

    const look = () => void registration?.update().catch(() => undefined);
    /** The build the server ran when it was asked first. */
    let build: string | undefined;
    const askBuild = async () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      try {
        const res = await ask("/api/health", {
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });
        const now = ((await res.json()) as { build?: string }).build;
        build ??= now;
        // (Every time, until it is found: a server that has only just started may miss the first.)
        if (now !== build) look();
      } catch {
        // It is being started anew, or there is no way to it: asked again soon.
      }
    };

    const register = async () => {
      try {
        const made = await navigator.serviceWorker.register(here("/sw.js"), {
          scope: here("/"),
          updateViaCache: "none",
        });
        registration = made;
        if (made.waiting) offer();
        made.addEventListener("updatefound", () => {
          const installing = made.installing;
          // An update replaces a worker that already controls this page. That is decided
          // now, when the new worker is found: on a first install nothing controls the page
          // yet, but the worker can have taken control by the time "installed" is heard,
          // and the first visit would be told there is a new version.
          const replacing = controlled();
          installing?.addEventListener("statechange", () => {
            if (replacing && installing.state === "installed") offer();
          });
        });
        const onVisible = () => {
          if (document.visibilityState !== "visible") return;
          look();
          void askBuild();
        };
        document.addEventListener("visibilitychange", onVisible);
        const timer = setInterval(() => void askBuild(), ASK_MS);
        const offLive = useSync.subscribe((now, before) => {
          if (now.realtime === "connected" && before.realtime !== "connected") look();
        });
        stops.push(() => {
          document.removeEventListener("visibilitychange", onVisible);
          clearInterval(timer);
          offLive();
        });
        void askBuild();
        // Once active, cache every app route so each opens offline.
        const ready = await navigator.serviceWorker.ready;
        const warm = () => ready.active?.postMessage({ type: "WARM_SHELL" });
        if ("requestIdleCallback" in window) window.requestIdleCallback(warm, { timeout: 5000 });
        else setTimeout(warm, 2500);
      } catch (err) {
        console.warn("[sw] registration failed", err);
      }
    };
    if (document.readyState === "complete") void register();
    else window.addEventListener("load", () => void register(), { once: true });
    return () => {
      for (const stop of stops) stop();
    };
  }, []);
  return null;
}
