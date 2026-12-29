import { LATEST_SCHEMA_VERSION } from "@stellar/db";
import { requireConfig, resetPasscodeRequested } from "@/lib/server/config";
import { api, json } from "@/lib/server/http";
import { appSecret } from "@/lib/server/secret";
import { canRunSql, readSchemaVersion } from "@/lib/server/setup";
import { authenticate } from "@/lib/server/supabase";
import { APP_VERSION } from "@/lib/version";

export const dynamic = "force-dynamic";

/** Settings → Connection: where the data lives and whether the schema is current. Never returns keys. */
export const GET = api(async (req) => {
  // Acts with the server's own credentials afterwards, so the token is checked with the auth
  // server here (a token that is merely well-formed is not enough).
  await authenticate(req, { verify: true, tokens: true });
  const c = requireConfig();
  let schemaVersion: number | null = null;
  let reachable = true;
  try {
    schemaVersion = await readSchemaVersion();
  } catch {
    reachable = false;
  }
  return json({
    supabaseUrl: c.supabaseUrl,
    reachable,
    schemaVersion,
    latestSchemaVersion: LATEST_SCHEMA_VERSION,
    upToDate: schemaVersion !== null && schemaVersion >= LATEST_SCHEMA_VERSION,
    /** Whether the server can update the tables with nobody's help. */
    updates: (await canRunSql()) ? "itself" : "manual",
    hasDatabaseUrl: Boolean(c.databaseUrl),
    fromEnv: c.fromEnv,
    appSecretSource: appSecret().source,
    resetPasscodeEnv: resetPasscodeRequested(),
    publicAppUrl: c.publicAppUrl,
    version: APP_VERSION,
  });
});
