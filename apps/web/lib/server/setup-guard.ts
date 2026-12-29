import type { NextRequest } from "next/server";
import { getConfig } from "./config";
import { ApiError } from "./http";
import { limit } from "./rate-limit";
import { authenticate } from "./supabase";

/**
 * Connection and migration endpoints are open only during first-run setup.
 * Once setup has completed they belong to Settings → Connection and need a session: an API
 * token may look and update the tables (`tokens`), and never say where the data is.
 */
export async function guardSetup(req: NextRequest, opts: { tokens?: boolean } = {}): Promise<void> {
  limit(req, "setup", 40);
  const c = getConfig();
  if (c.setupCompletedAt === null) return;
  if (!c.configured) throw new ApiError("forbidden", "Create your passcode first.");
  await authenticate(req, { verify: true, ...opts });
}
