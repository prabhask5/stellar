import { revokeToken } from "@/lib/server/api-tokens";
import { clearSessionCookies, logAuthEvent, proven, signOut } from "@/lib/server/auth";
import { NotConfiguredError } from "@/lib/server/config";
import { ApiError, api, clientIp, json, preflight } from "@/lib/server/http";
import { authenticate, sentToken } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/**
 * Ends the caller's session and clears the web cookies. Safe to call when already signed out. An app is
 * signed in by its API token, so for one with the passcode beside it that token is stopped.
 */
export const POST = api(async (req) => {
  if (sentToken(req)) {
    const { auth } = await proven(req);
    await revokeToken(auth.tokenId!);
    await logAuthEvent("token_revoked", null, clientIp(req));
    return json({ ok: true });
  }
  const auth = await authenticate(req).catch((error: unknown) => {
    // Nobody is signed in with what was sent: only the cookies are left to clear. Any other reason is
    // one to ask again, and the cookies are what it is asked with.
    if (error instanceof NotConfiguredError) return null;
    if (error instanceof ApiError && error.code === "unauthorized") return null;
    throw error;
  });
  if (auth) {
    await signOut(auth);
    await logAuthEvent("signed_out", null, clientIp(req));
  }
  await clearSessionCookies();
  return json({ ok: true });
});
