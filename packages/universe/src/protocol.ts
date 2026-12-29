/**
 * The messages between the host (main thread) and the engine. The engine runs in a worker
 * when the browser can give a worker a WebGL2 canvas, and on the main thread behind this
 * same interface when it cannot.
 */
import type { CosmicEvent } from "./bus.ts";
import type { PageView, RunState } from "./modes.ts";
import type { FramingName } from "./renderer/camera.ts";
import type { DeviceStar } from "./renderer/devices.ts";
import type { DeviceSignals, QualitySetting, QualityTier } from "./renderer/quality.ts";
import type { StageInput } from "./state.ts";

/** Everything about the device except the GPU, which the engine reads from its own context. */
export type HostSignals = Omit<DeviceSignals, "gpuTier">;

export type ToEngine =
  | {
      type: "init";
      canvas: OffscreenCanvas | HTMLCanvasElement;
      width: number;
      height: number;
      dpr: number;
      setting: QualitySetting;
      signals: HostSignals;
      page: PageView;
      focusing: boolean;
      devices: readonly DeviceStar[];
      /** Draw what is around the galaxy: neighbours, satellites, gas, the web. */
      surroundings: boolean;
      visible: boolean;
    }
  | { type: "resize"; width: number; height: number; dpr: number }
  | { type: "page"; page: PageView }
  /** How far the page is scrolled, in parts of the viewport's height and in pixels. */
  | { type: "scroll"; by: number; y: number }
  /** The interface's glass (see `frost.ts`), on a page scrolled by `y` pixels. */
  | { type: "panes"; panes: Float32Array; y: number }
  | { type: "devices"; devices: readonly DeviceStar[] }
  | { type: "surroundings"; on: boolean }
  | { type: "quality"; setting: QualitySetting; signals: HostSignals }
  | { type: "focus"; active: boolean }
  /** `u`, `v`: where on screen it comes from, as a share of the viewport. */
  | { type: "event"; event: CosmicEvent; u?: number; v?: number }
  | { type: "input"; input: StageInput }
  | { type: "visible"; visible: boolean }
  /** See `held` in state.ts. */
  | { type: "hold"; how: false | "still" | "unseen" }
  | { type: "probe"; id: number }
  | { type: "dispose" };

export interface EngineInfo {
  tier: QualityTier;
  still: boolean;
  /** Half-float scene target, or the 8-bit fallback. */
  hdr: boolean;
  /** Milliseconds from `init` to the first presented frame. */
  firstFrameMs: number;
}

export interface ProbeResult {
  /** Frames presented since the engine started. */
  frames: number;
  /** What the engine is doing right now. */
  state: RunState;
  tier: QualityTier;
  still: boolean;
  /** The framing of the page the engine was last told about. */
  framing: FramingName;
  /** Auto has finished judging its choice against real frames (always true for an explicit setting). */
  judged: boolean;
  /** A frame has been requested and not drawn yet. False when the sky is still and at rest. */
  pending: boolean;
  /** WebGL is drawn on the CPU here: timings say nothing about a real device. */
  software: boolean;
  /** Effects playing or waiting. */
  effects: number;
  /** Events the galaxy has taken up since it started. */
  taken: number;
  /** Device stars in the sky. */
  devices: number;
  /** The neighbouring galaxy is on its way past. */
  colliding: boolean;
  /** Where the galaxy's centre is, in parts of the viewport. */
  core: [number, number];
  /** Of 1024 pixels sampled around the galaxy's centre, how many are not black. */
  lit: number;
  /** Average frame time of the last live stretch, ms (0 when unknown). */
  frameMs: number;
  /** Average time the engine spent building a frame, ms. */
  workMs: number;
}

export type FromEngine =
  | ({ type: "ready" } & EngineInfo)
  | { type: "quality"; tier: QualityTier; still: boolean }
  /** The sky frosts the glass itself from this frame on, or leaves it to the browser again. */
  | { type: "frost"; on: boolean }
  /** Auto found this tier too heavy here (or motion itself): remember that for next time. */
  | { type: "suggest"; tier: QualityTier; still?: boolean }
  /**
   * Where things are on screen, in parts of the viewport: the galaxy's centre, then each
   * device's star in the order of the last `stars`. Sent when it has moved enough to see.
   */
  | { type: "place"; at: Float32Array }
  | { type: "stars"; ids: string[] }
  | ({ type: "probe"; id: number } & ProbeResult)
  | { type: "failed"; reason: string };
