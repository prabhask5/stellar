"use client";

import type { Instance } from "@stellar/shared";
import { useEffect, useRef, useState } from "react";
import { api, ApiRequestError } from "@/lib/client/api";
import { deviceKind, deviceName } from "@/lib/client/device";
import { countFailure, readLock, updateLock } from "@/lib/client/lock";
import { hasPasskey } from "@/lib/client/passkey";
import { checkVerifier, makeVerifier, warmVerifier } from "@/lib/client/verifier";
import { LEAST, NOT_THAT } from "./keypad";
import { type PadHands, PasscodePad } from "./passcode-pad";

/**
 * The lock of the app: the passcode, checked on the device against its own verifier, so that it
 * opens with no signal and never waits for one; or a passkey, which the browser asks for.
 */
export function Unlock({ onSuccess }: { onSuccess: () => void }) {
  const [state] = useState(readLock);
  /** What is being looked at: a passcode, or a passkey. */
  const [busy, setBusy] = useState<false | "passcode" | "passkey">(false);
  const [said, setSaid] = useState("");
  const [until, setUntil] = useState(state?.until);
  const pad = useRef<PadHands>(null);
  useEffect(warmVerifier, []);

  const refuse = async (message: string, counted = true) => {
    const ms = counted ? countFailure() : 0;
    await pad.current?.wrong();
    setBusy(false);
    if (ms > 0) setUntil(Date.now() + ms);
    else setSaid(message);
  };
  const opened = async () => {
    updateLock({ fails: 0, until: 0 });
    await pad.current?.right();
    onSuccess();
  };
  const submit = async (passcode: string) => {
    if (!state || busy) return;
    setBusy("passcode");
    setSaid("");
    if (!state.stale)
      return (await checkVerifier(passcode, state.verifier)) ? opened() : refuse(NOT_THAT);
    // The passcode was changed on another device, or this one never saw it: this once the server
    // is asked, and the device learns it from the answer.
    try {
      await api("/api/v1/auth/passcode", {
        body: { passcode, device: { name: deviceName(), kind: deviceKind() } },
      });
    } catch (error) {
      const why = error instanceof ApiRequestError ? error : undefined;
      if (!why || why.code === "network") return refuse("It needs signal, this once.", false);
      return refuse(why.code === "unauthorized" ? NOT_THAT : why.message);
    }
    const fresh = await api<Instance>("/api/v1/instance").catch(() => undefined);
    updateLock({
      verifier: await makeVerifier(passcode),
      stale: false,
      version: fresh?.passcode_version ?? state.version,
    });
    return opened();
  };
  const withPasskey = async () => {
    setBusy("passkey");
    setSaid("");
    if (await hasPasskey(state?.passkeys ?? [])) return opened();
    setBusy(false);
  };

  return (
    <PasscodePad
      hands={pad}
      length={state?.length ?? LEAST}
      said={said}
      until={until}
      onWaited={() => setUntil(undefined)}
      resting={busy !== false}
      passkeyWaits={busy === "passkey"}
      onDone={(passcode) => void submit(passcode)}
      onPasskey={state?.passkeys.length ? () => void withPasskey() : undefined}
    />
  );
}
