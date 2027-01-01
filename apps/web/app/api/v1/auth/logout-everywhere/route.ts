import { clearSessionCookies, logAuthEvent, proven, signOutEverywhere } from "@/lib/server/auth";
import { api, clientIp, json, preflight } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** Rotates the hidden owner password and ends every session on every device. */
export const POST = api(async (req) => {
  const { auth } = await proven(req);
  await signOutEverywhere(auth.token);
  await logAuthEvent("signed_out_everywhere", null, clientIp(req));
  if (auth.via !== "token") await clearSessionCookies();
  return json({ ok: true });
});
