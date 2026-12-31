import { proven } from "@/lib/server/auth";
import { api, json, preflight } from "@/lib/server/http";
import { listPasskeys } from "@/lib/server/passkeys";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** `GET /auth/passkeys` for an API token, whose proof has to be in a body. */
export const POST = api(async (req) => {
  await proven(req);
  return json({ data: listPasskeys() });
});
