import { zDeviceInput } from "@stellar/shared";
import { z } from "zod";
import { logAuthEvent, passcodeLogin } from "@/lib/server/auth";
import { getConfig, resetPasscodeRequested } from "@/lib/server/config";
import { api, clientIp, json, readJson } from "@/lib/server/http";
import { limit } from "@/lib/server/rate-limit";
import { createPasscode } from "@/lib/server/setup";

export const dynamic = "force-dynamic";

const zBody = z.object({
  passcode: z.string().min(1).max(64),
  confirm: z.string().min(1).max(64),
  device: zDeviceInput,
});

/**
 * Creates the passcode (first run, or after RESET_PASSCODE), creates or re-keys the
 * hidden owner, generates VAPID keys, then signs this browser in.
 */
export const POST = api(async (req) => {
  limit(req, "setup-passcode", 10);
  const body = zBody.parse(await readJson(req));
  const wasReset = getConfig().setupCompletedAt !== null;
  await createPasscode(body.passcode, body.confirm);
  const result = await passcodeLogin(req, { passcode: body.passcode, device: body.device });
  if (wasReset) await logAuthEvent("passcode_reset", body.device.kind, clientIp(req));
  return json({
    ok: true,
    device_id: result.deviceId,
    reset: wasReset,
    resetPasscodeEnv: resetPasscodeRequested(),
  });
});
