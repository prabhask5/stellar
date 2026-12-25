/**
 * Two things about a device that a demo cannot change from inside a page, played instead: a
 * preference for less motion, and graphics without WebGL. Both hold until the tab is closed
 * and take effect with a new page, as on such a device.
 */
export interface Look {
  /** As with "Reduce motion" on. */
  calm: boolean;
  /** As without WebGL: the still sky stays. */
  flat: boolean;
}
const KEY = "sp-demo-look";

export function readLook(): Look {
  try {
    return { calm: false, flat: false, ...JSON.parse(sessionStorage.getItem(KEY) ?? "{}") } as Look;
  } catch {
    return { calm: false, flat: false };
  }
}

export function setLook(look: Look): void {
  sessionStorage.setItem(KEY, JSON.stringify(look));
  window.location.reload();
}

const MOTION = /\(prefers-reduced-motion(?::\s*([a-z-]+))?\)/g;
/** The media query as somebody who prefers less motion would have it answered. */
const answered = (query: string): string =>
  query.replace(MOTION, (_, wish: string | undefined) =>
    wish === "no-preference" ? "(max-width: 0px)" : "(min-width: 0px)",
  );

function calmRules(rules: CSSRuleList): void {
  for (const rule of rules) {
    if (rule instanceof CSSMediaRule) {
      const next = answered(rule.media.mediaText);
      if (next !== rule.media.mediaText) rule.media.mediaText = next;
    }
    const inner = (rule as CSSRule & { cssRules?: CSSRuleList }).cssRules;
    if (inner) calmRules(inner);
  }
}

function calmSheets(): void {
  for (const sheet of document.styleSheets) {
    try {
      calmRules(sheet.cssRules);
    } catch {
      // Still loading; its own `load` brings us back.
    }
  }
}

let applied = false;

export function applyLook(): void {
  if (applied) return;
  applied = true;
  const look = readLook();
  if (look.calm) {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (query) => real(answered(query));
    calmSheets();
    // Styles that come with a part of the app that is loaded later.
    document.addEventListener("load", calmSheets, true);
  }
  if (look.flat) {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...asked: unknown[]
    ) {
      return /webgl/.test(String(asked[0])) ? null : (Reflect.apply(real, this, asked) as unknown);
    } as typeof real;
    // The renderer then tries this page, and finds the same.
    Reflect.deleteProperty(HTMLCanvasElement.prototype, "transferControlToOffscreen");
  }
}
