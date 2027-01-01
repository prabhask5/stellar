# What holds Stellar together

| File | |
|---|---|
| `Desk` | Where one is, how one goes on, what is asked and what is said. In every view: `@Environment(Desk.self)` |
| `Root` | The app's window: the sky, the page on it, the bar, the opening. Sheets come from `desk.sheet` |
| `Over` | A window over everything, sheets too: the lock, questions, the planner's passcode, the island |
| `Heavens` | The one place where the planner meets the sky: what stands in it, and what it plays. Set `desk.touched` before a deed, and its spark begins there |
| `Parts` | `Page`, `Card`, `RowsCard`, `Row`, `RowKey`, `RowSwitch`, `Fact`, `Key`, `RoundKey`, `Segments`, `Chip`, `NumberSteps`, `Field`, `GoldBar`, `Tick`, `GroupLabel`, `Says`, `EmptyCard`, `DustRows` |
| `Sheets` | `SheetBody` for a sheet, as high as what is in it; questions; the planner's passcode |
| `Foot` | The tab bar with the plus, and what one did above it |
| `Island` | What arrives, out of the Dynamic Island |
| `Lock`, `LockPage`, `LockSettings`, `Keypad` | This iPhone's own lock |
| `Connect` | Address and token, and the first time everything comes in |
| `Ringer` | Notifications while the app is closed, and the tokens of the Live Activity |
| `Outsider` | What widgets read, and the timer's Live Activity. The intents are in `ios/Shared/Intents.swift` |

- `desk.say(done)` shows what the planner did, with Undo where there is a way back. `desk.ask(title, line, verb:) { }` comes before what has none.
- `desk.withPasscode("To stop a token.") { passcode in … }` is for what the server keeps from a token alone. What it throws is shown there, and one can try again.
- `desk.presses.press("key") { … }` and `waits: desk.presses.shows("key")` for whatever asks the server.
- `Moves.by(animation)` is nil in a picture, and a fade with Reduce Motion.
