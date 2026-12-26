/** What a tap already does something to: there, the full text is shown while it is held. */
const ACTS =
  'button, a[href], input, select, textarea, label, [role="button"], [role="radio"], [role="switch"], [role="option"], [role="tab"], [role="menuitem"], [role="gridcell"], summary';
const CUT = '.truncate, [class*="line-clamp-"]';
const HOVER_MS = 350;
const HOLD_MS = 450;
const SLOP = 10;
/** Long enough to read what did not fit on a line. */
const STAYS_MS = 5000;

const isCut = (el: HTMLElement): boolean =>
  el.scrollWidth > el.clientWidth ||
  // The one-line kind hides what is over its line by a hair, too.
  (!el.matches(".truncate") && el.scrollHeight > el.clientHeight + 1);

function wordsOf(el: HTMLElement): string {
  const copy = el.cloneNode(true) as HTMLElement;
  for (const heard of copy.querySelectorAll(".sr-only")) heard.remove();
  return copy.textContent?.trim() ?? "";
}

/**
 * Text that ends in "…" shows in full in a bubble: under a mouse that rests on it, on a tap, and
 * on a tap that would do something else, by holding it. It lives here once, for everything there
 * is with `truncate` or `line-clamp-*`, and is the same for what comes later.
 */
export function startTips(): () => void {
  let bubble: HTMLElement | null = null;
  let of: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let gone: ReturnType<typeof setTimeout> | null = null;
  let down: { x: number; y: number; at: Element } | null = null;
  let held = false;

  const forget = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const hide = () => {
    forget();
    if (gone) clearTimeout(gone);
    gone = null;
    bubble?.remove();
    bubble = of = null;
  };
  const show = (cut: readonly HTMLElement[]) => {
    const [first] = cut;
    if (!first?.isConnected) return;
    hide();
    of = first;
    bubble = document.createElement("div");
    bubble.className = "sp-tip";
    // Whoever listens to the page has heard it all already: only the picture is cut.
    bubble.setAttribute("aria-hidden", "true");
    bubble.dataset.testid = "tip";
    for (const el of cut) {
      const line = document.createElement("p");
      line.dir = "auto";
      line.textContent = wordsOf(el);
      bubble.append(line);
    }
    document.body.append(bubble);
    const r = first.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = bubble;
    const clear = parseFloat(getComputedStyle(bubble).scrollMarginTop) || 0;
    const above = r.top - h - 8 >= clear + 8;
    const left = Math.min(Math.max(12, r.left - 12), Math.max(12, window.innerWidth - w - 12));
    bubble.style.left = `${Math.round(left)}px`;
    bubble.style.top = `${Math.round(above ? r.top - h - 8 : r.bottom + 8)}px`;
    bubble.dataset.side = above ? "above" : "below";
    gone = setTimeout(hide, STAYS_MS);
  };

  const onOver = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || e.buttons) return;
    const el = (e.target as Element | null)?.closest<HTMLElement>(CUT) ?? null;
    if (el && el === of) return;
    hide();
    if (el && isCut(el)) timer = setTimeout(() => show([el]), HOVER_MS);
  };
  const onDown = (e: PointerEvent) => {
    hide();
    held = false;
    down = null;
    if (e.pointerType === "mouse" || !(e.target instanceof Element)) return;
    const at = e.target;
    down = { x: e.clientX, y: e.clientY, at };
    const acts = at.closest(ACTS);
    if (!acts) return;
    const inside = [...acts.querySelectorAll<HTMLElement>(CUT)];
    const around = acts.closest<HTMLElement>(CUT);
    const cut = [...(around ? [around] : []), ...inside].filter(isCut);
    if (cut.length)
      timer = setTimeout(() => {
        held = true;
        show(cut);
      }, HOLD_MS);
  };
  const onMove = (e: PointerEvent) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) <= SLOP) return;
    down = null;
    hide();
  };
  const onUp = () => {
    const at = down?.at;
    down = null;
    if (!held) forget();
    // The click, if there is one, comes at once; the next one is a new tap.
    else setTimeout(() => (held = false), 300);
    if (!at || held || at.closest(ACTS)) return;
    const el = at.closest<HTMLElement>(CUT);
    if (el && isCut(el)) show([el]);
  };
  // Letting go of what was held to be read is not a tap.
  const onClick = (e: MouseEvent) => {
    if (!held) return;
    held = false;
    e.preventDefault();
    e.stopPropagation();
  };
  const onLeave = () => {
    down = null;
    hide();
  };
  const onKey = (e: KeyboardEvent) => e.key === "Escape" && hide();

  const opts = { passive: true, capture: true } as const;
  window.addEventListener("pointerover", onOver, opts);
  window.addEventListener("pointerdown", onDown, opts);
  window.addEventListener("pointermove", onMove, opts);
  window.addEventListener("pointerup", onUp, opts);
  window.addEventListener("click", onClick, { capture: true });
  for (const e of ["pointercancel", "scroll", "contextmenu", "resize"] as const)
    window.addEventListener(e, onLeave, opts);
  window.addEventListener("keydown", onKey, opts);
  window.addEventListener("blur", onLeave);
  return () => {
    hide();
    window.removeEventListener("pointerover", onOver, opts);
    window.removeEventListener("pointerdown", onDown, opts);
    window.removeEventListener("pointermove", onMove, opts);
    window.removeEventListener("pointerup", onUp, opts);
    window.removeEventListener("click", onClick, { capture: true });
    for (const e of ["pointercancel", "scroll", "contextmenu", "resize"] as const)
      window.removeEventListener(e, onLeave, opts);
    window.removeEventListener("keydown", onKey, opts);
    window.removeEventListener("blur", onLeave);
  };
}
