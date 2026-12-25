"use client";

import { useHref } from "@/lib/client/path";

/**
 * With credentials: browsers fetch a manifest without cookies, and an instance behind a
 * sign-in (Cloudflare Access, a proxy with a password) would answer with that instead.
 */
export function ManifestLink() {
  return (
    <link rel="manifest" href={useHref()("/manifest.webmanifest")} crossOrigin="use-credentials" />
  );
}
