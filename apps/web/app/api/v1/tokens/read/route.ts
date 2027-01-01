import { listTokens } from "@/lib/server/api-tokens";
import { proven } from "@/lib/server/auth";
import { api, json, preflight } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** `GET /tokens` for an API token, whose proof has to be in a body. */
export const POST = api(async (req) => {
  const { auth } = await proven(req);
  return json({ data: await listTokens(auth.tokenId) });
});
