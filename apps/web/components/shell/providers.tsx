"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { type ReactNode, useEffect, useMemo } from "react";
import { useKeyboardInset } from "@/components/ui/use-media";
import { ApiRequestError } from "@/lib/client/api";
import { queryClient } from "@/lib/client/cache";
import { fetchTable, TABLES } from "@/lib/client/data/core";
import { focusStats } from "@/lib/client/data/focus-stats";
import { useReady } from "@/lib/client/data/hooks";
import { whenIdle } from "@/lib/client/idle";
import { deviceKind } from "@/lib/client/device";
import { loadOutbox, replayWaiting, startOutbox } from "@/lib/client/outbox";
import { createIdbPersister } from "@/lib/client/persist";
import { useDemo } from "@/lib/client/path";
import { startNet } from "@/lib/client/net";
import { startRealtime } from "@/lib/client/realtime";
import { getSession, readMeta } from "@/lib/client/session";
import { useSync } from "@/lib/client/sync-store";

const DAY = 86_400_000;
/** Bump when the cached shapes change in an incompatible way. */
const CACHE_VERSION = "1";
/** Away for longer than this, the app refreshes its data when it comes back. */
const RESUME_REFRESH_MS = 20_000;
/** Out of sight for longer than this, the live updates are let go: a phone ends them anyway. */
const LET_GO_MS = 30_000;

/**
 * Data plumbing for the signed-in app: persisted query cache, session
 * bootstrap, the outbox and Realtime. Nothing here blocks rendering; with a
 * warm cache the screen is populated before the network answers.
 */
export function Providers({ children }: { children: ReactNode }) {
  const demo = useDemo();
  return demo ? (
    <DemoProviders>{children}</DemoProviders>
  ) : (
    <LiveProviders>{children}</LiveProviders>
  );
}

/**
 * Demo mode: sample data in memory, from a stand-in for the server that lives in this tab,
 * and none of the machinery that talks to the real one or to this browser's stored copy of the owner's data (no persisted cache, no session, no
 * sync queue, no Realtime).
 */
function DemoProviders({ children }: { children: ReactNode }) {
  useKeyboardInset();
  useEffect(() => {
    let cancelled = false;
    // What is in memory is the data; nothing about it gets old.
    queryClient.setDefaultOptions({
      queries: {
        staleTime: Infinity,
        gcTime: Infinity,
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
    });
    void import("@/lib/client/demo-server").then((m) => {
      if (cancelled) return;
      m.begin();
      useReady.setState({ ready: true });
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

function LiveProviders({ children }: { children: ReactNode }) {
  const persister = useMemo(() => {
    const stored = createIdbPersister();
    return {
      ...stored,
      restoreClient: async () => {
        const client = await stored.restoreClient();
        if (!client) useSync.setState({ fresh: true });
        return client;
      },
    };
  }, []);
  useKeyboardInset();

  useEffect(() => {
    let stopRealtime: (() => void) | null = null;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let delay = 1000;
    let cancelRest = () => {};
    let net: ReturnType<typeof startNet> | null = null;
    let letGo: ReturnType<typeof setTimeout> | null = null;
    // Known connection details (from a previous launch) let cached data and queued changes work at once.
    if (readMeta()) useReady.setState({ ready: true });
    const stopOutbox = startOutbox();
    // The first attempt can fail while the browser still says "online" (waking from sleep,
    // a server restart). Keep trying, or Realtime would never start for this launch.
    const connect = () => {
      if (cancelled || stopRealtime) return;
      if (retry) clearTimeout(retry);
      retry = null;
      getSession()
        .then(() => {
          if (cancelled || stopRealtime) return;
          delay = 1000;
          useReady.setState({ ready: true });
          stopRealtime = startRealtime(deviceKind());
          net ??= startNet();
          // The pages not opened yet: whole when they are, and there when offline.
          cancelRest = whenIdle(() => {
            for (const table of TABLES) void fetchTable(table).catch(() => {});
            void queryClient.prefetchQuery(focusStats);
          });
        })
        .catch((err: unknown) => {
          // Signed out: the app says so (session.ts), and signing in is a new start.
          if (cancelled || (err instanceof ApiRequestError && err.code === "unauthorized")) return;
          useSync.setState({
            realtime: "disconnected",
            ...(err instanceof ApiRequestError && err.code === "network" ? { online: false } : {}),
          });
          retry = setTimeout(connect, delay);
          delay = Math.min(delay * 2, 30_000);
        });
    };
    connect();
    // A device with notifications on makes sure the server still has a working
    // registration for it (see syncPush), whichever screen the app opens on.
    const cancelSync = whenIdle(() => {
      void import("@/lib/client/push").then((m) => m.syncPush()).catch(() => {});
    }, 6000);
    const onOnline = () => {
      delay = 1000;
      connect();
      net?.now();
    };
    // Coming back to the app: whatever is on screen may be minutes or days old.
    let hiddenAt = 0;
    const refresh = () => {
      if (!useReady.getState().ready) return;
      void queryClient.invalidateQueries();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        letGo = setTimeout(() => {
          stopRealtime?.();
          stopRealtime = null;
        }, LET_GO_MS);
        return;
      }
      if (letGo) clearTimeout(letGo);
      delay = 1000;
      connect();
      net?.now();
      if (hiddenAt && Date.now() - hiddenAt > RESUME_REFRESH_MS) refresh();
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) refresh();
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      cancelled = true;
      if (retry) clearTimeout(retry);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onPageShow);
      cancelSync();
      cancelRest();
      if (letGo) clearTimeout(letGo);
      net?.stop();
      stopOutbox();
      stopRealtime?.();
    };
  }, []);

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        maxAge: 14 * DAY,
        buster: CACHE_VERSION,
        dehydrateOptions: {
          // By its data, not by how its last refresh went: a server that stays away takes
          // nothing from the device (see `known` in persist.ts).
          shouldDehydrateQuery: (q) => q.state.data !== undefined && q.queryKey[0] !== "devices",
        },
      }}
      // The restored cache paints the first frame; it is then checked against the server
      // straight away rather than trusted for as long as it would be within one session.
      // What still waits to be sent may be newer than that copy.
      onSuccess={() =>
        void loadOutbox().then(() => {
          replayWaiting();
          void queryClient.invalidateQueries();
        })
      }
    >
      {children}
    </PersistQueryClientProvider>
  );
}
