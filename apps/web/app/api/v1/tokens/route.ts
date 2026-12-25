import { zApiTokenCreate } from "@stellar/shared";
import { createToken, listTokens } from "@/lib/server/api-tokens";
import { logAuthEvent } from "@/lib/server/auth";
import { api, clientIp, json, preflight, readJson } from "@/lib/server/http";
import { authenticate } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** The API tokens, without the tokens themselves. */
export const GET = api(async (req) => {
  await authenticate(req, { verify: true });
  return json({ data: await listTokens() });
});

/** Makes one, and shows it this once. */
export const POST = api(async (req) => {
  await authenticate(req, { verify: true });
  const { name } = zApiTokenCreate.parse(await readJson(req));
  const made = await createToken(name);
  await logAuthEvent("token_created", null, clientIp(req));
  return json(made, { status: 201 });
});
