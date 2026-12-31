/// <reference lib="webworker" />
/**
 * Draws what is seen before the app is there, beside the page: how it opens, and the way it is on
 * while it comes. The page starts meanwhile, and neither waits for the other.
 */
import { OPENING_MS } from "../lib/pictures/opening";
import { drawsOpening } from "../lib/pictures/opening-gl";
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

let begin = () => {};
self.addEventListener("message", ({ data }: MessageEvent<Told | "go">) => {
  if (data === "go") return begin();
  const { kind, canvas, dense } = data;
  const size = kind === "way" ? WAY : data;
  canvas.width = Math.round(size.width * dense);
  canvas.height = Math.round(size.height * dense);
  let began: number | undefined;
  const film = (picture: (ms: number) => boolean) => {
    const next = (now: number) => {
      began ??= now;
      if (picture(now - began)) requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
  };
  if (kind === "way") {
    const pen = canvas.getContext("2d")!;
    pen.setTransform(dense, 0, 0, dense, 0, 0);
    return film((ms) => (drawWay(pen, ms), true));
  }
  const { width, height } = size;
  const drawAt = drawsOpening(canvas, width, height, dense);
  // A graphics card that gives up shows nothing more: the page is under it.
  canvas.addEventListener("contextlost", () => self.postMessage("over"));
  canvas.addEventListener("webglcontextlost", () => self.postMessage("over"));
  drawAt(0);
  // Until now the page was covered. It is the empty night; the film goes on from it when the page says so.
  // (A worker of an earlier version does not say that it can, and begins by itself.)
  self.postMessage("drawn");
  self.postMessage("set");
  begin = () =>
    film((ms) => {
      drawAt(ms);
      if (ms < OPENING_MS) return true;
      self.postMessage("over");
      return false;
    });
});
