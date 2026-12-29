import { api, json, preflight } from "@/lib/server/http";
import { requireConfig } from "@/lib/server/config";
import { notify } from "@/lib/server/push";
import { limit } from "@/lib/server/rate-limit";
import { authenticate } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** Sends a test notification to every subscribed device. */
export const POST = api(async (req) => {
  // Acts with the server's own credentials afterwards, so the token is checked with the auth
  // server here (a token that is merely well-formed is not enough).
  await authenticate(req, { verify: true, tokens: true });
  limit(req, "push-test", 6);
  const result = await notify({
    title: "Stellar",
    body: "Notifications are on. You'll hear from us when a phase ends.",
    tag: "test",
    url: "/focus",
  });
  return json({
    ...result,
    configured: Boolean(requireConfig().vapid || requireConfig().applePush),
  });
});
