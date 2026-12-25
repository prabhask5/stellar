"use client";

import { useEffect } from "react";
import { here } from "@/lib/client/demo";
import { toast } from "@/lib/client/toast";

/**
 * Registers the service worker (production builds only) and runs the update
 * flow: when a new version has installed in the background, a toast offers
 * "Reload"; choosing it activates the new worker and reloads once.
 */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    let reloading = false;
    /**
     * Whether this page already runs on its own worker. The demo is within the reach of the
     * app's, which has it until the demo's own arrives: that is no new version of anything.
     */
    const url = new URL(here("/sw.js"), window.location.origin).href;
    const controlled = () => navigator.serviceWorker.controller?.scriptURL === url;

    const offerUpdate = (registration: ServiceWorkerRegistration) => {
      if (!registration.waiting || !controlled()) return;
      toast("New version available", {
        id: "sw-update",
        duration: 60 * 60 * 1000,
        action: {
          label: "Reload",
          run: () => registration.waiting?.postMessage({ type: "SKIP_WAITING" }),
        },
      });
    };

    const onControllerChange = () => {
      // Fires when the new worker takes over after "Reload". Guard against a reload loop.
      if (reloading) return;
      reloading = true;
      window.location.reload();
    };
    if (controlled())
      navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    let interval: ReturnType<typeof setInterval> | null = null;
    const register = async () => {
      try {
        const registration = await navigator.serviceWorker.register(here("/sw.js"), {
          scope: here("/"),
          updateViaCache: "none",
        });
        offerUpdate(registration);
        registration.addEventListener("updatefound", () => {
          const installing = registration.installing;
          // An update replaces a worker that already controls this page. That is decided
          // now, when the new worker is found: on a first install nothing controls the page
          // yet, but the worker can have taken control by the time "installed" is heard,
          // and the first visit would be told there is a new version.
          const replacing = controlled();
          installing?.addEventListener("statechange", () => {
            if (replacing && installing.state === "installed") offerUpdate(registration);
          });
        });
        // Look for a new version when the app comes back to the foreground, and hourly.
        const check = () =>
          document.visibilityState === "visible" &&
          void registration.update().catch(() => undefined);
        document.addEventListener("visibilitychange", check);
        interval = setInterval(check, 60 * 60 * 1000);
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
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      if (interval) clearInterval(interval);
    };
  }, []);
  return null;
}
