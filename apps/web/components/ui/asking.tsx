"use client";

import { type MouseEvent, useEffect, useRef, useState } from "react";
import { answerAsked, useAsked } from "@/lib/client/ask-first";
import { Key } from "./key";
import { Sheet } from "./sheet";

/** Nobody has read it sooner than this. */
const READ_MS = 450;

/** The one window that asks first (see lib/client/ask-first.ts): from the bottom of a phone, in the middle of a computer. */
export function Asking() {
  const asked = useAsked((s) => s.asked);
  // What it said stays on it while it goes.
  const last = useRef(asked);
  if (asked) last.current = asked;
  // A finger that is still pressing what was there before has not answered it.
  const [read, setRead] = useState<typeof asked>(null);
  const early = asked !== null && read !== asked;
  useEffect(() => {
    const timer = setTimeout(() => setRead(asked), READ_MS);
    return () => clearTimeout(timer);
  }, [asked]);
  const yes = (event: MouseEvent) => {
    const { isTrusted, detail } = event.nativeEvent;
    if (isTrusted && detail > 0 && early) return;
    answerAsked(true);
  };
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
      <p className="text-subhead text-fg-2">{shown?.about}</p>
      <div className="mt-5 flex gap-2.5">
        <Key
          danger={!shown?.harmless}
          main={shown?.harmless}
          className="min-w-0 flex-1 !opacity-100"
          aria-disabled={early || undefined}
          onClick={yes}
        >
          {shown?.verb}
        </Key>
        <Key className="min-w-0 flex-1" onClick={() => answerAsked(false)}>
          {shown?.harmless ? "Not now" : "Stay"}
        </Key>
      </div>
    </Sheet>
  );
}
