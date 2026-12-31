// What the journeys of the demo do not show, each with the reason. Anything else the app can show has to
// be in one of them: `tests/e2e/demo-shown.spec.ts` fails for what is neither there nor here.
const VALUE = "The same line with another value, and it is shown with one.";
const SERVER = "The same line with another sentence, and it is shown with one.";
const DEVICE = "What the device it is played on is called, or can do: another one says it.";
const REPORT = "Only in the report that Connection copies: it is never on the page.";
const REAL = "Only the app itself has it, and not its demo.";
const TWO = "Only when two devices press the timer, and one of them has no signal: a demo has one.";
const CODE = "A name in the code, which nobody reads.";

/** Texts, as they are in the source. */
export const UNSEEN: Record<string, string> = {
  "1 site": VALUE,
  "a minute ago": VALUE,
  "an hour ago": VALUE,
  "just now": VALUE,
  "none yet": VALUE,
  "… s ago": VALUE,
  "one change": VALUE,
  "One change has": VALUE,
  "One change was": VALUE,
  "… changes were": VALUE,
  "Only this one": VALUE,
  "not used yet": VALUE,
  "The one so far took … ms.": VALUE,
  "… tasks moved to today.": VALUE,
  "… were already in this list.": VALUE,
  "On your server": VALUE,
  "Your server is not reached": VALUE,
  "Every device that is signed in": VALUE,
  "Asks for your passcode every time you come back.": VALUE,
  "Asks for your passcode when you come back": VALUE,
  "Sign in to go on.": VALUE,
  "A block list": VALUE,
  "A blocked site": VALUE,
  "A change": VALUE,
  "A goal": VALUE,
  "A goal list": VALUE,
  "A quote": VALUE,
  "A routine’s day": VALUE,
  "A setting": VALUE,
  "A task list": VALUE,
  "An event": VALUE,
  "The session": VALUE,
  "The settings": VALUE,
  "What changed": VALUE,

  "That was not done. Try again.": SERVER,
  "It was deleted meanwhile. The words stay here.": TWO,
  "Your server knows your devices, and it can’t be reached just now.": SERVER,
  "Your timer was used elsewhere meanwhile.": TWO,
  "That one counts.": TWO,
  "It could not be added. Try again.": SERVER,
  "It could not be added. Try again, or do it later.": SERVER,
  "It could not be removed.": SERVER,
  "It could not be signed out.": SERVER,
  "Could not change notifications.": SERVER,
  "A test could not be sent.": SERVER,
  "The export could not be made. Try again.": SERVER,
  "The file could not be read.": SERVER,
  "The tables could not be made.": SERVER,
  "The tables could not be made. Try again.": SERVER,
  "The tables could not be updated.": SERVER,
  "… made to the tables.": SERVER,
  "The token could not be made.": SERVER,
  "The token could not be stopped.": SERVER,
  "That birthdate is not a day in the past.": SERVER,
  "Your server can’t be reached. Nothing was signed out.": SERVER,
  "Your server keeps the tokens, and it can’t be reached just now.": SERVER,
  "Your server knows your passkeys, and it can’t be reached just now.": SERVER,
  "You are signed out. What you do is kept here until you sign in.": SERVER,
  "Your server refused ….": SERVER,
  "Live updates are not heard. Stellar asks by itself instead.": SERVER,
  "The server has no notification keys.": SERVER,
  "No device is registered. Turn notifications off and on again.": SERVER,
  "Saved. Leave it empty to keep it.": SERVER,

  "From the server": REPORT,
  "Changed twice": REPORT,
  "What went wrong:": REPORT,

  Android: DEVICE,
  Browser: DEVICE,
  ChromeOS: DEVICE,
  Linux: DEVICE,
  Opera: DEVICE,
  "There is no signal to sign in with.": DEVICE,
  "Selected. Copy it from here.": DEVICE,
  "Your browser did not let it be copied.": DEVICE,
  "A passkey needs an https address with a name. The passcode always works.": DEVICE,

  "Tasks, goals, routines and focus, with a galaxy of your own behind them.":
    "What a search engine says about the app.",
  "It needs signal, this once.":
    "On a device that was signed in before there was a lock: once, and with no signal.",
  "Not in this build": REAL,
  ", from the environment": REAL,
  "Loading settings": "Read out, while a page waits for the first time.",
  "No upcoming dates. Check the end date.":
    "In the sheet of a routine that ends before it comes round: a mistake, put right at once.",

  Something: "What the shapes of a page that waits are made of. It is never read.",
  "Something to reach": "As above.",
  general: CODE,
  narrow: CODE,
  url: CODE,
};
/** On a phone, and not on a computer. */
export const PHONE: Record<string, string> = {
  "Keep Stellar as an app.": "In Safari on an iPhone.",
  "Share, then Add to Home Screen.": "In Safari on an iPhone.",
  "Delete “…”": "Under a row that is swiped.",
  "Reschedule “…”": "Under a row that is swiped.",
  "Add to a list": "The head of a sheet; on a computer it is a menu.",
};
const SEARCH = "The search is a computer's.";
/** On a computer, and not on a phone. */
export const COMPUTER: Record<string, string> = {
  Command: SEARCH,
  Commands: SEARCH,
  "Command bar": SEARCH,
  "Add a task, or jump somewhere": SEARCH,
  "Add task “…”": SEARCH,
  "Added for today.": SEARCH,
  "Due today": SEARCH,
  "Go to …": SEARCH,
  "Go to Settings": SEARCH,
  "Pause …": SEARCH,
  "Resume …": SEARCH,
  "End focus session": SEARCH,
  "Unblocks sites": SEARCH,
  "Calendar view": "A phone's calendar has the month alone.",
  "Previous week": "A phone's calendar has the month alone.",
  "Week of …": "A phone's calendar has the month alone.",
  Actions: "The menu of the other mouse button.",
  "Drag a task to another day to reschedule it.": "With a mouse.",
  Reconnecting: "Under the sidebar.",
};
/** Movements a style names, and events of the sky. */
export const ELSEWHERE: Record<string, string> = {
  "sp-comet": "Over a bar past its goal; not under the lightest sky, which a test's browser has.",
  "sp-star": "As above.",
};
