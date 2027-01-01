import { zListQuery } from "@stellar/shared";
import { ApiError, api, json, preflight } from "@/lib/server/http";
import { withOnline } from "@/lib/server/live";
import { guard, rpc } from "@/lib/server/resource";
import { away } from "@/lib/server/rows";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** Everything since `updated_since` (or everything), in one consistent answer. */
export const GET = api(async (req) => {
  const auth = await guard(req);
  const { updated_since } = zListQuery.parse({
    updated_since: req.nextUrl.searchParams.get("updated_since") ?? undefined,
  });
  if (updated_since && Number.isNaN(Date.parse(updated_since)))
    throw new ApiError("bad_request", "updated_since must be an ISO 8601 timestamp.");
  // The owner's singleton rows exist from the first call on.
  await rpc(auth, "sp_bootstrap");
  const sync = await rpc<{ devices: { id: string }[] }>(auth, "sp_sync", {
    p_since: updated_since ?? null,
  });
  // An app would take it for a planner with nothing in it.
  if (!Array.isArray(sync?.devices)) throw away();
  return json({ ...sync, devices: withOnline(sync.devices) });
});
