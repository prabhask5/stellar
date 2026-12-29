import { zPasskeyCreate } from "@stellar/shared";
import { logAuthEvent } from "@/lib/server/auth";
import { api, clientIp, json, preflight, readJson } from "@/lib/server/http";
import { addPasskey, listPasskeys } from "@/lib/server/passkeys";
import { authenticate } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** The owner's passkeys, of every address. */
export const GET = api(async (req) => {
  await authenticate(req, { verify: true });
  return json({ data: listPasskeys() });
});

/** Keeps the passkey a browser has made. */
export const POST = api(async (req) => {
  await authenticate(req, { verify: true });
  const { response, name } = zPasskeyCreate.parse(await readJson(req));
  const made = await addPasskey(req, response, name);
  await logAuthEvent("passkey_added", null, clientIp(req));
  return json(made, { status: 201 });
});
