// How Stellar opens, in a journey: drawn on the page itself and by the journey's clock, so that it stands
// still at a touch like everything else. (Started from its icon it is drawn by a worker: see
// lib/opening-script.ts.)
import { OPENING_MS } from "@/lib/pictures/opening";
import { drawsOpening } from "@/lib/pictures/opening-gl";
import { drawWay, WAY } from "@/lib/pictures/way";

function canvasIn(className: string, width: number, height: number) {
  const box = document.createElement("div");
  box.className = className;
  // Under the bar, which is not Stellar's.
  box.style.zIndex = "100";
  const canvas = document.createElement("canvas");
  const dense = Math.min(2, devicePixelRatio || 1);
  Object.assign(canvas, { width: width * dense, height: height * dense });
  box.append(canvas);
  document.body.append(box);
  return { box, canvas, dense };
}

/** Draws for so long, a frame at a time, unless it is stopped. */
const film = (ms: number, signal: AbortSignal, draw: (at: number) => void) =>
  new Promise<void>((done) => {
    const began = performance.now();
    const next = () => {
      const at = performance.now() - began;
      if (signal.aborted) return done();
      draw(at);
      if (at < ms) requestAnimationFrame(next);
      else done();
    };
    next();
  });

export async function opens(signal: AbortSignal): Promise<void> {
  const [width, height] = [innerWidth, innerHeight];
  const { box, canvas, dense } = canvasIn("sp-opening", width, height);
  const draw = drawsOpening(canvas, width, height, dense);
  await film(OPENING_MS, signal, (at) => {
    draw(at);
    box.style.background = "none";
  });
  box.remove();
}

/** The whole app takes its time: planets on their way round their sun, until it is there. */
export async function onItsWay(ms: number, signal: AbortSignal): Promise<void> {
  const { box, canvas, dense } = canvasIn("sp-way", WAY.width, WAY.height);
  const pen = canvas.getContext("2d") as CanvasRenderingContext2D;
  pen.setTransform(dense, 0, 0, dense, 0, 0);
  await film(ms, signal, (at) => drawWay(pen, at));
  if (!signal.aborted)
    await box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 340 }).finished.catch(() => {});
  box.remove();
}
