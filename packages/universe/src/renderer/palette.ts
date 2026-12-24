/** The sky's colours, from the `universe.*` design tokens, as linear RGB for the shaders. */
import tokens from "@stellar/ui-tokens/tokens.json" with { type: "json" };
import { linearRgb } from "./math.ts";

const u = tokens.universe;

export type Rgb = readonly [number, number, number];

export const PALETTE = {
  bg: linearRgb(u.bg) as Rgb,
  young: linearRgb(u.young) as Rgb,
  disk: linearRgb(u.disk) as Rgb,
  bulge: linearRgb(u.bulge) as Rgb,
  hii: linearRgb(u.hii) as Rgb,
  core: linearRgb(u.core) as Rgb,
  /** How strongly the dust lanes absorb, 0…1. */
  dust: u.dust,
  lilac: linearRgb(u.light.lilac) as Rgb,
  rose: linearRgb(u.light.rose) as Rgb,
  sea: linearRgb(u.light.sea) as Rgb,
  sky: linearRgb(u.light.sky) as Rgb,
  sun: linearRgb(u.light.sun) as Rgb,
  cream: linearRgb(u.light.cream) as Rgb,
  ember: linearRgb(u.light.ember) as Rgb,
  stars: u.stars.map((c) => linearRgb(c) as Rgb),
} as const;

export const WHITE: Rgb = [1, 1, 1];
