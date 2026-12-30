// UX invariants: things that must be true of ANY screen, whatever the test was about.
// They run automatically at the end of every e2e test (see the `page` fixture in
// helpers.ts) on whatever is on screen at that moment, and on demand with
// `expectInvariants(page)`. Each rule exists because a real bug got past tests that only
// asserted what they were written for:
//
//  - a navigation animation that never finished left an invisible layer over the page;
//  - a screen-reader-only table caption was painted outside its card;
//  - a row of chips that scrolls sideways could also be dragged up and down;
//  - a picker scrolled inside a popover that scrolled as well (two scrollbars);
//  - sheets were see-through, with the buttons behind them showing.
import { expect, type Page } from "@playwright/test";

/** Runs in the page. Returns one line per problem; an empty list means the screen is sound. */
export function findProblems(): string[] {
  const out: string[] = [];
  const style = (el: Element) => getComputedStyle(el);
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect();
    const cs = style(el);
    return r.width > 1 && r.height > 1 && cs.visibility === "visible" && cs.display !== "none";
  };
  const name = (el: Element) =>
    `${el.tagName.toLowerCase()}${el.getAttribute("data-testid") ? `[${el.getAttribute("data-testid")}]` : ""} "${(el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40)}"`;
  const scrollsY = (el: Element) =>
    /auto|scroll/.test(style(el).overflowY) && el.scrollHeight > el.clientHeight + 1;
  const dialogOpen = document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]');

  // 1. Nothing invisible sits on top of the page: a visible navigation link can be hit.
  if (
    !dialogOpen &&
    !document.querySelector("[data-locked], [data-testid='lock'], [data-testid='setup']")
  ) {
    const link = [...document.querySelectorAll('nav[aria-label="Main"] a')].find((a) => {
      const r = a.getBoundingClientRect();
      return shown(a) && r.top >= 0 && r.bottom <= innerHeight && !a.closest("[inert]");
    });
    if (link) {
      const r = link.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      // The demo's own controls are over everything, and what it shows over the page as well. The
      // flight home covers the page while it lasts; any touch ends it.
      const over = 'nav[aria-label="Main"], [data-demo-tools], [data-testid="homecoming"]';
      if (hit && !link.contains(hit) && !hit.closest(over))
        out.push(
          `the page is covered: a tap on "${link.textContent?.trim()}" would land on ${name(hit)}`,
        );
    }
  }

  // 2. Text stays inside its card. Checked by hit-testing the part that sticks out, so
  //    text that is clipped or scrolled away (and so not actually visible there) passes.
  for (const card of document.querySelectorAll(".glass, .glass-strong, .sp-sheet")) {
    if (!shown(card)) continue;
    const c = card.getBoundingClientRect();
    for (const el of card.querySelectorAll(
      "p, span, caption, h1, h2, h3, li, dt, dd, label, td, th",
    )) {
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const below = r.bottom > c.bottom + 2;
      const right = r.right > c.right + 2;
      if (!below && !right) continue;
      const x = right ? r.right - 2 : r.left + Math.min(r.width / 2, 8);
      const y = below ? r.bottom - 2 : r.top + r.height / 2;
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
      const hit = document.elementFromPoint(x, y);
      if (hit && (hit === el || el.contains(hit)))
        out.push(`text is outside its card: ${name(el)}`);
    }
  }

  // 3. A row that scrolls sideways does not also scroll up and down.
  for (const el of document.querySelectorAll("*")) {
    const cs = style(el);
    if (!/auto|scroll/.test(cs.overflowX) || el.scrollWidth <= el.clientWidth + 1) continue;
    if (el.clientHeight > 120 || !shown(el)) continue; // a row, not a pane
    if (scrollsY(el)) out.push(`a sideways scroller also scrolls vertically: ${name(el)}`);
  }

  // 4. One scrollbar at most inside a dialog, sheet or popover.
  for (const root of document.querySelectorAll(
    '[role="dialog"], [data-radix-popper-content-wrapper]',
  )) {
    for (const el of root.querySelectorAll("*")) {
      if (!scrollsY(el) || !shown(el)) continue;
      // (A field for several lines has its own, on a phone on its side as well.)
      if (el instanceof HTMLTextAreaElement && innerHeight < 480) continue;
      for (let p = el.parentElement; p && root.contains(p); p = p.parentElement)
        if (scrollsY(p)) out.push(`two nested scrollbars: ${name(el)} inside ${name(p)}`);
    }
  }

  // 5. Sheets and dialogs hide what is behind them.
  for (const el of document.querySelectorAll(".sp-sheet")) {
    if (!shown(el)) continue;
    // Its colour, or the thinnest part of the gradient it is painted with.
    const cs = style(el);
    const paint = cs.backgroundImage === "none" ? cs.backgroundColor : cs.backgroundImage;
    const alpha = Math.min(
      1,
      ...[...paint.matchAll(/rgba\(([^)]+)\)/g)].map((m) => Number(m[1]!.split(",")[3])),
    );
    if (alpha < 0.95) out.push(`a sheet is see-through (alpha ${alpha})`);
  }

  // 6. Nothing to read or press sticks out of the screen at its side, unless it is scrolled to.
  for (const el of document.querySelectorAll("main :is(p, span, h1, h2, h3, button, a, input)")) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.right <= innerWidth + 1 || r.left >= innerWidth || !shown(el)) continue;
    let isCut = false;
    for (let p = el.parentElement; p !== null && p.tagName !== "MAIN"; p = p.parentElement)
      if (style(p).overflowX !== "visible") isCut = true;
    if (!isCut && !el.closest(".sr-only, [aria-hidden=true]"))
      out.push(`sticks out of the screen: ${name(el)} "${el.textContent?.trim().slice(0, 30)}"`);
  }
  // 7. What a button says is in it, and what a sheet says is not cut off at its head.
  const words = (el: Element) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect();
  };
  for (const el of document.querySelectorAll("button, a")) {
    if (!shown(el) || el.closest(".sr-only") || style(el).display === "inline") continue;
    const b = el.getBoundingClientRect();
    for (const text of el.querySelectorAll("span, b, small")) {
      if (text.childElementCount > 0 || !text.textContent?.trim() || !shown(text)) continue;
      if (text.matches(".sr-only") || style(text).overflowX !== "visible") continue;
      const r = words(text);
      if (r.width > 2 && b.width > 2 && (r.right > b.right + 1.5 || r.left < b.left - 1.5))
        out.push(`words stick out of a button: ${name(el)} "${el.textContent?.trim()}"`);
    }
    const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent?.trim());
    if (own.length > 0 && b.width > 2 && style(el).overflowX === "visible") {
      const r = words(el);
      if (r.right > b.right + 1.5 || r.left < b.left - 1.5)
        out.push(`words stick out of a button: ${name(el)} "${el.textContent?.trim()}"`);
    }
  }
  for (const body of document.querySelectorAll("[data-sheet-body]")) {
    if (!shown(body) || body.scrollTop > 0) continue;
    const top = body.getBoundingClientRect().top;
    for (const el of body.querySelectorAll("p, span, h3, label")) {
      if (el.childElementCount > 0 || !el.textContent?.trim() || !shown(el)) continue;
      const r = words(el);
      if (r.top < top - 1 && r.bottom > top)
        out.push(`cut off at the head of its sheet: ${name(el)}`);
    }
  }
  return [...new Set(out)];
}

/** Every sheet has come to its place (or is gone). */
export async function atRest(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll("[role=dialog]")].every((el) =>
        el.getAnimations().every((a) => a.playState !== "running"),
      ),
    undefined,
    { timeout: 5000 },
  );
}

/** Asserts the invariants on the current screen. */
export async function expectInvariants(page: Page, where = "this screen"): Promise<void> {
  await atRest(page);
  // (A page may still be on its way in: what is wrong with it is wrong when it stands.)
  await expect
    .poll(() => page.evaluate(findProblems), {
      message: `UX invariants on ${where}`,
      timeout: 4000,
    })
    .toEqual([]);
}

/**
 * Clicks, then proves the page did not freeze: within a second the next frame is painted
 * and the main thread answers. A navigation that hangs fails here, not minutes later.
 */
export async function expectStillResponsive(page: Page): Promise<void> {
  const answered = await Promise.race([
    page.evaluate(
      () =>
        new Promise<boolean>((resolve) =>
          requestAnimationFrame(() => setTimeout(() => resolve(true), 0)),
        ),
    ),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1500)),
  ]);
  expect(answered, "the page stopped painting or answering").toBe(true);
}
