/**
 * Pages leave towards the galaxy and arrive out of it. The old page is a picture of itself
 * that falls back for a quarter of a second; the new one is there at once and takes input
 * from its first frame, while its title, its glass and what is written on it come in.
 */
import { calm, OUT, play, SOFT, SPRING } from "../motion";
import { isWide } from "../wide";
import { flare, heart, lightNow, panesMove, panesRest } from "./glass";

const phone = (): boolean => !isWide();
const all = <T extends Element = HTMLElement>(root: ParentNode, selector: string): T[] => [
  ...root.querySelectorAll<T>(selector),
];
/** On screen, or close enough below it that a card moving into place brings it there. */
const onScreen = (r: DOMRect): boolean => r.bottom > 0 && r.top < window.innerHeight + 120;

/** More than this is a long list, and copying it would cost the new page its first frame. */
const MAX_COPY = 1600;

/** A planet is painted by a gradient it finds by its id; the copy finds its own, under another name. */
function keepPaint(copy: HTMLElement): void {
  for (const el of all<SVGElement>(copy, "svg [id]")) el.id = `was-${el.id}`;
  for (const el of all<SVGElement>(
    copy,
    '[fill^="url(#"], [stroke^="url(#"], [clip-path^="url(#"]',
  ))
    for (const name of ["fill", "stroke", "clip-path"]) {
      const value = el.getAttribute(name);
      if (value?.startsWith("url(#")) el.setAttribute(name, value.replace("url(#", "url(#was-"));
    }
}

/** Called just before React replaces the page. `dir` is 1 towards a later page, -1 back. */
export function leave(root: HTMLElement, dir: number): void {
  const page = root.querySelector<HTMLElement>("main");
  if (!page || calm() || document.hidden) return;
  if (page.getElementsByTagName("*").length > MAX_COPY) return;
  const rect = page.getBoundingClientRect();
  const copy = page.cloneNode(true) as HTMLElement;
  keepPaint(copy);
  // It is only a picture: nothing in it may be found, read out, focused or submitted.
  for (const el of [copy, ...all(copy, "[id],[data-testid],[name],[data-flip]")]) {
    if (!el.closest("svg")) el.removeAttribute("id");
    el.removeAttribute("data-testid");
    el.removeAttribute("name");
    el.removeAttribute("data-flip");
  }
  Object.assign(copy.style, {
    position: "absolute",
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    maxWidth: "none",
    margin: "0",
  });
  const ghost = document.createElement("div");
  ghost.className = "sp-ghost";
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  ghost.append(copy);
  root.parentElement?.insertBefore(ghost, root);
  const [x, y] = heart(true);
  ghost.style.transformOrigin = `${x}px ${y}px`;
  play(copy.querySelector("[data-page-head]"), [{ opacity: 1 }, { opacity: 0 }], {
    duration: 110,
    easing: "linear",
    fill: "forwards",
  });
  const fall = ghost.animate(
    [
      { opacity: 1, transform: "none" },
      {
        opacity: 0,
        transform: `scale(0.86) translate${phone() ? "X" : "Y"}(${-dir * 26}px)`,
      },
    ],
    { duration: 240, easing: "cubic-bezier(0.4, 0, 0.8, 0.7)", fill: "forwards" },
  );
  fall.onfinish = fall.oncancel = () => ghost.remove();
}

let still: ReturnType<typeof setTimeout> | null = null;

/**
 * Everything that is about to move gets its layer now and keeps it until all of it has come to
 * rest. Left to itself the browser takes each layer away as its animation ends, and paints the
 * page under it again, some forty times on the way.
 */
function hold(root: HTMLElement, ms: number): void {
  root.dataset.moving = "";
  if (still) clearTimeout(still);
  still = setTimeout(() => {
    still = null;
    delete root.dataset.moving;
    panesRest();
  }, ms);
}

/** The page builds itself: the title in light, then the glass from the galaxy outward, then its words. */
export function arrive(root: HTMLElement, dir: number, { title = true } = {}): void {
  lightNow();
  if (calm() || document.hidden) return;
  hold(root, 1900);
  panesMove();
  const axis = phone() ? "X" : "Y";
  if (title) {
    all(root, ".sp-title [data-c]").forEach((letter, i) => {
      play(
        letter,
        [
          {
            opacity: 0,
            filter: "blur(9px)",
            transform: "translateY(0.3em) scale(1.12)",
          },
          { opacity: 1, filter: "none", transform: "none" },
        ],
        { duration: 620, delay: 110 + i * 22, fill: "backwards" },
      );
      // It comes in the colour of starlight: a copy in that colour, which goes.
      play(letter, [{ opacity: 1 }, { opacity: 0 }], {
        duration: 620,
        delay: 110 + i * 22,
        fill: "backwards",
        pseudoElement: "::after",
      });
    });
    // Drawn together from wide apart; letter-spacing would lay it out again in every frame.
    play(
      root.querySelector("[data-page-head] .eyebrow"),
      [{ opacity: 0, transform: "scaleX(1.16)" }, {}],
      { duration: 700, delay: 110, fill: "backwards" },
    );
  }
  const [x, y] = heart();
  const parts = all(root, ".glass, [data-arrive]")
    .filter((el) => !el.parentElement?.closest(".glass, [data-arrive]"))
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ r }) => r.width > 0 && onScreen(r))
    .map(({ el, r }) => ({
      el,
      far: Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y),
    }))
    .sort((a, b) => a.far - b.far);
  parts.forEach(({ el }, i) => {
    play(
      el,
      [
        {
          opacity: 0,
          transform: `translate${axis}(${dir * (phone() ? 46 : 34)}px) scale(0.955)`,
        },
        { opacity: 1, offset: 0.45 },
        { opacity: 1, transform: "none" },
      ],
      { duration: 760, delay: 110 + Math.min(i, 9) * 34, easing: SOFT, fill: "backwards" },
    );
    if (!el.classList.contains("glass")) return;
    flare(el, {
      color: "var(--sp-champagne)",
      power: 0.75,
      duration: 1100,
      delay: 120 + i * 50,
      at: 0.41,
    });
  });
  grow(root, 260);
}

/** A day pops in as an empty ring, and the ring then runs round to its share for this long. */
const RING_MS = 1150;

/** Everything that shows an amount grows to it. */
export function grow(root: ParentNode, delay = 0, rows = true): void {
  if (calm()) return;
  const seen = (selector: string) =>
    all(root, selector).filter(
      // What a page is only laid out with while it waits is measured as it is (see dust.ts).
      (el) => !el.closest("[data-waiting]") && onScreen(el.getBoundingClientRect()),
    );
  if (rows)
    seen(".sp-row")
      .slice(0, 12)
      .forEach((el, i) =>
        play(
          el,
          [
            { opacity: 0, transform: "translateY(10px)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: 480, delay: delay * 0.6 + i * 32, fill: "backwards" },
        ),
      );
  // A bar runs in from its left end, which hides what has not come out yet.
  seen(".sp-bar > i").forEach((el, i) => {
    const bar = el.parentElement!;
    // (What has only begun is its star alone: that has no way to go, and would be cut at the end it stands on.)
    if (Number(bar.style.getPropertyValue("--v")) < 0.02) return;
    const run = play(el, [{ transform: "translateX(calc(-100% + 8px))" }, { transform: "none" }], {
      duration: 1100,
      delay: delay + i * 60,
      easing: SOFT,
      fill: "backwards",
    });
    if (!run) return;
    bar.dataset.running = "";
    run.onfinish = run.oncancel = () => delete bar.dataset.running;
  });
  seen(".sp-week > div > i").forEach((el, i) =>
    play(el, [{ transform: "scaleY(0)" }, { transform: "none" }], {
      duration: 900,
      delay: delay + i * 55,
      easing: SPRING,
      fill: "backwards",
    }),
  );
  // The rings are drawn anew in every frame while they fill: in a layer of their own, the glass
  // under them is not.
  const month = root.querySelector<HTMLElement>(".sp-month");
  if (month) {
    month.style.willChange = "transform";
    setTimeout(() => (month.style.willChange = ""), delay + RING_MS + 1400);
  }
  const ringAt = (i: number) => delay * 0.4 + 160 + i * 22;
  seen(".sp-day").forEach((day, i) => {
    play(
      day,
      [
        { opacity: 0, transform: "scale(0.7)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 520, delay: delay * 0.4 + i * 14, easing: SPRING, fill: "backwards" },
    );
    const share = Number(day.style.getPropertyValue("--v")) * 100;
    const arc = day.querySelector(".a");
    if (arc && share) {
      play(arc, [{ strokeDasharray: "0px 100px" }, { strokeDasharray: `${share}px 100px` }], {
        duration: RING_MS,
        delay: ringAt(i),
        easing: "cubic-bezier(0.45, 0.05, 0.25, 1)",
        fill: "backwards",
      });
      play(arc, [{ strokeOpacity: 0 }, { strokeOpacity: 1 }], {
        duration: 120,
        delay: ringAt(i),
        fill: "backwards",
      });
    }
    // Two full days are joined once both rings have closed.
    play(
      day.querySelector(".sp-link:not([data-next])"),
      [{ transform: "scaleX(0)" }, { transform: "none" }],
      { duration: 380, delay: ringAt(i + 1) + RING_MS * 0.9, fill: "backwards" },
    );
  });
  seen(".sp-planet").forEach((el, i) =>
    play(
      el,
      [
        { transform: "scale(0.2)", opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 900, delay: delay + i * 90, easing: SPRING, fill: "backwards" },
    ),
  );
  seen(".sp-limb > i").forEach((el) =>
    play(
      el,
      [
        { transform: "translate(60px, 90px)", opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 1700, delay: delay * 0.4, easing: OUT, fill: "backwards" },
    ),
  );
}
