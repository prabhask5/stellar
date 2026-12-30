import type { Instance } from "@stellar/shared";
import { api } from "./api";
import { isDemo } from "./demo";
import { readLock, stampSeen, updateLock, writeLock } from "./lock";

/**
 * With a network, the device asks whether the passcode it knows is still the one. A device that
 * was signed in before there was a lock of its own begins one here: it asks the server once.
 */
export async function askPasscode(): Promise<void> {
  if (isDemo()) return;
  const { passcode_length, passcode_version, passkeys } = await api<Instance>("/api/v1/instance");
  const known = readLock();
  if (!known) {
    writeLock({
      verifier: "",
      length: passcode_length ?? 6,
      after: null,
      version: passcode_version,
      stale: true,
      fails: 0,
      until: 0,
      passkeys,
    });
    // It is on screen now: a lock that has never been seen would ask at once.
    stampSeen();
  } else if (passcode_version !== known.version)
    updateLock({
      stale: true,
      length: passcode_length ?? known.length,
      version: passcode_version,
      passkeys,
    });
  else updateLock({ passkeys });
}
