// What the journeys share: how to find things, and how to say what happens elsewhere.
import { isWide } from "@/lib/client/wide";
import type { Hands } from "./journeys";

export const phone = () => !isWide();

/** A name that no phone has room for. */
export const LONG_NAME =
  "Call the insurance company and ask whether the new policy covers the bike when it is parked outside overnight";

/** For a moment that leaves nothing behind: on the way to a later part it is passed over. */
export const nothing = () => {};

export const there = (css: string) => () => document.querySelector(css) !== null;
export const gone = (css: string) => () => document.querySelector(css) === null;
export const says = (words: string | RegExp) => () => {
  const all = document.body.innerText;
  return typeof words === "string" ? all.includes(words) : words.test(all);
};
export const row = (name: string) => ({ css: `[data-testid="task-row"][data-task="${name}"]` });
export const does = (name: string) => `Complete “${name}”`;
export const named = (name: string) => (t: { name: string }) => t.name === name;
export const now = () => new Date().toISOString();
export const submit = (h: Hands) => h.tap({ css: '[role="dialog"] [type="submit"]' });

/** A sheet is there, and has come to rest. */
export async function sheetOpen(h: Hands): Promise<void> {
  await h.find({ css: '[role="dialog"]' });
  await h.wait(650);
}
/** Closes the sheet on top, and waits until it has sunk. */
export async function shut(h: Hands): Promise<void> {
  const open = document.querySelectorAll('[role="dialog"]').length;
  await h.tap("Close");
  await h.until(() => document.querySelectorAll('[role="dialog"]').length < open);
  await h.wait(350);
}
/** Down (or up) to something, without touching it. */
export async function lookAt(h: Hands, css: string): Promise<void> {
  await h.bring({ css });
  await h.wait(500);
}
/** Whether the question on show is answered with its red verb, or with *Stay*. */
export async function answer(h: Hands, verb: string): Promise<void> {
  await h.find({ css: '[role="alertdialog"]' });
  await h.wait(1700);
  await h.tap({
    css: `[role="alertdialog"] button${verb === "Stay" ? ":last-of-type" : ":first-of-type"}`,
  });
  await h.until(gone('[role="alertdialog"]'));
  await h.wait(300);
}
/** A page of Settings, from the list. */
export async function openPage(h: Hands, name: string): Promise<void> {
  await h.tap(new RegExp(`^${name}`));
  await h.until(() => window.location.hash !== "");
  await h.wait(500);
}
/** The way back, at the head of a page of Settings. */
export async function goBack(h: Hands): Promise<void> {
  await h.top();
  await h.tap({ css: '[data-testid="way-back"]' });
  await h.wait(500);
}
/** Chooses from a list: the phone's own list is the phone's, and is not shown. */
export async function choose(h: Hands, css: string, value: string): Promise<void> {
  await h.hover({ css });
  await h.wait(400);
  await h.put(css, value);
  await h.wait(600);
}
/** The search, by its key: a computer's. */
export async function search(h: Hands): Promise<void> {
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }));
  await h.find({ css: '[role="dialog"] input' });
}
