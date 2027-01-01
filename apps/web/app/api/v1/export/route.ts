import { ApiError, api, preflight } from "@/lib/server/http";
import { away } from "@/lib/server/rows";
import { authenticate } from "@/lib/server/supabase";
import { todayIn } from "@stellar/shared";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** Everything the owner has stored, as one JSON document. */
export const GET = api(async (req) => {
  const auth = await authenticate(req, { tokens: true });
  const { data, error } = await auth.supabase.rpc("sp_export");
  if (error) throw new ApiError("upstream_error", error.message);
  // A file with nothing in it would be taken for everything there is.
  if ((data as { format?: unknown } | null)?.format !== "stellar-planner-export") throw away();
  // The owner's day: in the evening it is tomorrow already where the clocks say UTC.
  const zone = (data as { settings?: { timezone?: string } } | null)?.settings?.timezone;
  const day = todayIn(zone ?? "UTC", Date.now());
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="stellar-planner-${day}.json"`,
      "Cache-Control": "no-store",
    },
  });
});
