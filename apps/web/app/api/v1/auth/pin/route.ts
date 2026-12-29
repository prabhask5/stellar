import { zDeviceInput } from "@stellar/shared";
import { z } from "zod";
import { passcodeLogin } from "@/lib/server/auth";
import { api, json, preflight, readJson } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

const zBody = z.object({ pin: z.string().min(1).max(64), device: zDeviceInput });

/**
 * What `/auth/passcode` was called until version 1.0. A Stellar Focus from before then, and a page
 * that was open during the update, still ask here. Not part of the described API.
 */
export const POST = api(async (req) => {
  const { pin, device } = zBody.parse(await readJson(req));
  const { deviceId, session } = await passcodeLogin(req, { passcode: pin, device });
  return json({ ok: true as const, device_id: deviceId, ...(session ? { session } : {}) });
});
