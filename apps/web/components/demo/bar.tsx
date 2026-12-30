"use client";

// The bar of a journey: what is happening, the keys of a music player, and the line, which is how far it
// is. It lies over the page and takes no room of it. Collapsed it is the demo's dot, and the line goes
// round in that. The same in all of the owner's apps; only its colours are Stellar's (demo.css).
import { type PointerEvent, useLayoutEffect, useRef, useState } from "react";
import { calm } from "@/lib/client/motion";
import { real } from "./clock";
import { Dot, left, placeOf } from "./dot";
import type { Journey } from "./journeys";
import {
  boxAt,
  cornerAt,
  ease,
  farAt,
  FOLD_MS,
  LINE_ROOM,
  partAt,
  pieces,
  type Shape,
} from "./line";
import { journeys, player, type Playing } from "./player";
import { COLLAPSE } from "./sign";

/** It stays as it was from one journey to the next. */
const FOLDED = "sp-demo-folded";
/** How quickly the line gets to where it should be, when it is somewhere else. */
const CATCH_UP_MS = 160;
/** At rest the line is a pixel further every second or so, and need not be drawn for every frame. */
const REST_MS = 90;

export function Bar({ playing }: { playing: Playing }) {
  const root = useRef<HTMLDivElement>(null);
  const [folded, setFolded] = useState(() => sessionStorage.getItem(FOLDED) !== null);
  /** The part under the finger that is drawn along the line. */
  const [under, setUnder] = useState<number>();
  /** Going back goes to the one before: only right after the beginning. */
  const [early, setEarly] = useState(true);
  /** What the drawing asks for, which is not React's. */
  const line = useRef({
    // It grows out of the dot.
    fold: 1,
    to: folded ? 1 : 0,
    shown: -1,
    drag: undefined as number | undefined,
  });
  const shape = useRef<Shape>(undefined);

  const { moments } = journeys()[playing.journey] as Journey;
  const parts = player.parts();
  const part = player.part();
  const isHeld = playing.held;

  // Whoever uses the keyboard goes on with the bar where it is now. By a finger the cursor stays in the
  // field in which the journey types.
  const byKey = useRef(false);
  const fold = (is: boolean, key: boolean) => {
    byKey.current = key;
    setFolded(is);
  };
  useLayoutEffect(() => {
    line.current.to = folded ? 1 : 0;
    if (folded) sessionStorage.setItem(FOLDED, "");
    else sessionStorage.removeItem(FOLDED);
  }, [folded]);

  useLayoutEffect(() => {
    const bar = root.current as HTMLDivElement;
    const own = line.current;
    const box = bar.querySelector("rect") as SVGRectElement;
    const face = bar.querySelector(".face") as HTMLElement;
    const paths = () => bar.querySelectorAll<SVGPathElement>(".line path");
    const measureUp = () => {
      shape.current = {
        bar: placeOf(bar, ".face"),
        dot: placeOf(bar, ".demo-dot i"),
        corner: 22,
      };
      last = 0;
    };
    let last = 0;
    let before = real.now();
    let frame = 0;
    const set = (each: Element, name: string, value: string) =>
      each.getAttribute(name) !== value && each.setAttribute(name, value);
    const draw = () => {
      frame = real.frame(draw);
      const at = line.current;
      const time = real.now();
      const passed = time - before;
      before = time;
      const far = at.drag ?? player.far();
      if (at.shown < 0) at.shown = far;
      const apart = far - at.shown;
      const isMoving = at.fold !== at.to || at.drag !== undefined || Math.abs(apart) > 0.004;
      if (!isMoving && time - last < REST_MS) return;
      // (The last of the way at once, or it would be on its way for ever.)
      at.shown =
        at.drag ??
        (Math.abs(apart) < 2e-4
          ? far
          : at.shown + apart * (1 - Math.exp(-(isMoving ? passed : time - last) / CATCH_UP_MS)));
      last = time;
      const step = passed / FOLD_MS;
      if (calm()) at.fold = at.to;
      else
        at.fold =
          at.to > at.fold ? Math.min(at.to, at.fold + step) : Math.max(at.to, at.fold - step);
      const e = ease(at.fold);
      const form = shape.current as Shape;
      const { x, y, w, h } = boxAt(form, e);
      for (const [name, value] of Object.entries({
        x,
        y,
        width: w,
        height: h,
        rx: cornerAt(form, e),
      }))
        set(box, name, value.toFixed(2));
      face.style.opacity = String(Math.max(0, 1 - e * 4));
      face.style.visibility = e > 0.4 ? "hidden" : "";
      face.style.transform =
        e > 0
          ? `translate(${x + w / 2 - form.bar.x - form.bar.w / 2}px,${y - form.bar.y}px) scale(${w / form.bar.w})`
          : "";
      const ends = player.ends();
      const held = at.drag === undefined ? -1 : partAt(ends, at.drag);
      const drawn = paths();
      pieces(form, e, ends, at.shown).forEach(({ all, done }, i) => {
        const [under, over] = [drawn[i * 2], drawn[i * 2 + 1]];
        if (!under || !over) return;
        const thick = String((i === held ? 11 : 6) * (1 - e) + 1.8 * e);
        set(under, "d", all);
        set(over, "d", done);
        set(under, "stroke-width", thick);
        set(over, "stroke-width", thick);
      });
      const sign = bar.querySelector(".stands") as SVGPathElement;
      set(sign, "transform", `translate(${x + w / 2} ${y + h / 2}) scale(${form.dot.w / 44})`);
      sign.style.opacity = player.now()?.held && e > 0.9 ? "1" : "0";
      if (byKey.current && at.fold === at.to) {
        byKey.current = false;
        bar.querySelector<HTMLElement>(at.to ? ".demo-dot" : ".fold")?.focus({
          preventScroll: true,
        });
      }
      setEarly(player.isEarly("journey"));
    };
    measureUp();
    draw();
    addEventListener("resize", measureUp);
    return () => {
      // The journey is over: the bar goes into the dot from where it is now.
      left.at = boxAt(shape.current as Shape, ease(own.fold));
      removeEventListener("resize", measureUp);
      real.cancel(frame);
    };
  }, []);
  const drag = (event: PointerEvent<HTMLElement>) => {
    const far = farAt(shape.current as Shape, event.clientX);
    line.current.drag = far;
    setUnder(partAt(player.ends(), far));
  };
  const letGo = (goes: boolean) => {
    const { drag } = line.current;
    line.current.drag = undefined;
    setUnder(undefined);
    if (goes && drag !== undefined) player.goTo(partAt(player.ends(), drag));
  };
  return (
    <div className="demo-float demo-bar" ref={root} role="region" aria-label="The journey">
      <svg aria-hidden="true">
        <rect />
        <g className="line">
          {parts.flatMap(({ name }) => [
            <path key={`${name}-all`} />,
            <path key={`${name}-done`} className="done" />,
          ])}
        </g>
        <path className="stands" d="M-3.5-7v14l10.5-7z" />
      </svg>
      <div className="face" inert={folded}>
        <div className="said-row">
          <p aria-live="polite">
            <span key={under === undefined ? player.at() : `part ${under}`}>
              {under === undefined ? moments[player.at()]?.says : parts[under]?.name}
            </span>
          </p>
          <Key name="Collapse" className="fold" sign={COLLAPSE} does={(key) => fold(true, key)} />
          <Key
            name="Stop the journey"
            sign="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9"
            does={player.stop}
          />
        </div>
        <div className="keys-row">
          <Key
            name="The journey before"
            sign="M5 5v14M19 5 9 12l10 7z"
            isOff={playing.journey === 0 && early}
            does={() => player.back("journey")}
          />
          <Key
            name="The part before"
            sign="M15 5l-7 7 7 7"
            isOff={part === 0}
            does={() => player.back("part")}
          />
          <Key
            name={isHeld ? "Go on" : "Stand still"}
            sign={isHeld ? "M8 5v14l11-7z" : "M8 5v14M16 5v14"}
            does={() => player.stand(!isHeld)}
          />
          <Key
            name="The next part"
            sign="M9 5l7 7-7 7"
            isOff={part + 1 >= parts.length}
            does={() => player.on("part")}
          />
          <Key
            name="The next journey"
            sign="M5 5l10 7-10 7zM19 5v14"
            isOff={playing.journey + 1 >= journeys().length}
            does={() => player.on("journey")}
          />
        </div>
        <div
          className="along"
          style={{ height: LINE_ROOM }}
          role="slider"
          tabIndex={0}
          aria-label="Where the journey is"
          aria-valuemin={1}
          aria-valuemax={parts.length}
          aria-valuenow={part + 1}
          aria-valuetext={parts[part]?.name}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            drag(event);
          }}
          onPointerMove={(event) => line.current.drag !== undefined && drag(event)}
          onPointerUp={() => letGo(true)}
          onPointerCancel={() => letGo(false)}
          onKeyDown={({ key }) => {
            if (key === "ArrowLeft") player.goTo(Math.max(0, part - 1));
            if (key === "ArrowRight") player.on("part");
          }}
        />
      </div>
      <Dot name="Open the bar" isThere={folded} onPress={(key) => fold(false, key)} />
    </div>
  );
}

function Key(key: {
  name: string;
  sign: string;
  does: (byKey: boolean) => void;
  className?: string;
  isOff?: boolean;
}) {
  return (
    <button
      type="button"
      className={key.className}
      aria-label={key.name}
      title={key.name}
      disabled={key.isOff}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => key.does(event.detail === 0)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={key.sign} />
      </svg>
    </button>
  );
}
