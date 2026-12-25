// Asking the galaxy how it is, through the hook it leaves on the page.
import { expect, type Page } from "@playwright/test";

export interface Probe {
  frames: number;
  state: "live" | "waking" | "still" | "hidden";
  framing: "home" | "focus" | "page";
  judged: boolean;
  pending: boolean;
  software: boolean;
  tier: "high" | "balanced" | "low";
  still: boolean;
  effects: number;
  taken: number;
  lit: number;
  path: "worker" | "inline";
}

type Hook = {
  events: () => string[];
  emit: (event: Record<string, unknown>) => void;
  probe: () => Promise<Probe | null>;
  firstFrameMs?: number;
};
/** Inside the page there is only `window`: nothing from this file exists there. */
export type W = { __stellarUniverse: Hook };

/** What the engine is doing. It answers between two frames, and where WebGL is drawn in software a frame
 *  can take longer than the hook waits for: then it is asked again. */
export const probe = async (page: Page): Promise<Probe> => {
  for (let asked = 0; asked < 5; asked++) {
    const result = await page.evaluate(() => (window as unknown as W).__stellarUniverse.probe());
    if (result) return result;
  }
  throw new Error("The universe did not answer.");
};
export const state = (page: Page) => probe(page).then((p) => p.state);

/**
 * The galaxy is on screen at the tier the test chose. The setting reaches a page a moment
 * after its first frame can (it is fetched, the renderer is not), and changing tier redraws.
 * `null` is for Auto, where the tier is the device's own.
 */
export async function galaxyReady(
  page: Page,
  tier: "high" | "balanced" | "low" | null = "balanced",
): Promise<void> {
  await expect(page.locator('.sp-universe[data-ready="true"]')).toBeAttached({ timeout: 30_000 });
  await expect(page.locator(".sp-universe canvas")).toHaveCount(1);
  if (!tier) return;
  await expect(page.locator("html")).toHaveAttribute("data-tier", tier);
  await expect.poll(async () => (await probe(page)).tier).toBe(tier);
}
