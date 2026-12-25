"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect } from "react";
import { LockScreen } from "@/components/auth/lock-screen";
import { here } from "@/lib/client/demo";

/** Where to go after signing in: only same-origin paths are honoured. */
function nextPath(): string {
  const next = new URLSearchParams(window.location.search).get("next");
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export function LockRoute() {
  const router = useRouter();
  // The app is fetched while the PIN is typed, so it is there when the card has flown past.
  useEffect(() => void import("@/components/shell/app-shell").catch(() => {}), []);
  const onSuccess = useCallback(() => {
    // Without leaving the document, so the galaxy on screen is the one you fly into. The
    // session cookie is set by now, and the page gate reads it on this very request.
    router.replace(here(nextPath()));
    // The service worker asked for the pages when there was no session to get them with.
    void navigator.serviceWorker?.ready
      .then((r) => r.active?.postMessage({ type: "WARM_SHELL" }))
      .catch(() => {});
  }, [router]);
  return <LockScreen mode="login" onSuccess={onSuccess} />;
}
