"use client";

import { useState } from "react";
import { PasskeyIcon } from "@/components/ui/icons";
import { Key } from "@/components/ui/key";
import { deviceName } from "@/lib/client/device";
import { addPasskey } from "@/lib/client/passkey";

/** Offers a passkey, once, after a passcode was chosen. */
export function Offer({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const add = async () => {
    if (busy) return;
    setBusy(true);
    setSaid("");
    const outcome = await addPasskey(deviceName());
    if (outcome === "added") return onDone();
    setBusy(false);
    if (outcome === "failed") setSaid("It could not be added. Try again, or do it later.");
  };
  return (
    <div className="flex flex-1 flex-col text-center" data-testid="offer">
      <div className="flex flex-1 flex-col items-center justify-center py-8">
        <PasskeyIcon size={92} strokeWidth={1.3} className="text-accent" />
        <h1 className="sp-over-sky mt-5 text-[32px] font-bold leading-[38px] tracking-[-0.02em]">
          Add a passkey?
        </h1>
        <p className="sp-over-sky mt-2.5 max-w-[330px] text-[15px] leading-[21px] text-fg-2">
          Then Face ID or Touch ID opens Stellar here. Your passcode goes on working, on every
          device.
        </p>
      </div>
      <Key
        main
        icon={<PasskeyIcon size={20} />}
        aria-disabled={busy || undefined}
        onClick={() => void add()}
      >
        Add a passkey
      </Key>
      <Key className="mt-2" onClick={onDone}>
        Not now
      </Key>
      <p className="mt-3 min-h-[19px] text-[13.5px] leading-[19px] text-fg-2" role="status">
        {said || "You can add one later, in Settings under Passcode."}
      </p>
    </div>
  );
}
