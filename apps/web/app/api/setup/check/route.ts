import { z } from "zod";
import { getConfig } from "@/lib/server/config";
import { api, json, readJson } from "@/lib/server/http";
import { probeField } from "@/lib/server/probe";
import { guardSetup } from "@/lib/server/setup-guard";

export const dynamic = "force-dynamic";

const zBody = z.object({
  field: z.enum(["url", "anonKey", "serviceRoleKey"]),
  url: z.string().max(2000).default(""),
  anonKey: z.string().max(4000).default(""),
  serviceRoleKey: z.string().max(4000).default(""),
});

/** One field of the setup, looked at as it is left. Nothing is saved. */
export const POST = api(async (req) => {
  await guardSetup(req);
  const { field, ...typed } = zBody.parse(await readJson(req));
  const now = getConfig();
  return json(
    await probeField(field, {
      url: typed.url || now.supabaseUrl || "",
      anonKey: typed.anonKey || now.supabaseAnonKey || "",
      serviceRoleKey: typed.serviceRoleKey || now.supabaseServiceRoleKey || "",
    }),
  );
});
