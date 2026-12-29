/// <reference lib="webworker" />
/**
 * Draws what is seen before the app is there, beside the page: how it opens, and the way it is on
 * while it comes. The page starts meanwhile, and neither waits for the other.
 */
import { drawOpening, OPENING_MS } from "../lib/pictures/opening";
import { drawWay, WAY } from "../lib/pictures/way";

declare const self: DedicatedWorkerGlobalScope;

interface Told {
  kind: "opening" | "way";
  canvas: OffscreenCanvas;
  width: number;
  height: number;
  /** Pixels to a point. */
  dense: number;
}

self.addEventListener("message", ({ data }: MessageEvent<Told>) => {
  const { kind, canvas, dense } = data;
  const size = kind === "way" ? WAY : data;
  canvas.width = Math.round(size.width * dense);
  canvas.height = Math.round(size.height * dense);
  const pen = canvas.getContext("2d")!;
  let began: number | undefined;
  const draw = (now: number) => {
    began ??= now;
    pen.setTransform(dense, 0, 0, dense, 0, 0);
    if (kind === "way") drawWay(pen, now - began);
    else {
      pen.clearRect(0, 0, size.width, size.height);
      drawOpening(pen, now - began, size.width, size.height);
      // The first is told of, since until then the page is covered; and the last.
      if (now === began) self.postMessage("drawn");
      if (now - began >= OPENING_MS) return self.postMessage("over");
    }
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
});
