"use client";

// The demo's sign: that this is the demo, its journeys, and the way out. It grows out of the dot when the
// demo is opened, and folds back into it as soon as somebody uses the page.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { DEMO_ASKED, exitDemo } from "@/lib/client/demo";
import { demoPasscode } from "@/lib/client/demo-server";
import { calm } from "@/lib/client/motion";
import { real } from "./clock";
import { Dot, left, placeOf } from "./dot";
import { type Box, ease, mix } from "./line";

/** Folded once, it is a dot on every page of the tab. */
const FOLDED = "sp-demo-sign";
const FOLD_MS = 260;
/** Where the passcode that there is has to be known: the lock, and choosing another. */
const ASKS = '[data-testid="lock"], [data-ask="now"]';

export const foldSign = (): void => sessionStorage.setItem(FOLDED, "folded");

/** The passcode, for as long as the page asks for it. */
function useAsked(): string | null {
  const isAsked = () => document.querySelector(ASKS) !== null;
  const [asks, setAsks] = useState(isAsked);
  useEffect(() => {
    const look = () => setAsks(isAsked());
    look();
    const watching = new MutationObserver(look);
    watching.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-ask"],
    });
    return () => watching.disconnect();
  }, []);
  return asks ? demoPasscode() : null;
}

export function Sign({ onList }: { onList: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const passcode = useAsked();
  const [folded, setFolded] = useState(() => sessionStorage.getItem(FOLDED) !== null);
  const isOpen = passcode !== null || !folded;
  /** Whoever uses the keyboard goes on with the sign, or the dot, where it is now. */
  const goesOn = useRef(false);
  const box = useRef<Box>(undefined);

  const fold = (is: boolean, byKey = false) => {
    goesOn.current = byKey;
    if (is) foldSign();
    else sessionStorage.removeItem(FOLDED);
    setFolded(is);
  };

  // Entered, it has done what it was open for.
  const wasAsked = useRef(false);
  useEffect(() => {
    if (wasAsked.current && passcode === null) fold(true);
    wasAsked.current = passcode !== null;
  }, [passcode]);

  useEffect(() => {
    const opens = () => fold(false);
    window.addEventListener(DEMO_ASKED, opens);
    return () => window.removeEventListener(DEMO_ASKED, opens);
  }, []);

  // The first tap on the page, or letter. It is only listened to: it does what it was meant to do.
  useEffect(() => {
    if (folded || passcode !== null) return;
    const isOurs = ({ target }: Event) =>
      target instanceof Element && target.closest("[data-demo-tools]") !== null;
    const tapped = (event: MouseEvent) => !isOurs(event) && fold(true);
    const typed = (event: KeyboardEvent) => {
      if (event.key === "Escape") return fold(true, isOurs(event));
      if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !isOurs(event)) fold(true);
    };
    window.addEventListener("click", tapped, true);
    window.addEventListener("keydown", typed, true);
    return () => {
      window.removeEventListener("click", tapped, true);
      window.removeEventListener("keydown", typed, true);
    };
  }, [folded, passcode]);

  useLayoutEffect(() => {
    const at = root.current as HTMLDivElement;
    const rect = at.querySelector("rect") as SVGRectElement;
    const core = at.querySelector("circle") as SVGCircleElement;
    const face = at.querySelector(".demo-slip") as HTMLElement;
    const goal = () => placeOf(at, isOpen ? ".demo-slip" : ".demo-dot i");
    const draw = (form: Box, part: number) => {
      box.current = form;
      const { x, y, w, h } = form;
      for (const [name, value] of Object.entries({ x, y, width: w, height: h, rx: h / 2 }))
        rect.setAttribute(name, value.toFixed(2));
      core.setAttribute("cx", (x + w / 2).toFixed(2));
      core.setAttribute("cy", (y + h / 2).toFixed(2));
      core.setAttribute("r", (h * 0.23).toFixed(2));
      // What is written is there when there is room for it.
      const shown = isOpen ? Math.max(0, part * 2 - 1) : Math.max(0, 1 - part * 3);
      face.style.opacity = String(shown);
      face.style.visibility = shown > 0 ? "" : "hidden";
      core.style.opacity = String(isOpen ? Math.max(0, 1 - part * 3) : Math.max(0, part * 3 - 2));
    };
    const from = box.current ?? left.at ?? placeOf(at, ".demo-dot i");
    left.at = undefined;
    const to = goal();
    const began = real.now();
    const isThere = from.x === to.x && from.y === to.y && from.w === to.w;
    let frame = 0;
    const step = () => {
      const part = calm() || isThere ? 1 : Math.min(1, (real.now() - began) / FOLD_MS);
      const e = ease(part);
      draw(
        {
          // By its right side, which hardly moves.
          x: mix(from.x + from.w, to.x + to.w, e) - mix(from.w, to.w, e),
          y: mix(from.y + from.h / 2, to.y + to.h / 2, e) - mix(from.h, to.h, e) / 2,
          w: mix(from.w, to.w, e),
          h: mix(from.h, to.h, e),
        },
        part,
      );
      if (part < 1) return void (frame = real.frame(step));
      // Before that there is nothing to see of it, and nothing takes the keyboard.
      if (goesOn.current)
        at.querySelector<HTMLElement>(isOpen ? ".demo-slip button" : ".demo-dot")?.focus({
          preventScroll: true,
        });
      goesOn.current = false;
    };
    step();
    const again = () => {
      real.cancel(frame);
      draw(goal(), 1);
    };
    window.addEventListener("resize", again);
    return () => {
      real.cancel(frame);
      window.removeEventListener("resize", again);
    };
  }, [isOpen, passcode]);

  return (
    <div className="demo-float" ref={root}>
      <svg aria-hidden="true">
        <rect />
        <circle />
      </svg>
      <div
        className="demo-slip"
        role="region"
        aria-label="The demo"
        inert={!isOpen}
        data-asked={passcode === null ? undefined : ""}
      >
        <p>{passcode === null ? "Demo" : `Passcode ${passcode}`}</p>
        <button type="button" onClick={onList}>
          Journeys
        </button>
        <button type="button" onClick={exitDemo}>
          Exit
        </button>
        {passcode === null && (
          <button
            type="button"
            className="fold"
            aria-label="Collapse"
            title="Collapse"
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => fold(true, event.detail === 0)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={COLLAPSE} />
            </svg>
          </button>
        )}
      </div>
      <Dot name="Open the demo's sign" isThere={!isOpen} onPress={(byKey) => fold(false, byKey)} />
    </div>
  );
}

/** Two arrows that point at each other: the sign and the bar both fold by it. */
export const COLLAPSE = "M20 4l-6 6M14 5v5h5M4 20l6-6M10 19v-5H5";
