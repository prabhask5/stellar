/**
 * The demo as journeys: somebody uses Stellar the way its owner does, and everything the app can show
 * comes up on the way. Each goes on from where it is and gets everywhere by pressing what is on the
 * page; nothing jumps, and nothing is put back. What must be otherwise out there (a server that does
 * not answer, another device) is changed while somebody looks at something else.
 *
 * A new screen, message, error or movement gets its moment here, where it would happen: a test plays
 * all of them, and fails for whatever of the app was not to be seen (tests/e2e/demo-shown.spec.ts).
 */
import { beginnings, newDevice, opening, setup } from "./journeys-beginning";
import { focus, goals, planning, routines, tasks } from "./journeys-day";
import { browser, broken, devices, train } from "./journeys-world";
import { keysOfTheHouse, settings } from "./journeys-yours";
import type { Hands as Made } from "./hands";
import type { Only } from "./parts";
import type { Beginning } from "./stand";

export type Hands = Made;

export interface Moment {
  /** The part of the journey that begins with it. */
  part?: string;
  /** Said in the bar while it happens. */
  says: string;
  does?: (h: Hands) => unknown;
  /** What is done instead on the way to a later part, if that leaves the same behind sooner. */
  passed?: (h: Hands) => unknown;
  /** How long it is looked at when it is done. */
  hold?: number;
  /** It begins with its words, and not after they were read. */
  atOnce?: boolean;
  only?: Only;
}
export interface Journey extends Beginning {
  name: string;
  about: string;
  only?: Only;
  /** Before it is seen. */
  ready?: (h: Hands) => unknown;
  moments: Moment[];
}

export const JOURNEYS: Journey[] = [
  setup,
  beginnings,
  opening,
  newDevice,
  tasks,
  planning,
  goals,
  routines,
  focus,
  devices,
  train,
  settings,
  keysOfTheHouse,
  browser,
  broken,
];
