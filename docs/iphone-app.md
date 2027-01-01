# What an iPhone app needs from the server

Two things: the server's address, and an API token (`sp_…`, from **Settings → API tokens**). Every request goes to that one address with `Authorization: Bearer sp_…`. There is no Supabase address or key, and no second host. The planner's passcode is asked for only by what a token alone may not do ([section 7](#7-what-needs-the-passcode)), each time, and never kept. If something like Cloudflare Access stands in front of the planner, only `/api` has to be open.

This page is the order in which to use the API. The full description of every endpoint is at `/api/v1/openapi.json` on a running instance.

## 1. Connect

1. `GET /api/v1/instance` needs no token. It says whether there is a planner at this address, that it is set up, whether it can send Apple pushes (`apple_push`), and that it takes a passcode beside a token (`proof`).
2. `POST /api/v1/devices` with `{ "name": "Ada's iPhone" }` makes the phone a device of the owner's. The answer has its `id` and its `star`. From now on every change made with this token carries that id in `changed_by`, and the phone is in the web app's sky and in Settings. Sending it again changes the name and nothing else, so send it on every launch.
3. Keep the address and the token in the Keychain.

| Answer           | What it means                                                                                        |
| ---------------- | ---------------------------------------------------------------------------------------------------- |
| `401`            | The token is wrong or was stopped. Its device and its push tokens are gone, too. Ask for a new token |
| `403`            | `needs_proof` and `wrong_passcode`: section 7. `forbidden`: for a browser alone                      |
| `429`, `503`     | Wait for as long as `Retry-After` says                                                               |
| `409` on a write | See section 4                                                                                        |

To leave, `DELETE /api/v1/devices/{id}` with its own id takes the phone off the list of devices and forgets its push tokens. The token still works until the owner stops it, or the app does (section 7).

## 2. Fill the local store, then keep up

- **First time:** `GET /api/v1/sync`. The answer holds everything and says `reset: true`: each table under `tables`, and beside them `settings`, `focus` and `devices`.
- **After that:** `GET /api/v1/sync?updated_since=<server_time of the last answer>`. In each table, apply `data` by id and remove `deleted_ids`. The last few seconds may come twice, which changes nothing.
- **Whenever `reset` is true**, replace what is stored. That happens when the last sync is more than 29 days old, because deleted rows are only remembered for 30.
- `server_time` is the database's clock, and the cursor. Use it, never the phone's clock, and compare cursors as points in time.

A routine's result has no id of its own: its key is `routine_id:date`, in `deleted_ids` too.

## 3. Hear about changes at once

`GET /api/v1/live` is a stream of server-sent events (`text/event-stream`):

```
event: ready
data: {"server_time":"2026-12-25T10:00:00.000000+00:00"}

event: change
data: {"server_time":"2026-12-25T10:00:07.120000+00:00"}

: beat
```

- `ready` comes once the server really is listening, so nothing after it is missed.
- `change` comes when anything a sync answers with has changed: made, edited or deleted, on any device or by the server, or a device that came or went. Changes close together become one event.
- Both carry only the newest cursor. What changed is for `/sync` to say.
- `: beat` comes every 20 seconds and means nothing but that the line is alive.

The rules for the phone:

1. Do the first sync, then open `/live`.
2. On `ready` and on every `change`, sync from the last cursor. Skip it when the event's `server_time` is not newer than the cursor you have.
3. When the stream ends or fails, open it again after 1 second, then 2, 4 and so on up to 30. Sync after every reconnect. A `401` is final: the token was stopped.
4. Nothing for 45 seconds, not even a beat, means the line is dead. Close it and go to 3.
5. If `/live` is missing (`404`, an older server) or keeps failing, sync every 2 seconds while the app is open.
6. In the background, close the stream. On coming back, connect and sync.

**Who is here.** While its stream is open, the phone is here: its star is lit in the web app's sky, and goes dim when the stream closes. The other way round, `devices` in a sync says of each device whether it is `online`, and a device that comes or goes is a `change` like any other. Read it only while the stream is open; without anyone listening the server cannot tell, and answers `null`.

Turn off anything that waits for a whole answer: with `URLSession`, read `bytes(for:)` line by line, and set `timeoutIntervalForRequest` above 45 seconds. A server keeps 20 streams open at a time and answers `429` to the next.

Rows carry `changed_by`, the id of the device that made the change. `GET /api/v1/devices` (and `sync`) give each device's `star`, a small number. The web app maps it to a colour and a place in the sky:

| Star | Colour    | Angle on the disk (radians) |
| ---- | --------- | --------------------------- |
| 0    | `#ffd98f` | 0.45                        |
| 1    | `#a4e6c8` | 2.75                        |
| 2    | `#f3b0c8` | 4.65                        |
| 3    | `#a3d3ff` | 1.60                        |
| 4    | `#b9adff` | 3.70                        |
| 5    | `#ffc39c` | 5.55                        |
| 6    | `#e6efa0` | 0.98                        |
| 7    | `#93dfe6` | 2.15                        |

From 8 on, the colours repeat and the angle moves by 0.3.

## 4. Write, also without a signal

Every change goes into the phone's own store and into a queue on the phone first, so the screen never waits. Then it is sent right away, in order, and again later when there was no signal. Every write can be repeated safely:

| Write                            | What makes a repeat harmless                                                                                                                                                                                |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create anything                  | An `id` (UUID) made on the phone                                                                                                                                                                            |
| Change or delete                 | It sets values, so the second time changes nothing                                                                                                                                                          |
| `POST /goals/{id}/increment`     | An `op_id` (UUID) made once per step                                                                                                                                                                        |
| `PUT /routines/{id}/logs/{date}` | It sets the day's result                                                                                                                                                                                    |
| `POST /focus/actions`            | `expectedVersion`: a late action answers `409` with the timer as it is. `at` says when it was pressed, for one that waited for signal. Send several in order, each with the version of the answer before it |

An answer of `400`, `403` or `404` is final: take the change out of the queue, keep what the owner wrote where they can look at it, and sync. Anything else, or no answer, is worth another try later.

The phone's own writes come back as a `change` like anybody's. While the queue still holds a change to a row, keep the phone's version of that row over the one in the sync.

## 5. Notifications and Live Activities

The owner needs a push key from their own Apple developer account (Certificates, Identifiers & Profiles → Keys → Apple Push Notifications service). It goes into Settings → Notifications, or into the server's environment as `APPLE_PUSH_KEY` (the contents of the `.p8` file), `APPLE_PUSH_KEY_ID` and `APPLE_TEAM_ID`.

Then, on every launch and after `POST /devices`, `POST /api/v1/push/apple`:

```json
{ "token": "<hex>", "kind": "device", "environment": "production", "topic": "<bundle id>" }
```

- The push token belongs to the phone's device. Without one the answer is `409`.
- `kind: "device"` gets a notification when a phase ends. Its `category` is `focus-phase`, so the app can put _Start break_ and _Skip_ on it; both call `POST /focus/actions`.
- `kind: "activity"` is the token of a running Live Activity. The server updates it whenever the timer changes, on any device, and ends it with the session.
- `kind: "activity_start"` is the push-to-start token: a phase started on the computer then appears on the Lock Screen by itself. The attributes type is `FocusActivityAttributes`, with no attributes.
- Builds installed from Xcode use `environment: "sandbox"`. If it is wrong, the server finds out and corrects it.
- `DELETE /api/v1/push/apple` with the token forgets it. `POST /api/v1/push/test` sends a test to every device that gets notifications.

The content state is:

```json
{
  "status": "running",
  "phase": "focus",
  "round": 1,
  "started_at": 1766600400,
  "ends_at": 1766601900,
  "remaining_ms": null,
  "total_ms": 1500000,
  "version": 7
}
```

`ends_at` is a date, so the phone counts down by itself and nothing is sent every second. While paused it is null and `remaining_ms` is set.

## 7. What needs the passcode

Who may come in is not for a token alone: a program that found one must get no further with it. An app does these too, with the passcode of the web app in the body of the very request:

```json
{ "name": "Watch", "proof": { "passcode": "123456" } }
```

| Request                                                  |                                                                                           |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `POST /tokens/read`                                      | The API tokens. The app's own has `current: true`                                         |
| `POST /tokens`, `DELETE /tokens/{id}`                    | Makes one, stops one                                                                      |
| `DELETE /devices/{id}`                                   | Signs another device out. The phone's own needs no passcode; with one, its token goes too |
| `POST /auth/passkeys/read`, `DELETE /auth/passkeys/{id}` | The passkeys. A new one is made in the web app, because it belongs to its address         |
| `POST /auth/passcode/change`                             | `new_passcode`. Nobody is signed out by it, and every token goes on working               |
| `POST /auth/logout`                                      | Signs the app out: its token is stopped and its device goes                               |
| `POST /auth/logout-everywhere`                           | Ends every session. Tokens go on working                                                  |
| `POST /api/setup/sql/read`, `POST /api/setup/verify`     | For _Connection_: the script to run by hand, and whether it was run                       |

- **Ask for it each time, and keep it nowhere.** `passcode_length` of `/instance` says how many digits to draw; the last one sends it.
- `403 needs_proof`: none was sent. `403 wrong_passcode`: _Not that one._ `429 wait`: too many wrong ones, everybody's together; `Retry-After` counts down, and `error.wrong` says whether this one was looked at. **None of them is a `401`**: that still means that the token was stopped.
- Send it once. After no answer look what is there before you ask again, or there are two tokens.
- After signing out, keep the token until there is a `200`, or a `401` to the next request. A failure or no answer says nothing: a token that was not stopped goes on working.
- A server from before this has no `proof` in `/instance` and refuses all of it.
- `403 forbidden`, with a passcode too: making a passkey, a browser's own session and web push, and pointing the planner at another Supabase.
