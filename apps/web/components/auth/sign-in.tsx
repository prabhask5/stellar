"use client";

import type { Instance } from "@stellar/shared";
import { useEffect, useRef, useState } from "react";
import { api, ApiRequestError } from "@/lib/client/api";
import { deviceKind, deviceName } from "@/lib/client/device";
import { readLock, stampSeen, writeLock } from "@/lib/client/lock";
import { signWithPasskey } from "@/lib/client/passkey";
import { tellLeft } from "@/lib/client/sign-out";
import { makeVerifier, warmVerifier } from "@/lib/client/verifier";
import { LEAST, MOST, NOT_THAT } from "./keypad";
import { type PadHands, PasscodePad } from "./passcode-pad";

const AWAY = "Your server isn’t answering.";
/** A server that did not answer is asked again after this. */
const AGAIN_MS = 5000;
const thisDevice = () => ({ name: deviceName(), kind: deviceKind() });

/**
 * What the device keeps from now on, so that it can lock and open by itself. The lock is off until
 * the owner switches it on; what they chose comes with their settings.
 */
export async function keepLock(passcode: string | undefined, instance: Instance): Promise<void> {
  writeLock({
    after: null,
    ...readLock(),
    // Signed in with a passkey, the device has not seen the passcode: it asks the server once.
    verifier: passcode === undefined ? "" : await makeVerifier(passcode).catch(() => ""),
    stale: passcode === undefined,
    length: passcode?.length ?? instance.passcode_length ?? LEAST,
    version: instance.passcode_version,
    passkeys: instance.passkeys,
    fails: 0,
    until: 0,
  });
  stampSeen();
}

/** Signing in: the passcode or a passkey, checked by the server. */
export function SignIn({ onSuccess }: { onSuccess: () => void }) {
  const [instance, setInstance] = useState<Instance>();
  const [length, setLength] = useState(LEAST);
  /** What is being looked at: a passcode, or a passkey. */
  const [busy, setBusy] = useState<false | "passcode" | "passkey">(false);
  const [said, setSaid] = useState("");
  const [until, setUntil] = useState<number>();
  const pad = useRef<PadHands>(null);
  useEffect(warmVerifier, []);

  useEffect(() => {
    let later: ReturnType<typeof setTimeout> | undefined;
    let gone = false;
    const begin = async () => {
      clearTimeout(later);
      try {
        // One that signed out with no signal says so first.
        await tellLeft();
        const found = await api<Instance>("/api/v1/instance");
        if (gone) return;
        setSaid("");
        setLength(found.passcode_length ?? LEAST);
        setInstance(found);
      } catch {
        if (gone) return;
        // (Asked again by itself as well: a browser does not always say that there is signal again.)
        later = setTimeout(again, AGAIN_MS);
        setSaid(navigator.onLine ? AWAY : "There is no signal to sign in with.");
      }
    };
    const again = () => void begin();
    again();
    window.addEventListener("online", again);
    return () => {
      gone = true;
      clearTimeout(later);
      window.removeEventListener("online", again);
    };
  }, []);

  const enter = async (passcode: string | undefined) => {
    // What the device needs for its lock is worked out while the dots hop.
    await Promise.all([keepLock(passcode, instance as Instance), pad.current?.right()]);
    onSuccess();
  };
  const refused = async (error: unknown) => {
    const why = error instanceof ApiRequestError ? error : undefined;
    setBusy(false);
    if (why?.retryAfterSeconds) return setUntil(Date.now() + why.retryAfterSeconds * 1000);
    setSaid(
      why?.code === "unauthorized" ? NOT_THAT : !why || why.code === "network" ? AWAY : why.message,
    );
  };
  const submit = async (passcode: string) => {
    if (busy) return;
    setBusy("passcode");
    setSaid("");
    try {
      await tellLeft();
      await api("/api/v1/auth/passcode", {
        body: { passcode, device: thisDevice() },
      });
    } catch (error) {
      await pad.current?.wrong();
      return refused(error);
    }
    await enter(passcode);
  };
  const withPasskey = async () => {
    setBusy("passkey");
    setSaid("");
    try {
      const asked = await api<Record<string, unknown>>("/api/v1/auth/passkey/options", {
        method: "POST",
      });
      await tellLeft();
      const response = await signWithPasskey(asked);
      // Nothing is said to whoever closed the browser's window.
      if (!response) return setBusy(false);
      await api("/api/v1/auth/passkey", { body: { response, device: thisDevice() } });
    } catch (error) {
      setBusy(false);
      return setSaid(error instanceof ApiRequestError ? error.message : AWAY);
    }
    await enter(undefined);
  };

  return (
    <PasscodePad
      hands={pad}
      length={length}
      said={said}
      until={until}
      onWaited={() => setUntil(undefined)}
      resting={busy !== false}
      passkeyWaits={busy === "passkey"}
      closed={!instance}
      onDone={(passcode) => void submit(passcode)}
      onPasskey={instance?.passkeys.length ? () => void withPasskey() : undefined}
      onLonger={
        instance && instance.passcode_length === null && length < MOST
          ? () => setLength((n) => n + 1)
          : undefined
      }
    />
  );
}
