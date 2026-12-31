"use client";

import { Orbiting } from "@stellar/ui-tokens/orbiting";
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { XIcon } from "@/components/ui/icons";
import { type Message, unsay, useMessages } from "@/lib/client/messages";
import { OUT, play, SPRING } from "@/lib/client/motion";
import { usePath } from "@/lib/client/path";
import { useSync, waitingWords } from "@/lib/client/sync-store";
import { useUi } from "@/lib/client/ui-store";

/** After so long a page that was to come has not. */
const GOES_MS = 8000;
const rest = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * What the app says by itself: a solid box above the tab bar, one at a time, which moves nothing
 * on the page. While there is no signal, a small sign says so when there is nothing else to say.
 */
export function Messages() {
  const message = useMessages((s) => s.waiting[0]);
  // What it leads to is on the page it was said on.
  const path = usePath();
  useEffect(() => () => unsay("more"), [path]);
  const lost = useSync((s) => !s.signal);
  const sign = useSync(waitingWords);
  // It belongs to the page: a sheet over it has the screen, and its keyboard, to itself.
  const waits = useUi((s) => s.sheets > 0 || s.commandOpen);
  // The box about the signal folds up into the sign. Until it does there is no sign.
  const [folding, setFolding] = useState(false);
  const about = message?.about;
  useEffect(() => {
    if (about !== "signal") setFolding(false);
  }, [about]);
  return createPortal(
    <div
      role="region"
      aria-label="Messages"
      data-messages
      data-waits={waits || undefined}
      inert={waits}
      className="sp-messages"
    >
      {lost && (!message || folding) && <Sign>{sign}</Sign>}
      {message && (
        <Box
          key={message.about + message.text}
          message={message}
          waits={waits}
          folds={lost && message.about === "signal"}
          onFold={() => setFolding(true)}
        />
      )}
    </div>,
    document.body,
  );
}

function Sign({ children }: { children: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    play(ref.current, [{ opacity: 0, transform: "scale(1.5, 1.3)" }, {}], {
      duration: 420,
      easing: SPRING,
    });
  }, []);
  return (
    <p ref={ref} role="status" data-testid="no-signal" className="sp-sign">
      {children}
    </p>
  );
}

function Box({
  message,
  waits,
  folds,
  onFold,
}: {
  message: Message;
  waits: boolean;
  folds: boolean;
  onFold: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  /** What its button leads to is under way. */
  const [asked, setAsked] = useState(false);
  const latest = useRef({ message, folds, onFold });
  useLayoutEffect(() => {
    latest.current = { message, folds, onFold };
  });
  const going = useRef(false);
  const leave = async (over = false) => {
    if (going.current) return;
    going.current = true;
    const now = latest.current;
    const fold = over && now.folds;
    if (fold) now.onFold();
    await play(
      ref.current,
      [
        { opacity: 1, transform: "none" },
        { opacity: 0, transform: fold ? "scale(.44, .62)" : "translateY(20px)" },
      ],
      { duration: fold ? 360 : 180, easing: OUT, fill: "forwards" },
    )?.finished.catch(() => {});
    // Another one about the same thing may have come meanwhile: that one stays.
    if (useMessages.getState().waiting.some((each) => each === latest.current.message))
      unsay(now.message.about);
    going.current = false;
  };

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rise = play(el, [{ opacity: 0, transform: "translateY(36px)" }, {}], {
      duration: 380,
      easing: SPRING,
    });
    // On its way it passes over the tab bar, and does not take a tap that is meant for that.
    if (!rise) return;
    el.style.pointerEvents = "none";
    rise.onfinish = rise.oncancel = () => (el.style.pointerEvents = "");
  }, []);

  // Behind a sheet its time stands still: what it offers is still there when the sheet is gone.
  const left = useRef({ of: message, ms: message.stays ?? 0 });
  useEffect(() => {
    if (left.current.of !== message) left.current = { of: message, ms: message.stays ?? 0 };
    if (waits || message.stays === undefined) return;
    const since = Date.now();
    const timer = setTimeout(() => void leave(true), left.current.ms);
    return () => {
      clearTimeout(timer);
      left.current.ms = Math.max(1500, left.current.ms - (Date.now() - since));
    };
  }, [message, waits]);

  const { text, more, dot, action, stays, state } = message;
  return (
    <div
      ref={ref}
      role={dot === "bad" ? "alert" : "status"}
      data-about={message.about}
      data-dot={dot}
      className="sp-message"
    >
      <p>
        {text}
        {more && <small>{more}</small>}
      </p>
      {action && (
        <button
          type="button"
          className={asked ? "sp-waits" : undefined}
          aria-busy={asked || undefined}
          onClick={() => {
            if (asked) return;
            const under = action.run();
            if (action.goes || under instanceof Promise) {
              setAsked(true);
              // Should the other page never come, it can be pressed again.
              void (action.goes ? rest(GOES_MS) : Promise.allSettled([under, rest(400)])).then(() =>
                setAsked(false),
              );
              return;
            }
            // How things are stays said until they are otherwise.
            if (!state) void leave();
          }}
        >
          {action.name}
          {asked && <Orbiting />}
        </button>
      )}
      {stays === undefined && !state && (
        <button type="button" data-away="" aria-label="Put this away" onClick={() => void leave()}>
          <XIcon size={20} />
        </button>
      )}
      {/* How long there is still for undoing it. */}
      {action && stays !== undefined && (
        <i
          key={String(waits)}
          data-stopped={waits || undefined}
          style={
            { "--ms": `${left.current.ms}ms`, "--from": left.current.ms / stays } as CSSProperties
          }
        />
      )}
    </div>
  );
}
