import { zSitePattern, zSitesChange } from "@stellar/shared";
import type { NextRequest } from "next/server";
import { api, json, preflight, readJson } from "@/lib/server/http";
import { db, guard, list, unwrap } from "@/lib/server/resource";
import type { AuthContext } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** The websites of both block lists; each row says which one it is in. */
export const GET = api(async (req) =>
  list(req, await guard(req), {
    table: "sp_blocked_sites",
    softDelete: false,
    order: [["pattern", true]],
  }),
);

async function change(req: NextRequest) {
  const body = zSitesChange.parse(await readJson(req));
  // Anything pasted from an address bar becomes a bare domain: "https://www.YouTube.com/watch" → "youtube.com".
  return { ...body, patterns: [...new Set(body.patterns.map((p) => zSitePattern.parse(p)))] };
}

async function sitesOf(auth: AuthContext, name: string) {
  const sites = unwrap(
    await db(auth)
      .from("sp_blocked_sites")
      .select("id,pattern")
      .eq("list", name)
      .order("pattern", { ascending: true }),
  );
  return json({ list: name, sites });
}

/** Adds sites to one of the lists. What is there already is left alone. Returns the list's sites. */
export const POST = api(async (req) => {
  const auth = await guard(req);
  const { list: name, patterns } = await change(req);
  unwrap(
    await db(auth)
      .from("sp_blocked_sites")
      .upsert(
        patterns.map((pattern) => ({ list: name, pattern })),
        { onConflict: "user_id,list,pattern", ignoreDuplicates: true },
      )
      .select("id"),
  );
  return sitesOf(auth, name);
});

/** Takes sites off one of the lists. Returns the list's remaining sites. */
export const DELETE = api(async (req) => {
  const auth = await guard(req);
  const { list: name, patterns } = await change(req);
  unwrap(
    await db(auth)
      .from("sp_blocked_sites")
      .delete()
      .eq("list", name)
      .in("pattern", patterns)
      .select("id"),
  );
  return sitesOf(auth, name);
});
