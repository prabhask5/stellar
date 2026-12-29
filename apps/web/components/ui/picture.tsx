"use client";

import { useEffect, useRef } from "react";
import { calm } from "@/lib/client/motion";

/** With no motion, the moment that is shown: everything is there, and the comet is on its way. */
const STILL_MS = 2600;

/** The picture of a page where something is not right. It is fetched when there is such a page. */
export function Picture({ of }: { of: "lost" | "broke" }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const pen = canvas?.getContext("2d");
    if (!canvas || !pen) return;
    let frame = 0;
    let over = false;
    void import("@/lib/pictures/trouble")
      .then(({ drawBroke, drawLost, TROUBLE }) => {
        if (over) return;
        const draw = of === "lost" ? drawLost : drawBroke;
        const dense = Math.min(2.5, window.devicePixelRatio * 1.25);
        canvas.width = TROUBLE.width * dense;
        canvas.height = TROUBLE.height * dense;
        const paint = (ms: number) => {
          pen.setTransform(dense, 0, 0, dense, 0, 0);
          draw(pen, ms);
        };
        if (calm()) return paint(STILL_MS);
        const began = performance.now();
        const next = (now: number) => {
          paint(Math.max(0, now - began));
          frame = requestAnimationFrame(next);
        };
        frame = requestAnimationFrame(next);
      })
      .catch(() => {});
    return () => {
      over = true;
      cancelAnimationFrame(frame);
    };
  }, [of]);
  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      data-testid={`picture-${of}`}
      // (By itself: the last resort of all, app/global-error.tsx, has no styles.)
      style={{ width: "max(360px, 33vw)", maxWidth: "100%", aspectRatio: "5 / 3" }}
    />
  );
}
