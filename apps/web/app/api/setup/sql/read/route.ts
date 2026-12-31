import { fullMigrationSql } from "@stellar/db";
import { NextResponse } from "next/server";
import { api } from "@/lib/server/http";
import { guardSetup } from "@/lib/server/setup-guard";

export const dynamic = "force-dynamic";

/** `GET /setup/sql` for an API token, whose proof has to be in a body. */
export const POST = api(async (req) => {
  await guardSetup(req, { proof: true });
  return new NextResponse(fullMigrationSql(), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
});
