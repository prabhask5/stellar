import type { ReactNode } from "react";
import { create } from "zustand";

/** What is asked before something that can't be undone, or that takes much else with it. The rest does not ask. */
export interface Question {
  question: string;
  /** What happens, in a line. */
  about: ReactNode;
  /** What the button says that does it: the verb itself. */
  verb: string;
  /** It takes nothing away, and is asked for another reason. */
  harmless?: boolean;
}
interface Asked extends Question {
  answer: (yes: boolean) => void;
}

export const useAsked = create<{ asked: Asked | null }>(() => ({ asked: null }));

/** Asks in a window, and answers whether to go on. */
export function askFirst(question: Question): Promise<boolean> {
  useAsked.getState().asked?.answer(false);
  return new Promise((resolve) => useAsked.setState({ asked: { ...question, answer: resolve } }));
}

export function answerAsked(yes: boolean): void {
  useAsked.getState().asked?.answer(yes);
  useAsked.setState({ asked: null });
}
