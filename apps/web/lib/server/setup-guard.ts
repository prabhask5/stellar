import type { NextRequest } from "next/server";
import { getConfig } from "./config";
import { proven } from "./auth";
import { ApiError } from "./http";
import { limit } from "./rate-limit";
import { authenticate, sentToken } from "./supabase";

/**
 * Connection and migration endpoints are open only during first-run setup.
 * Once setup has completed they belong to Settings → Connection and need a session: an API
 * token may look and update the tables (`tokens`), or do what needs the passcode beside it (`proof`),
 * and never say where the data is.
 */
export async function guardSetup(
  req: NextRequest,
  opts: { tokens?: boolean; proof?: boolean } = {},
): Promise<void> {
  const c = getConfig();
  // Once it is set up, a token with the passcode has the passcode's own limit, and its word for it.
  if (c.setupCompletedAt === null || !opts.proof || !sentToken(req)) limit(req, "setup", 40);
  if (c.setupCompletedAt === null) return;
  if (!c.configured) throw new ApiError("forbidden", "Create your passcode first.");
  if (opts.proof) await proven(req);
  else await authenticate(req, { verify: true, tokens: opts.tokens });
}
