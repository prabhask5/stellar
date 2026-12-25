# What an iPhone app needs from the server

Everything a native client does goes through the same rules, tables and live channel as the web app. This page is the order in which to use them. The full description of every endpoint is at `/api/v1/openapi.json` on a running instance.

## 1. Find the server and sign in

1. `GET /api/v1/instance` needs no sign-in. It says whether the server is set up, the Supabase address and public key, and whether it can send Apple pushes (`applePush`).
2. `POST /api/v1/auth/pin` with `{ "pin": "…", "device": { "name": "iPhone", "kind": "ios" } }` answers with `device_id` and a `session` (access token, refresh token, `expires_at`). Keep both tokens in the Keychain.
3. Send `Authorization: Bearer <access_token>`. `POST /api/v1/auth/refresh` with the refresh token gives a new pair; the old refresh token stops working.

An app signs in like this, not with an API token (`sp_…`, from Settings). A token is for scripts: it has no device, so no star, no push notifications and no live channel.

Five wrong PINs lock sign-in for everyone, 30 seconds and doubling: the answer is `locked` with `retry_after_seconds`.

## 2. Fill the local store, then keep up

- **First time:** `GET /api/v1/sync`. The answer holds everything and says `reset: true`: each table under `tables`, and beside them `settings`, `focus` and `devices`.
- **After that:** `GET /api/v1/sync?updated_since=<server_time of the last answer>`. In each table, apply `data` by id and remove `deleted_ids`. The last few seconds may come twice, which changes nothing.
- **Whenever `reset` is true**, replace what is stored. That happens when the last sync is more than 29 days old, because deleted rows are only remembered for 30.
- `server_time` is the database's clock. Use it, never the phone's.

A routine's result has no id of its own: its key is `routine_id:date`, in `deleted_ids` too.

## 3. Hear about changes at once

Open the Supabase Realtime channel `sp:<user_id>` with the access token and listen to `postgres_changes` on the tables `sp_focus_state`, `sp_focus_settings`, `sp_tasks`, `sp_task_lists`, `sp_goals`, `sp_goal_lists`, `sp_routines`, `sp_routine_logs`, `sp_events`, `sp_block_lists`, `sp_block_list_sites`, `sp_settings` and `sp_quotes`, filtered by `user_id=eq.<user_id>`. After every reconnect, run a sync.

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

Keep a queue on the phone and send it in order. Every write can be repeated safely:

| Write                            | What makes a repeat harmless                                           |
| -------------------------------- | ---------------------------------------------------------------------- |
| Create anything                  | An `id` (UUID) made on the phone                                       |
| Change or delete                 | It sets values, so the second time changes nothing                     |
| `POST /goals/{id}/increment`     | An `op_id` (UUID) made once per step                                   |
| `PUT /routines/{id}/logs/{date}` | It sets the day's result                                               |
| `POST /focus/actions`            | `expectedVersion`: a late action answers `409` with the timer as it is |

An answer of `400`, `403` or `404` is final: drop the change and sync. Anything else, or no answer, is worth another try later.

## 5. Notifications and Live Activities

The owner needs a push key from their own Apple developer account (Certificates, Identifiers & Profiles → Keys → Apple Push Notifications service). It goes into Settings → Notifications, or into the server's environment as `APPLE_PUSH_KEY` (the contents of the `.p8` file), `APPLE_PUSH_KEY_ID` and `APPLE_TEAM_ID`.

Then, on every launch, `POST /api/v1/push/apple`:

```json
{ "token": "<hex>", "kind": "device", "environment": "production", "topic": "<bundle id>" }
```

- `kind: "device"` gets a notification when a phase ends. Its `category` is `focus-phase`, so the app can put _Start break_ and _Skip_ on it; both call `POST /focus/actions`.
- `kind: "activity"` is the token of a running Live Activity. The server updates it whenever the timer changes, on any device, and ends it with the session.
- `kind: "activity_start"` is the push-to-start token: a phase started on the computer then appears on the Lock Screen by itself. The attributes type is `FocusActivityAttributes`, with no attributes.
- Builds installed from Xcode use `environment: "sandbox"`. If it is wrong, the server finds out and corrects it.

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
