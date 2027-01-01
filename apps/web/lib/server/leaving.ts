import { appleTokensChanged } from "./apple-push";
import { away, rowsFrom } from "./rows";
import { requireSupabase } from "./setup";
import { adminClient, sessionIsOver } from "./supabase";

/**
 * The steps of signing a device out. Each throws until Supabase itself says that it is done, and they go in
 * an order in which the same request, sent again, does the rest: what is sent to the device, then its row in
 * the list, and last what lets it in (its token or its session), which whoever asks may be using.
 */

/** Nothing is sent to these devices any more. Once they are off the list, nobody could ask for that. */
export async function quiet(deviceIds: string[]): Promise<void> {
  if (!deviceIds.length) return;
  const admin = adminClient(requireSupabase());
  for (const table of ["sp_push_subscriptions", "sp_apple_tokens"] as const)
    rowsFrom(await admin.from(table).delete().in("device_id", deviceIds).select("id"));
  appleTokensChanged();
}

/** Every device goes off the list, and no browser is sent anything. A token's iPhone comes back with its next request. */
export async function everyDeviceLeaves(ownerUserId: string): Promise<void> {
  const admin = adminClient(requireSupabase());
  rowsFrom(
    await admin.from("sp_push_subscriptions").delete().eq("user_id", ownerUserId).select("id"),
  );
  rowsFrom(
    await admin
      .from("sp_devices")
      .update({ revoked_at: new Date().toISOString(), auth_session_id: null })
      .eq("user_id", ownerUserId)
      .is("revoked_at", null)
      .select("id"),
  );
}

/** Ends the session of this access token, or all there are of its owner. One that is over already is what was asked for. */
export async function endSession(token: string, scope: "local" | "global"): Promise<void> {
  const { error } = await adminClient(requireSupabase()).auth.admin.signOut(token, scope);
  if (error && !sessionIsOver(error)) throw away();
}
