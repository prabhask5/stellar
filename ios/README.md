# The app, for whoever builds on it

## What holds Stellar together

| File                                         |                                                                                                                                                                                                   |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Desk`                                       | Where one is, how one goes on, what is asked and what is said. In every view: `@Environment(Desk.self)`                                                                                           |
| `Root`                                       | The app's window: the sky, the page on it, the bar, the opening. Sheets come from `desk.sheet`                                                                                                    |
| `Over`                                       | A window over everything, sheets too: the lock, questions, the planner's passcode, the island                                                                                                     |
| `Heavens`                                    | The one place where the planner meets the sky: what stands in it, and what it plays. Set `desk.touched` before a deed, and its spark begins there                                                 |
| `Parts`                                      | `Page`, `Card`, `RowsCard`, `Row`, `RowKey`, `RowSwitch`, `Fact`, `Key`, `RoundKey`, `Segments`, `Chip`, `NumberSteps`, `Field`, `GoldBar`, `Tick`, `GroupLabel`, `Says`, `EmptyCard`, `DustRows` |
| `Sheets`                                     | `SheetBody` for a sheet, as high as what is in it; questions; the planner's passcode                                                                                                              |
| `Foot`                                       | The tab bar with the plus, and what one did above it                                                                                                                                              |
| `Island`                                     | What arrives, out of the Dynamic Island                                                                                                                                                           |
| `Lock`, `LockPage`, `LockSettings`, `Keypad` | This iPhone's own lock                                                                                                                                                                            |
| `Connect`                                    | Address and token, and the first time everything comes in                                                                                                                                         |
| `Ringer`                                     | Notifications while the app is closed, and the tokens of the Live Activity                                                                                                                        |
| `Outsider`                                   | What widgets read, and the timer's Live Activity. The intents are in `ios/Shared/Intents.swift`                                                                                                   |

- `desk.say(done)` shows what the planner did, with Undo where there is a way back. `desk.ask(title, line, verb:) { }` comes before what has none.
- `desk.withPasscode("To stop a token.") { passcode in … }` is for what the server keeps from a token alone. What it throws is shown there, and one can try again.
- `desk.presses.press("key") { … }` and `waits: desk.presses.shows("key")` for whatever asks the server.
- `Moves.by(animation)` is nil in a picture, and a fade with Reduce Motion.

## What moves in Stellar

One sky behind everything, and a few things that lie on the glass. Everything is drawn from the time alone, stops when nobody sees it, and is still with Reduce Motion or `-still`.

### The sky

```swift
@State private var sky = Sky()

ZStack {
  SkyView(sky: sky)                 // full screen, behind the pages, as long as the app is open
  Pages().opacity(sky.showsPage ? 1 : 0)
  SkyLights(sky: sky)               // above pages and tab bar: sparks and waves of light; takes no touches
  Opening(sky: sky) { /* it is over */ }
}
```

|                                                                                       |                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sky.go(.tasks)`                                                                      | The camera flies there: `.universe .tasks .open .goals .routines .focus .settings .lock .connect .watch .broken`. `.open` is the day in the open. `now: true` is without the flight |
| `sky.reach = .neighbours`                                                             | `.galaxy .neighbours .everything`, on Universe                                                                                                                                      |
| `sky.scroll`                                                                          | How far the page is scrolled, in points. Set it while it scrolls                                                                                                                    |
| `sky.planets = [Sky.Planet(id:, weight:, isLate:)]`                                   | The open tasks of today, overdue first. Nine are drawn. New ones grow, those that are gone shrink                                                                                   |
| `sky.sunlight`                                                                        | How many were done today                                                                                                                                                            |
| `sky.days = [0.5, 1, …]`                                                              | The month up to today: how much of each day's routines was done                                                                                                                     |
| `sky.devices = [Sky.Device(id:, star:, isHere:, isThis:)]`                            | `isHere`: online now                                                                                                                                                                |
| `sky.timer = Sky.Timer(phase:, state:, left:)`                                        | `.focus .short .long`; `.ready .running .paused`; `left` from 1 to 0. Set it once a second                                                                                          |
| `sky.clockAt`                                                                         | The middle of the clock on the screen with the page not scrolled. The moon has a radius of 140                                                                                      |
| `sky.hasNeighbours`                                                                   | The switch in Settings                                                                                                                                                              |
| `sky.isPaused = true`                                                                 | Something opaque covers it, or the app is not in front                                                                                                                              |
| `sky.isCalm = true`                                                                   | The timer has the screen for itself: 30 frames a second                                                                                                                             |
| `sky.turn(by:)`, `sky.letGo(speed:)`, `sky.zoom(_:)`, `sky.zoomEnded()`, `sky.home()` | The galaxy in the hand. `zoom` takes the gesture's magnification; `zoomEnded` changes `reach` where one went far enough                                                             |
| `sky.planet(at: point)`                                                               | Which planet was touched. `sky.place(of: id)`: where it stands                                                                                                                      |
| `sky.nears`                                                                           | On the lock: how many digits there are, 0 to 1; the galaxy comes nearer                                                                                                             |

### What happens

`sky.play(event, from: point, device: id)`. It does the whole of it: the spark from `point`, the event in the sky at the moment the spark arrives, the wave through the glass, sound and haptics. With `device` the light falls from that device's star, and nothing is heard or felt. Change the list at once: a planet whose end is being played stays until then.

| Event                                                              | When                                                                                                                                                                            |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.born(id)`                                                        | A task is written. nil for one that is not of today, a goal, a routine                                                                                                          |
| `.done(id, weight:)`                                               | A task is done                                                                                                                                                                  |
| `.undone(id)`                                                      | Taken back at its circle, or Undo                                                                                                                                               |
| `.deleted(id)`                                                     | Anything deleted                                                                                                                                                                |
| `.moved(count)`                                                    | All overdue to today                                                                                                                                                            |
| `.cleared`                                                         | That was all of today                                                                                                                                                           |
| `.step(arm)`                                                       | A step of a goal; `arm`: the number of its list                                                                                                                                 |
| `.goal`                                                            | A goal is reached. `sky.isWatching` is true for 10.5 s: the page steps aside. A touch: `sky.stopWatching()`. Then `sky.swells` counts up: give it to the goal's `PlanetPicture` |
| `.routine`, `.day`                                                 | One routine is done; all of today's                                                                                                                                             |
| `.glint`                                                           | Any other change                                                                                                                                                                |
| `.focus`, `.paused`, `.resumed`, `.phaseOver(wasFocus:)`, `.ended` | The timer                                                                                                                                                                       |
| `.arrived`                                                         | A date is here                                                                                                                                                                  |
| `.joined(id)`                                                      | A device came                                                                                                                                                                   |
| `.nuclear`                                                         | That list is switched on                                                                                                                                                        |
| `.lights`                                                          | Address and token are right: the lights come on, 1.9 s. `.connect` shows only the heart until then                                                                              |
| `.recognised`, `.refused`                                          | The lock                                                                                                                                                                        |

### Pages

|                                           |                                                                                                                            |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `.arrives(nth, in: sky)`                  | On each part of a page, nine at most, from the top: comes as the movement says when the page appears, or after the opening |
| `.transition(.leaves(toward: .trailing))` | A page that goes. `toward`: on which side the new one is                                                                   |

### On the glass

|                                                         |                                                                                                              |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `WaitMark()`                                            | The star with its moon, 34 × 20. `.waits(isWaiting)` on a label puts it there after 0.1 s and keeps the size |
| `LockDots(filled:, of:, shaken:, isChecking:, isGone:)` | `shaken`: a number that goes up with each wrong one                                                          |
| `PlanetPicture(hue:, size:, moons:, seed:, swells:)`    | A goal list's planet: `size` 0 to 1, from its share                                                          |
| `Eclipse(...)` in `ios/Shared/Eclipse.swift`            | The timer's eclipse as a plain drawing, for widgets and the Live Activity                                    |

### To hear and to feel

`await Sounds.shared.prepare()` once, when the first page is there. `Sounds.shared.play(.tap)`, `Haptics.shared.play(.tap)`, both with `isOn`. The sky plays its own.

### Looked at frame by frame

With `STEPS`: `Frames.opening(at: seconds, size:)`, `Frames.sky(_ spot, event:, at:, size:)`, `Frames.collision(at:, size:)` give any moment as a picture.

120 frames a second need `CADisableMinimumFrameDurationOnPhone` in the app's Info.plist.
