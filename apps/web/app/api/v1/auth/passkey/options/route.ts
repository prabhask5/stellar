import { api, json, preflight } from "@/lib/server/http";
import { askForOne } from "@/lib/server/passkeys";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** What the browser is asked, to sign in with a passkey of this address. */
export const POST = api(async (req) => json(await askForOne(req)));
