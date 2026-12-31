import { useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { play } from "./motion";

/**
 * Which of a page's controls is under way, by a name of one's own choosing: that one shows it
 * (`waits` of a Key), and the answer to `under` is over when what it was given is.
 */
export function useWaits(): [
  is: (name: string) => boolean,
  under: <T>(name: string, what: () => Promise<T>) => Promise<T>,
] {
  const [names, setNames] = useState<readonly string[]>([]);
  const under = useCallback(async <T>(name: string, what: () => Promise<T>): Promise<T> => {
    setNames((all) => [...all, name]);
    try {
      return await what();
    } finally {
      setNames((all) => all.filter((each) => each !== name));
    }
  }, []);
  return [(name) => names.includes(name), under];
}

/** For what leads to another page of the browser's: it goes on showing it until that page is there. (`false`: there is
    none to come.) */
export function useGoing(): [going: boolean, go: (where: () => unknown) => void] {
  const [going, setGoing] = useState(false);
  // Come back to with the browser's Back, the page is as it was left.
  useEffect(() => {
    const back = () => setGoing(false);
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);
  return [
    going,
    (where) => {
      setGoing(where() !== false);
    },
  ];
}

/**
 * A row that is gone goes: it fades, then `change` takes it out, and what stood below it moves up
 * into its place.
 */
export async function rowGoes(row: Element | null | undefined, change: () => void): Promise<void> {
  const list = row?.parentElement;
  if (!row || !list) return change();
  await play(row, [{}, { opacity: 0, transform: "translateX(18px)" }], {
    duration: 180,
    easing: "ease-in",
    fill: "forwards",
  })?.finished.catch(() => {});
  const card = list.closest(".glass") ?? list;
  const below = (of: Element): Element[] => {
    const after: Element[] = [];
    for (let next = of.nextElementSibling; next; next = next.nextElementSibling) after.push(next);
    return after;
  };
  const moves = [...below(row), ...below(card), ...below(card.parentElement ?? card)].map(
    (each) => [each, each.getBoundingClientRect().top] as const,
  );
  flushSync(change);
  for (const [each, was] of moves) {
    const by = was - each.getBoundingClientRect().top;
    if (each.isConnected && Math.abs(by) > 1)
      play(each, [{ transform: `translateY(${by}px)` }, { transform: "none" }], { duration: 300 });
  }
}
