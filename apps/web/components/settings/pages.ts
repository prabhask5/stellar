import { preloadable } from "@/lib/client/preloadable";

/**
 * The pages of Settings, in their order. Those that every one of the owner's apps has keep the
 * same words in all of them. Each is fetched a moment after the list, or when it is opened.
 */
export const PAGES = {
  sky: {
    title: "The sky",
    about: "What moves behind your plans",
    body: preloadable(() => import("./sky").then((m) => m.Sky)),
  },
  general: {
    title: "General",
    about: "Time zone, week, birthdate",
    body: preloadable(() => import("./general").then((m) => m.General)),
  },
  notifications: {
    title: "Notifications",
    about: "When a focus phase ends",
    body: preloadable(() => import("./notifications").then((m) => m.Notifications)),
  },
  extension: {
    title: "Extension",
    about: "Stellar Focus in Chrome",
    body: preloadable(() => import("./extension").then((m) => m.Extension)),
  },
  passcode: {
    title: "Passcode",
    about: "Change it, passkeys, and how soon it asks",
    body: preloadable(() => import("./passcode").then((m) => m.Passcode)),
  },
  "new-passcode": {
    title: "Change it",
    about: "",
    body: preloadable(() => import("./new-passcode").then((m) => m.NewPasscode)),
  },
  devices: {
    title: "Devices",
    about: "Every device that is signed in",
    body: preloadable(() => import("./devices").then((m) => m.Devices)),
  },
  tokens: {
    title: "API tokens",
    about: "For your iPhone app, a Shortcut or a script",
    body: preloadable(() => import("./tokens").then((m) => m.Tokens)),
  },
  connection: {
    title: "Connection",
    about: "Your Supabase, and what goes over the wire",
    body: preloadable(() => import("./connection").then((m) => m.Connection)),
  },
  kept: {
    title: "Kept here",
    about: "What was not taken, and what was changed twice",
    body: preloadable(() => import("./kept").then((m) => m.Kept)),
  },
  data: {
    title: "Bring in and take out",
    about: "Export everything as one file",
    body: preloadable(() => import("./data").then((m) => m.Data)),
  },
  quotes: {
    title: "Quotes",
    about: "One of them stands on the Goals page",
    body: preloadable(() => import("./quotes").then((m) => m.Quotes)),
  },
  about: {
    title: "About",
    about: "",
    body: preloadable(() => import("./about").then((m) => m.About)),
  },
} as const;

export type SettingsPage = keyof typeof PAGES;
/** Where a page's way back leads, when that is not the list. */
export const UP: Partial<Record<SettingsPage, SettingsPage>> = { "new-passcode": "passcode" };

export const isPage = (id: string): id is SettingsPage => Object.hasOwn(PAGES, id);
export const preloadPages = (): void => {
  for (const { body } of Object.values(PAGES)) void body.preload().catch(() => {});
};
