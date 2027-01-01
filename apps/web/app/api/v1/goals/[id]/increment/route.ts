import { zGoalIncrement, zId } from "@stellar/shared";
import { api, ApiError, json, preflight, readJson } from "@/lib/server/http";
import { guard, known, rpc } from "@/lib/server/resource";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** Adds `delta` (may be negative) to a progress goal. Completion follows from the new amount. */
export const POST = api<{ id: string }>(async (req, { id }) => {
  const auth = await guard(req);
  const { delta, op_id } = zGoalIncrement.parse(await readJson(req));
  const said = await rpc(auth, "sp_goal_increment", {
    p_goal_id: zId.parse(id),
    p_delta: delta,
    // Always the three-argument form: with an id a repeated request counts once.
    p_op_id: op_id ?? null,
  });
  const goal = known(said);
  // The function answers null (rather than raising) for a goal that does not exist.
  if (!goal || (goal as { id?: unknown }).id == null) throw new ApiError("not_found", "Not found.");
  return json(goal);
});
