"use client";

import { useEffect, useState } from "react";
import { Choosing, type NotNow, type Refusal } from "@/components/auth/choosing";
import { NOT_THAT } from "@/components/auth/keypad";
import { api, ApiRequestError } from "@/lib/client/api";
import { countFailure, readLock, updateLock, waiting } from "@/lib/client/lock";
import { said } from "@/lib/client/messages";
import { checkVerifier, makeVerifier, warmVerifier } from "@/lib/client/verifier";
import { leavePage } from "./where";

/** Changing the passcode, on the keypad it is then asked for with. */
export function NewPasscode() {
  const [lock] = useState(readLock);
  useEffect(warmVerifier, []);

  /** The device knows the passcode as the lock does, and counts the wrong ones as the lock does. */
  const isNow = async (passcode: string): Promise<NotNow | undefined> => {
    const left = waiting();
    if (left > 0) return { until: Date.now() + left };
    // Without a passcode of its own to compare with, the server says it at the end.
    if (!lock || lock.stale || (await checkVerifier(passcode, lock.verifier))) {
      updateLock({ fails: 0, until: 0 });
      return undefined;
    }
    const ms = countFailure();
    return ms > 0 ? { until: Date.now() + ms } : { said: NOT_THAT };
  };
  const change = async (next: string, now: string): Promise<Refusal | undefined> => {
    try {
      const { passcode_version } = await api<{ passcode_version: number }>(
        "/api/v1/auth/passcode/change",
        { body: { current_passcode: now, new_passcode: next } },
      );
      // The device's own lock is of the new passcode from now on.
      updateLock({
        verifier: await makeVerifier(next),
        length: next.length,
        version: passcode_version,
        stale: false,
      });
    } catch (error) {
      if (!(error instanceof ApiRequestError)) throw error;
      if (error.code === "unauthorized") return { said: NOT_THAT, ask: "now" };
      return { said: error.message, ask: error.code === "network" ? "again" : "now" };
    }
    leavePage("passcode");
    said("The passcode is changed.");
    return undefined;
  };

  return (
    <div className="glass mx-auto mt-3 max-w-[400px] rounded-[32px] px-5 pb-7 pt-7">
      <Choosing
        first="now"
        now={lock?.length}
        words={{
          now: ["Your passcode now", "So that it is you who changes it."],
          fresh: ["A new one", "Six digits, or more."],
          again: ["Once more", "So that it is the one you meant."],
        }}
        onNow={isNow}
        onChosen={change}
      />
    </div>
  );
}
