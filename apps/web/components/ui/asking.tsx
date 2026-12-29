"use client";

import { useRef } from "react";
import { answerAsked, useAsked } from "@/lib/client/ask-first";
import { Key } from "./key";
import { Sheet } from "./sheet";

/** The one window that asks first (see lib/client/ask-first.ts): from the bottom of a phone, in the middle of a computer. */
export function Asking() {
  const asked = useAsked((s) => s.asked);
  // What it said stays on it while it goes.
  const last = useRef(asked);
  if (asked) last.current = asked;
  const shown = asked ?? last.current;
  return (
    <Sheet
      open={asked !== null}
      onOpenChange={(open) => !open && answerAsked(false)}
      title={shown?.question ?? ""}
      width={440}
      alert
      data-testid="asking"
    >
      <p className="-mt-1.5 text-subhead text-fg-2">{shown?.about}</p>
      <div className="mt-5 flex gap-2.5">
        <Key
          danger={!shown?.harmless}
          main={shown?.harmless}
          className="min-w-0 flex-1"
          onClick={() => answerAsked(true)}
        >
          {shown?.verb}
        </Key>
        <Key className="min-w-0 flex-1" onClick={() => answerAsked(false)}>
          Stay
        </Key>
      </div>
    </Sheet>
  );
}
