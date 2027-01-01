import type { Instance } from "@stellar/shared";
import { getConfig } from "@/lib/server/config";
import { api, json, preflight } from "@/lib/server/http";
import { passkeyIds } from "@/lib/server/passkeys";
import { API_VERSION, APP_VERSION } from "@/lib/version";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/**
 * Stellar Focus up to 1.1 connects only to what is called by the planner's old name. A browser says
 * of a request that it comes from no page at all, which is so for an extension's alone.
 */
const isExtension = ({ headers }: Request) =>
  /^(chrome|moz)-extension:/.test(headers.get("origin") ?? "") ||
  (headers.get("sec-fetch-site") === "none" && headers.get("sec-fetch-mode") === "cors");

/** Public. Says what is here to whoever has only the address, and nothing of the owner's. */
export const GET = api(async (req) => {
  const c = getConfig();
  const body: Instance = {
    name: (isExtension(req) ? "Stellar Planner" : "Stellar") as "Stellar",
    version: APP_VERSION,
    api_version: API_VERSION,
    configured: c.configured,
    passcode_length: c.configured ? c.passcodeLength : null,
    passcode_version: c.passcodeVersion,
    passkeys: c.configured ? passkeyIds(req) : [],
    apple_push: c.configured && c.applePush !== null,
    proof: ["passcode"],
    supabaseUrl: c.configured ? c.supabaseUrl : null,
    supabaseAnonKey: c.configured ? c.supabaseAnonKey : null,
    apiVersion: API_VERSION,
  };
  const res = json(body);
  // Public by design: of Supabase it only shows the anon key.
  res.headers.set("Access-Control-Allow-Origin", "*");
  return res;
});
