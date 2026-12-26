"use client";

import type { Instance } from "@stellar/shared";
import { useEffect, useState } from "react";
import { PinPad } from "@/components/auth/pin-pad";
import { rememberedPinLength, rememberPinLength } from "@/components/auth/lock-screen";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm";
import { GroupedList, ListRow } from "@/components/ui/grouped-list";
import { Sheet } from "@/components/ui/sheet";
import { api, ApiRequestError } from "@/lib/client/api";
import { queryClient } from "@/lib/client/cache";
import { useSettings } from "@/lib/client/data/hooks";
import { updateSettings } from "@/lib/client/data/settings";
import { clearLocalData } from "@/lib/client/persist";
import { clearSessionState } from "@/lib/client/session";
import { here, isDemo } from "@/lib/client/demo";
import { useSync } from "@/lib/client/sync-store";
import { toast, toastError } from "@/lib/client/toast";
import { InlineSelect, Section } from "./parts";

const LOCK_OPTIONS = [
  { value: "off", label: "Off" },
  { value: "5", label: "After 5 minutes" },
  { value: "60", label: "After 1 hour" },
  { value: "1440", label: "After 1 day" },
] as const;

/** Leaves this device: clears everything stored locally, then shows the PIN screen. */
async function leave(): Promise<void> {
  // What is stored here is the owner's, and stays.
  if (isDemo()) return window.location.assign(here("/lock"));
  clearSessionState();
  queryClient.clear();
  await clearLocalData();
  // The cached page shells stay (they hold no data), so the lock screen still opens offline.
  navigator.serviceWorker?.controller?.postMessage({ type: "CLEAR_PAGES" });
  window.location.replace("/lock");
}

function ChangePin({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [step, setStep] = useState<"current" | "new" | "confirm">("current");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [length, setLength] = useState<number | null>(null);
  useEffect(() => {
    if (!open) return;
    setLength(rememberedPinLength());
    void api<Instance>("/api/v1/instance")
      .then(({ pinLength }) => pinLength && setLength(pinLength))
      .catch(() => {});
  }, [open]);

  const reset = () => {
    setStep("current");
    setCurrent("");
    setNext("");
    setPin("");
    setError(null);
    setBusy(false);
  };
  const fail = (message: string, back: "current" | "new" = "current") => {
    setError(message);
    setErrorKey((k) => k + 1);
    setPin("");
    setStep(back);
    setBusy(false);
  };

  const submit = async (value: string) => {
    if (busy || value.length < 6) return;
    setError(null);
    if (step === "current") {
      setCurrent(value);
      setPin("");
      setStep("new");
    } else if (step === "new") {
      if (!/^\d{6,12}$/.test(value)) return fail("Use 6 to 12 digits.", "new");
      setNext(value);
      setPin("");
      setStep("confirm");
    } else {
      if (value !== next) return fail("Those didn't match. Enter the new PIN again.", "new");
      setBusy(true);
      try {
        await api("/api/v1/auth/pin/change", { body: { current_pin: current, new_pin: value } });
        rememberPinLength(value.length);
        toast("PIN changed", { tone: "success" });
        onOpenChange(false);
        reset();
      } catch (err) {
        fail(err instanceof ApiRequestError ? err.message : "Could not change the PIN. Try again.");
      }
    }
  };

  const title =
    step === "current"
      ? "Enter your current PIN"
      : step === "new"
        ? "Choose a new PIN"
        : "Enter the new PIN again";
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) reset();
      }}
      title="Change PIN"
      width={400}
    >
      <div className="flex flex-col items-center pb-2 text-center">
        <p className="mb-5 text-subhead text-fg-2">{title}</p>
        <PinPad
          label={title}
          submitLabel="Next"
          choosing={step === "new"}
          autoSubmitLength={step === "current" ? length : step === "confirm" ? next.length : null}
          value={pin}
          onChange={setPin}
          onSubmit={submit}
          disabled={busy}
          errorKey={errorKey}
        />
        <p className="mt-4 min-h-5 text-subhead text-warning" role="alert">
          {error}
        </p>
      </div>
    </Sheet>
  );
}

export function SecuritySection() {
  const settings = useSettings();
  const [pinOpen, setPinOpen] = useState(false);
  const [everywhere, setEverywhere] = useState(false);
  const pending = useSync((st) => st.pending);
  const [unsynced, setUnsynced] = useState<null | "here" | "everywhere">(null);

  const signOutNow = async () => {
    try {
      await api("/api/v1/auth/logout", { method: "POST" });
    } catch (err) {
      // Clearing this device without ending the session would look signed out but not be.
      if (err instanceof ApiRequestError && err.code === "network") {
        toastError("You're offline. Connect to sign out.");
        return;
      }
    }
    await leave();
  };

  /** Changes that have not reached the server would be lost with the local data. */
  const signOut = () => (pending > 0 ? setUnsynced("here") : void signOutNow());

  const signOutEverywhere = async () => {
    try {
      await api("/api/v1/auth/logout-everywhere", { method: "POST" });
      await leave();
    } catch (err) {
      toastError(err instanceof ApiRequestError ? err.message : "Could not sign out everywhere.");
    }
  };

  const lockValue = settings?.lock_after_minutes ? String(settings.lock_after_minutes) : "off";

  return (
    <Section id="security" title="Security">
      <GroupedList>
        <ListRow
          title="Change PIN"
          subtitle="You'll need your current PIN."
          onClick={() => setPinOpen(true)}
        />
        <ListRow
          as="label"
          htmlFor="set-lock"
          title="Lock after inactivity"
          subtitle="Asks for your PIN again when you come back."
          trailing={
            <InlineSelect
              id="set-lock"
              label="Lock after inactivity"
              value={lockValue as (typeof LOCK_OPTIONS)[number]["value"]}
              options={LOCK_OPTIONS}
              onChange={(v) =>
                updateSettings({ lock_after_minutes: v === "off" ? null : Number(v) })
              }
            />
          }
        />
      </GroupedList>

      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={signOut}>
          Sign out
        </Button>
        <Button
          variant="danger"
          onClick={() => (pending > 0 ? setUnsynced("everywhere") : setEverywhere(true))}
        >
          Sign out everywhere
        </Button>
      </div>

      <ChangePin open={pinOpen} onOpenChange={setPinOpen} />
      <ConfirmDialog
        open={everywhere}
        onOpenChange={setEverywhere}
        title="Sign out everywhere?"
        body="Every browser, installed app and extension will need your PIN again. Your data is not affected, and API tokens go on working until you revoke them."
        confirmLabel="Sign out everywhere"
        onConfirm={signOutEverywhere}
      />
      <ConfirmDialog
        open={unsynced !== null}
        onOpenChange={(o) => !o && setUnsynced(null)}
        title={pending === 1 ? "1 change hasn't synced" : `${pending} changes haven't synced`}
        body="Signing out now removes them from this device before they reach your other devices. Connect and wait for the sync to finish to keep them."
        confirmLabel="Sign out anyway"
        onConfirm={() => (unsynced === "everywhere" ? setEverywhere(true) : void signOutNow())}
      />
    </Section>
  );
}
