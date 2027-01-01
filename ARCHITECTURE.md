# Stellar: architecture

Stellar is a self-hosted, single-user planner: tasks, long-term goals, daily routines and a focus timer, drawn over a spiral galaxy that reacts to what the owner does. One Docker container (Next.js) runs on top of the owner's own Supabase. It is used as a website, as the same site installed as an app on an iPhone (the main experience), and through **Stellar Focus**, a Chrome and Firefox extension with the synced timer and site blocking.

Three pillars shaped every decision, in this order when they conflict:

1. **Speed first.** Every interaction is optimistic; nothing the user taps waits on the network. The galaxy never delays first paint, input or navigation.
2. **Clean where you touch, cosmic where you look.** Controls follow Apple's design language; the maximalism lives behind the interface and never blocks input.
3. **A galaxy that answers you.** What the owner does plays in the sky as a momentary event. The sky keeps no record: no levels, scores or counters.

This document explains every part at the level of real names. The rules for changing the code are in [CLAUDE.md](CLAUDE.md); the commands in [docs/development.md](docs/development.md).

## Contents

- [The system at a glance](#the-system-at-a-glance)
- [Repository layout](#repository-layout)
- [Data: rules in Postgres](#data-rules-in-postgres)
- [The client data layer](#the-client-data-layer)
- [The outbox](#the-outbox)
- [Realtime](#realtime)
- [The live stream](#the-live-stream)
- [Authentication](#authentication)
- [Setup, configuration and boot](#setup-configuration-and-boot)
- [The focus timer and the scheduler](#the-focus-timer-and-the-scheduler)
- [The REST API](#the-rest-api)
- [The installed app: service worker, push, iPhone](#the-installed-app-service-worker-push-iphone)
- [The iPhone app](#the-iphone-app)
- [Stellar Focus, the extension](#stellar-focus-the-extension)
- [The universe](#the-universe)
- [The interface in the light of the galaxy](#the-interface-in-the-light-of-the-galaxy)
- [Demo mode](#demo-mode)
- [Design system](#design-system)
- [Performance budgets](#performance-budgets)
- [Infrastructure and deployment](#infrastructure-and-deployment)
- [Testing and CI](#testing-and-ci)
- [Decisions](#decisions)
- [Limits and future work](#limits-and-future-work)
- [Glossary](#glossary)

## The system at a glance

```
 iPhone (installed app)   desktop browser          Chrome / Firefox
 ┌────────────────────┐   ┌──────────────────┐     ┌──────────────────────┐
 │ page + service     │   │ page + service   │     │ Stellar Focus        │
 │ worker, IndexedDB  │   │ worker           │     │ background, popup,   │
 │ cache + outbox,    │   │                  │     │ block page, DNR rules│
 │ universe worker    │   │                  │     │                      │
 └──┬──────────────┬──┘   └──┬───────────┬───┘     └───┬──────────────┬───┘
    │ passcode, session,│         │           │             │ passcode, refresh │
    │ push, setup  │         │           │             │              │
    ▼              │         ▼           │             ▼              │
 ┌──────────────────────────────────┐    │  PostgREST, RPC, Realtime  │
 │ Next.js container (one process)  │    │  with a short-lived token  │
 │  /api/v1 REST, setup,     │    │  (RLS: user_id = auth.uid) │
 │  auth, scheduler loop (2 s),     │    ▼              ▼             ▼
 │  migrations at boot, web push    │  ┌────────────────────────────────────┐
 │  /data: encrypted config, secret,│─▶│ the owner's Supabase               │
 │  lockout counters                │  │ Postgres (sp_* tables, RLS, RPCs), │
 └──────────────────────────────────┘  │ GoTrue, PostgREST, Realtime        │
                                       └────────────────────────────────────┘
```

- **The web app** (`apps/web`): Next.js App Router, React, TanStack Query, Tailwind v4. Pages are static shells with no server-rendered data, so all of them can be precached. They are drawn once, when the app is built, so nothing in them may come from the day or the hour: `useToday` gives a fixed day until the browser has taken the page over. The server side is the setup, authentication, a thin REST facade (`/api/v1`), migrations and one scheduler loop.
- **The browser** talks to Supabase **directly** (PostgREST, RPC, Realtime) with a short-lived access token; Row Level Security is the guard. Everything is optimistic: the cache changes first, and an outbox in IndexedDB sends the change.
- **Supabase** is the owner's own: Postgres holds the rules (constraints, triggers, RPC functions), GoTrue the one hidden user, Realtime the live sync.
- **Stellar Focus** (`apps/extension`) is a Manifest V3 extension (WXT) that shows the shared timer and blocks the sites of the two block lists with `declarativeNetRequest`.
- **The universe** (`packages/universe`) is a WebGL2 galaxy drawn in a worker behind the interface.

**Tech stack:** TypeScript ~6.0, Node 24 in the image (22.18+ for development), pnpm workspaces and Turborepo, Next.js (App Router, standalone output), React, TanStack Query, zod, Tailwind CSS v4, Motion, `@supabase/supabase-js` and `@supabase/ssr`, `idb-keyval`, Serwist (service worker), `@node-rs/argon2`, WXT for the extension, a hand-written WebGL2 renderer, Vitest, Playwright, Selenium with geckodriver. Supabase: Postgres 15, GoTrue, PostgREST, Realtime.

## Repository layout

Internal packages export TypeScript source (`./src/*.ts`); Next (`transpilePackages`) and Vite (WXT) compile them, so there is no per-package build.

| Path                 | What it is                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------- |
| `apps/web`           | The Next.js app: UI, service worker, setup, `/api/v1`, scheduler                                     |
| `apps/extension`     | The WXT (Manifest V3) extension for Chrome and Firefox                                               |
| `packages/shared`    | Pure logic for both apps: dates, recurrence, the timer state machine, progress, zod schemas, OpenAPI |
| `packages/db`        | SQL migrations, the embedded migration bundle and its runner, generated table types                  |
| `packages/ui-tokens` | `tokens.json` → CSS variables and the Tailwind theme; the timer ring, curves and font both apps use  |
| `packages/universe`  | The galaxy: the WebGL2 renderer, the worker, the cosmic events and their bus                         |
| `dev/`               | Local Supabase stacks                                                                                |
| `tests/`             | Every test                                                                                           |
| `scripts/`           | `check-budgets.mjs`                                                                                  |

## Data: rules in Postgres

The database decides; the TypeScript mirrors it for instant UI. Every object is prefixed `sp_` in `public`, because the owner's Supabase project may host other apps, and every table has RLS `user_id = auth.uid()`.

All tables have `user_id` (default `auth.uid()`, cascading from `auth.users`), `created_at` and `updated_at` (set by a trigger). Ordered tables use `sort_order double precision`: a reorder writes one row with the midpoint of its neighbours, and `sp_rebalance` respaces a list when a gap runs out.

| Table                                 | Holds                                                                                                |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `sp_tasks`, `sp_task_lists`           | Tasks (name, description, due date/time, list, completed) and their lists; soft delete               |
| `sp_goals`, `sp_goal_lists`           | Todo and progress goals (current/total amount, unit) in lists; soft delete                           |
| `sp_events`                           | Upcoming events: name, emoji, date, optional time; hard delete                                       |
| `sp_routines`, `sp_routine_logs`      | Routine templates and per-day results (`routine_id`, `date`); hard delete                            |
| `sp_focus_state`, `sp_focus_settings` | One row each per owner: the timer and its settings (incl. the switches of the block lists)           |
| `sp_focus_sessions`                   | One row per finished or abandoned phase                                                              |
| `sp_blocked_sites`                    | The websites of both block lists (`list`: `focus` or `nuclear`), as normalised domains; hard delete  |
| `sp_settings`                         | Time zone, week start, birthdate, lifespan, quality tier, lock timeout, the sky's switches           |
| `sp_quotes`                           | Built-in and the owner's quotes                                                                      |
| `sp_devices`, `sp_auth_events`        | Signed-in devices, each with its `star`, and the sign-in log                                         |
| `sp_api_tokens`                       | API tokens: a name, the first characters, a hash and the token's device. Only the server can read it |
| `sp_push_subscriptions`               | Web push endpoints                                                                                   |
| `sp_apple_tokens`                     | An iPhone app's tokens for Apple's push service: notifications and Live Activities                   |
| `sp_tombstones`                       | Ids of hard-deleted rows, so delta sync can report them                                              |
| `sp_applied_ops`                      | Operation ids of goal increments already applied (idempotency)                                       |
| `sp_schema_version`                   | Applied migration versions                                                                           |

### Semantics that bite

- **Tasks.** One task, several views (`task-views.ts` in TypeScript, `sp_tasks_view` in SQL), all in the owner's time zone. _Today_: no list, due today or earlier, split into Overdue and Today. _All_: no list, by due date, undated last. _Calendar_: no list, with a date. _List detail_: that list. **List tasks have no dates** (a check constraint; moving a task into a list clears them), so they never appear in Today, All or Calendar. Deleting a list soft-deletes its tasks with the same timestamp, so Undo restores exactly those.
- **Goals.** Todo progress is 0 or 1; progress goals are `min(current / total, 1)` and complete themselves when `current >= total` (a trigger). A list's progress is the mean over its goals. Increments are sent as **deltas with an operation id** (`sp_goal_increment`, recorded in `sp_applied_ops`), so offline increments from several devices add up and a replay applies once. Over 100% is display only (`goalOver`, up to 3×).
- **Routines.** Day instances are **computed, not stored** (`isScheduled` in `recurrence.ts`, `sp__scheduled` in SQL); only results are stored. **Editing rewrites history:** logs on days no longer scheduled are deleted, and a change of type or total resets the remaining logs. Deleting is a hard delete that cascades to the logs and writes tombstones. A day's completion is the mean progress of its instances; a streak counts consecutive completed scheduled days back from today, and an unfinished today doesn't break it.
- **Events.** The countdown (`countdown.ts`) counts calendar years and months, then weeks and days, then the clock; on the last day it counts real time so it reaches zero exactly.
- **Soft vs hard delete.** Tasks, goals and their lists soft-delete (`deleted_at`, purged after 30 days by the scheduler). Routines, routine logs, blocked sites, quotes and events hard-delete and leave tombstones.
- **Who changed it.** Everything the owner can change carries `changed_by`, and so does the tombstone of a row that is deleted for good: the device behind the row's last change. A trigger reads it from the caller's token (`sp__device()`: the token's session, looked up in `sp_devices`), so no client has to say it and none can say it wrongly. It is null for the server's own work.
- **The database knows nothing about the universe.** Migration 0011 dropped the old progression (a stardust ledger, eras, scoring triggers) and 0013 the last function that served the old scene. Earlier migrations still create them; they run in order and end with nothing. A device's `star` is only a small number, the lowest no other signed-in device holds; what it looks like is the clients' business.

### TypeScript ↔ SQL parity

Recurrence, streaks, the timer and site normalisation exist in both languages. The SQL is the authority; the TypeScript exists so the UI can show the answer before the server does. `packages/shared/src/fixtures.ts` holds shared cases, and `tests/db/parity.test.ts` runs the SQL against the same fixtures the unit tests run the TypeScript against, so a change to one without the other fails.

### Migrations

`packages/db/migrations/NNNN_*.sql` are **immutable and idempotent**: production has applied them, so they are never edited or reordered, and each is written to be re-run (`create … if not exists`, `create or replace`, `drop … if exists`). `pnpm --filter @stellar/db bundle` embeds them into `src/bundle.generated.ts` (a test checks it is in sync), so the standalone server reads no files. They run on **every boot** (see [Setup](#setup-configuration-and-boot)), over whichever route the instance has.

## The client data layer

`apps/web/lib/client/data/*` is the only code that reads or writes data in the browser.

- **One query per table.** Each table is one TanStack Query entry holding an array of rows. Every view (Today, a list, a routine's week) is a pure function from `packages/shared` over those arrays, so switching views never fetches.
- **Persisted cache.** The query cache is persisted to IndexedDB, so a cold start renders the last known data at once, then refreshes. A refresh that fails takes nothing away: what is known is saved again, however long the server stays away.
- **Mutations are optimistic.** A mutation updates the cache, emits its cosmic event, and enqueues an operation in the outbox. It returns at once; the outbox handles success, failure and rollback.

## The outbox

`apps/web/lib/client/outbox.ts`. It is how "nothing the user taps waits on the network" survives bad networks, reloads, several tabs and several devices.

**Operations** are typed: `insert`, `update`, `update_singleton` (settings rows), `delete`, `log` (a routine's day, through `sp_routine_log_set`), `timer` (through `sp_timer_replay`, with the version it expects and when it was pressed), and `rpc` (with the rows it touches, and optionally which argument receives the operation's id). Each queued item has an id, the **server-corrected** time of the user's action (`serverNow()`), and a sequence number made of that time, which never goes back, whatever the clock is set to meanwhile.

**Storage and tabs.** Every operation is its own key (`op:<id>`) in an IndexedDB store, so tabs never overwrite each other's queue. A Web Lock (`stellar-outbox-flush`, `ifAvailable`) lets one tab send at a time; the others re-check every 1.5 s in case that tab closes. A `BroadcastChannel` tells the sending tab about new operations and tells every tab how each one ended, so each settles its own copy of the cache. An older single-array format is migrated on load.

**Sending** (`run()`): strictly in order, oldest first, stopping at the first failure that can heal.

- _Inserts_ are `upsert … ignoreDuplicates` on the client-made id: a replay is harmless.
- _Updates_ are guarded with `updated_at <= <the version that was edited>`, and the settings of the planner and the timer with them. Undo is not (`always`): it is meant as it is pressed. No row back means that the row changed elsewhere meanwhile, and the two are put together **column by column** (`merge()`): what only one side changed is taken from that side; of ticks, dates and numbers the later one stands; of words the later ones stand and the others are kept (see [What is kept](#what-is-kept)). Once one of our own operations on a row has landed, the ones queued behind it are marked `chained` and skip the guard: our write moved `updated_at`, and what we queued after it is still our newest intent. The mark and the landed operation's removal are one IndexedDB transaction, because the app can be closed between any two. If the row already says what the edit wanted, the edit itself landed, and the app was closed before it heard back.
- _A routine's day_ that waited more than 15 s says when it was written (`p_at`), and doesn't go over what was written elsewhere after that.
- _Presses of the timer_ that wait go in one call: sent one by one, the server's scheduler would end a phase between two of them that was paused long ago. If another device has used the timer meanwhile, that one counts, and the page says so.
- _Ticks_ take the time along when they were made (`completed_at`), within the last 30 days: ticked before midnight with no signal, a task was done that day.
- _RPCs with an operation id_ (goal increments) are idempotent on the server. A database that hasn't run that migration yet answers `PGRST202`, and the call is retried without the id.

**Failures** are sorted by `classifyFailure()`:

| Class      | Examples                                                                     | What happens                                                                                                                                          |
| ---------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `network`  | offline, fetch failed, timeouts, 408/425/429, 502–504                        | stop, say that there is no signal or no answer, and try again: at once when the signal is back or the app is opened, else after 1 s, doubling to 30 s |
| `auth`     | 401, expired JWT                                                             | refresh the session once and retry; never drop a change over auth                                                                                     |
| `server`   | 5xx with a connection-level Postgres code (PGRST000–003, classes 08, 53, 57) | retry, up to 8 attempts for that operation                                                                                                            |
| `gone`     | `P0002`, `PGRST116`                                                          | settle as a conflict (reload quietly)                                                                                                                 |
| `rejected` | anything the database refuses (a constraint, a failed statement)             | keep it on the device, reload the collection, say so with _Look_                                                                                      |

A refused operation leaves the queue rather than being retried, so one bad operation can never hold up the queue behind it. Connectivity events (`online`, `offline`, visibility) restart sending.

### What is kept

Nothing the owner wrote is thrown away in silence. `lib/client/kept.ts` stores, beside the outbox, the changes the server refused (with its reason) and the words that were changed on two devices at once. A message says so, and _Look_ opens _Kept here_ in Settings, which is there only while something is kept: a refused change is tried again or let go, kept words are taken after all or let go.

### No signal

`net.ts` is the one place that knows whether there is signal and whether the server answers, which are two things: with no signal the app says so once and then keeps a small sign with how much waits (_No signal, 2 waiting_); a server that is silent while there is signal has words of its own. `lib/client/messages.ts` has all of these words; `components/shell/messages.tsx` shows them, one at a time, in a box above the bar: 4 seconds, 6 with _Undo_ and a line that runs out. Several things that can be undone wait for one another, three at most.

## Realtime

`apps/web/lib/client/realtime.ts` opens **one** authenticated channel, `sp:<userId>`, subscribed to Postgres changes on the tables in `REALTIME_TABLES` (the timer, its settings, blocked sites, tasks, goals, routines, logs, events, settings, quotes) filtered to the owner, plus Presence, which says which devices are here (their stars are lit). A device with an API token is there by way of the server (see [The live stream](#the-live-stream)).

- **Which device did it.** Every row carries `changed_by`. A change by another device goes through `lib/client/light/remote.ts`: it plays in the sky out of that device's star (as what it means, a task done or a goal moved on, or else as `changed`, at most two a second), and if its row is on the screen a light falls onto it first and the row changes as it lands.

- **What is read or written stays where it is** (`steady.ts`, `components/light/slide.tsx`): when a change from elsewhere puts rows in above what is on the screen, the page keeps its place, and if somebody is in the middle of it a message says that there is more, with _Show_.
- **Out of sight** the channel is let go after 30 s. Back, the app asks for what it missed (`catchUp()`), as it does every 30 s while it is open, in case Realtime has lost something.
- **Echo suppression.** A change to a row with a pending outbox operation (`hasPending("<table>:<id>")`) is ignored: the cache already shows our intent, and the server's echo of an older state would flicker.
- Hard-delete tables have an unfiltered `DELETE` listener, because a deleted row's filter column isn't in the payload.
- Supabase Realtime throttles database changes per instance (100 a second by default). After a large burst (an import) it may drop changes for up to a minute; other devices catch up at their next refetch (return to the app, reload).

## The live stream

An app of the owner's own knows this server's address and an API token, and nothing of Supabase. `GET /api/v1/live` (`lib/server/live.ts`) is how it hears of changes at once: server-sent events that say no more than the newest cursor of `/sync`, which the app then pulls from. `ready` when the server is listening, `change` when anything a sync answers with has changed, a comment every 20 s. The order in which an app uses it is in [docs/iphone-app.md](docs/iphone-app.md).

- **One subscription, however many listen** (`live-upstream.ts`): opened for the first, closed after the last, with the owner's own token, which is renewed before it runs out. It counts as open when Realtime says that its database listener is, not when the channel has joined. Lost, it is opened again after 1 s, doubling to 30 s, and whatever was missed counts as a change.
- **Realtime is a hint, the database is the truth.** Realtime drops changes under load, and focus sessions and devices are not in its publication. So every hint, and every 3 s while somebody listens, asks `sp_live()`: the clock and a mark, which is another one whenever a row, a tombstone or a device's name or star is. The same mark is no event, so a stream says nothing when nothing has changed.
- **Who is here.** The subscription is the web app's own channel, with its Presence: the server says there which tokens' devices have a stream open, so their stars are lit, and hears which browsers are open. Both together are `online` in `/sync` and `/devices`, and part of the mark. When nobody listens the server is not in the channel and `online` is null.
- **Together.** Changes within 50 ms are one event, and a burst that does not end gives one at least every 400 ms.
- **Who may listen** is asked again every 30 s; stopping a token ends its streams at once. A server holds 20 streams. They end when the app goes or the server stops, so a deployment never waits for one.
- **Nothing on the way may hold it back**: `Cache-Control: no-cache, no-transform` (no compression, by Next or a proxy) and `X-Accel-Buffering: no`.

The web app does not use it: it talks to Realtime itself, which carries the rows.

## Authentication

There are no accounts: one owner, one passcode.

- **The hidden owner.** Setup creates one Supabase user, `owner@stellar.local`, with a random password kept only in the encrypted config. Nobody ever types it.
- **Signing in with the passcode.** `POST /api/v1/auth/passcode` checks the passcode (argon2id, 19 MiB, 2 passes: OWASP's recommendation) and then signs the hidden owner in with the stored password. How many digits it has is kept beside its hash and is public (`passcode_length` in `GET /api/v1/instance`), so every passcode screen sends it on its last digit; it is as much as a phone's lock screen shows, and guesses are limited by the lockout below.
- **Where tokens live.** For the web app and the installed app, the refresh token lives only in httpOnly cookies (`sp-auth`, through `@supabase/ssr`). The page asks `GET /api/v1/auth/session` for a short-lived access token and keeps it in memory, so page scripts never hold the long-lived credential, yet the browser still talks to Supabase directly. The extension and API clients get both tokens in the response body and refresh through the API.
- **What ends a session.** Only the auth server's own word that it is over (`sessionIsOver()` in `lib/server/supabase.ts`). A device that was signed out from elsewhere keeps what it has: everything can still be read, new changes wait, a message offers to sign in, and signing in sends them. Only signing out on the device itself clears it, at once and without a signal too; the server is then told as soon as there is one (`sign-out.ts`, `sp-left`). While Supabase restarts, reaches a rate limit or is answered for by its gateway, `/api/v1/auth/session` and `/auth/refresh` say 502 and leave the cookies alone; the app then goes on as it does offline and asks again. `@supabase/ssr` would clear them for any refusal, so the cookies it writes are held back until the reason is known. A lost answer ends nothing: the auth server (checked with GoTrue v2.198.0) takes a refresh token that is one behind however late, and the browser is only ever one behind, because nothing but its own cookie is ever spent.
- **The lock** (`lib/client/lock.ts`, `components/shell/app-lock.tsx`) is off until it is switched on, and asks at once, or after 1 minute, 5 minutes or 1 hour out of sight. The device checks the passcode itself, against an argon2id verifier of its own made in a worker (`workers/lock.worker.ts`), so it opens with no signal; its wrong tries are counted on the device by the server's rule. A script before the first paint (`LOCK_SCRIPT`) keeps what is behind it from being seen even for a frame. It is a screen, and no encryption. A passcode changed elsewhere is asked for once at the server.
- **Passkeys** (`lib/server/passkeys.ts` with `@simplewebauthn/server`; the page's side by hand in `lib/client/passkey.ts`) are another way in beside the passcode, never the only one. One belongs to the address it was made at, so there is a list for each. A passkey is not held up by the passcode's lockout.
- **The passcode's page** has no words: the galaxy, the dots and the keypad (`components/auth/`). The last digit sends it.
- **Lockout.** Five wrong passcodes lock sign-in **globally** for 30 s; every further failure doubles it, up to an hour; a day without failures resets the count. It is persisted in `/data/lockout.json`, so a restart doesn't reset it. It is global, not per IP, because there is one owner: guesses from anywhere count together. Passcode checks are queued one at a time in the process, so guesses sent in parallel can't all be checked before any of them counts. A per-IP in-memory rate limiter also covers the auth and setup endpoints.
- **Devices.** Each sign-in records a row in `sp_devices` with the GoTrue session id, and `sp_auth_events` logs every success, failure, lock, sign-out and revoke with the device kind and IP. "Sign out everywhere" ends every GoTrue session. Revoking **one** device deletes its row from `auth.sessions`, which needs the Postgres connection string.
- **Every way out has an order** (`lib/server/leaving.ts`, `revokeToken`): first what is sent to the device goes (`sp_push_subscriptions`, `sp_apple_tokens`), then the device leaves the list, and last goes what lets it in, its token or its session. Whoever asks may be using that, and could not ask again without it. (Where one device's session is ended by SQL it goes first: without a way to do that, nothing is touched.) A step counts only when Supabase itself says that it is done; until then the answer is `upstream_error`, and the same request sent again does the rest. Choosing a passcode after `RESET_PASSCODE` goes by the same order, and there is no new passcode before it is through. `tests/unit/web/server/false-answers.test.ts` has each step fail in each way.
- **API tokens** (`lib/server/api-tokens.ts`, Settings → API tokens), for an iPhone app, a Shortcut, a script or another program. A token begins `sp_`, is 256 random bits, is shown once and kept in `sp_api_tokens` as its SHA-256, which only the service role can read. It does not expire; stopping it deletes the row, and the next request is refused. `authenticate()` refuses a token unless the route says `tokens: true`, as `guard()` does, so a new route is closed to tokens until somebody opens it: they reach the planner's contents, the live stream, and a device and push tokens of their own, never signing in, the passcode, other devices, the connection or tokens themselves, unless the passcode comes with it (next line). The caller then acts through a session of the owner that the server holds in memory, so RLS applies as to everyone.
- **A token with the passcode** (`proven()` in `lib/server/auth.ts`; the routes with `proof` in `packages/shared/src/openapi.ts`). An app does what Settings does by sending the passcode in the body of the very request, `proof: { passcode }`: never in an address or a header, which proxies write down. It is taken out of the body before a route reads it, counted with everybody's wrong tries, and kept nowhere. The token is looked at first, so a stopped one learns nothing about a passcode. Its refusals are words of their own (`needs_proof`, `wrong_passcode`, `wait`), because a 401 tells an app that its token is dead. A GET has no body, so the lists a token may not read have a `POST …/read`. Changing the passcode changes a hash in the config and nothing at Supabase, whichever way it is asked for. What only means something in a browser stays a session's (`session` in the description). `tests/e2e/proof.spec.ts` goes through all of them.
- **A token's device.** `POST /api/v1/devices` makes a token a device, with a star. The server then keeps a session for that device alone, so `changed_by` works as it does for everybody and the phone's changes fall as light from its star. A token that never asked (a Shortcut) has none: its changes have `changed_by: null`. The device goes with its token and the token with its device, and Apple push tokens go with both. "Sign out everywhere" ends sessions, not tokens: the server signs the device in again on its next request. `tests/e2e/tokens.spec.ts` asks every operation of the description with a token.
- **Navigation.** `proxy.ts` (Next's middleware) checks only that a session cookie exists, so navigation never waits on the network. Unconfigured instances send every page to `/setup`; configured ones without a session to `/lock`. The API accepts tokens for the owner's user id only.
- `RESET_PASSCODE=1` clears the passcode on every boot while set, and re-keys the hidden owner, which signs out every device.

## Setup, configuration and boot

**Configuration** lives in `config.json` in the data directory (`/data` in the container, `STELLAR_DATA_DIR` to override, `apps/web/.data` in development). It is an AES-256-GCM envelope `{ v, alg, salt, iv, tag, data }` whose key is derived from `APP_SECRET` with HKDF-SHA256 (a fresh 16-byte salt and 12-byte IV on every write). `APP_SECRET` comes from the environment (at least 16 characters) or, if unset, is generated once (48 random bytes) into `/data/secret` with mode 0600. Environment variables override stored values (`lib/server/config.ts`), so the same image can be configured by setup, by the environment, or both. A config that can't be decrypted (a different `APP_SECRET`) is explained by the setup page, not crashed on.

**Setup** (`components/setup`, `app/api/setup/*`, `lib/server/setup.ts`) is three pages: where it lives (the Supabase address and the two keys, and the Postgres connection string if the tables can't be made without it), a passcode, and what the app wants to know. Each field is checked as it is left (`/api/setup/check`), _Connect_ ticks off what it reached, and what was typed survives _Back_. Whoever comes later goes on where setup was left. Until there is a passcode the setup routes are open to whoever opens the page first; after that they want the owner's session or token.

**Boot** (`instrumentation.ts` → `lib/server/boot.ts`), once per process, never throwing:

1. Applies `RESET_PASSCODE`.
2. Migrates the schema **beside** the server starting, not before it, so a slow database can't hold up the health check. It uses the Postgres connection string if configured, otherwise the instance's pg-meta endpoint with the service role key, and retries at 5 s, 15 s, 30 s, 1 min and 5 min.
3. Starts the scheduler loop, which itself waits until the app is configured.

## The focus timer and the scheduler

**The state machine** is `packages/shared/src/timer.ts`, mirrored line for line by `sp__timer_apply` in SQL. Status `idle | running | paused | awaiting` (a phase ended and auto-start is off); phase `focus | short_break | long_break`; actions `start | pause | resume | skip | end | advance`. After `rounds_before_long` focus rounds comes a long break, and the cycle restarts at round 1.

- **The timer never ticks.** Remaining time is derived from `phase_ends_at` (running) or `paused_remaining_ms` (paused). `phase_total_ms` fixes a phase's length when it starts, so changing the settings mid-phase doesn't move it.
- **Versioned writes.** `sp_timer_replay([{action, version, at}])`, and `sp_timer_action(action, expected_version, at)` for one, are the only writers of `sp_focus_state` and `sp_focus_sessions` (both select-only for the owner). It locks the owner's row (`for update`), checks the version, applies the transition and increments the version. A stale write returns `version_conflict`, so several devices advancing at once is harmless: exactly one wins. A press more than 5 s old counts from when it was; a phase that the scheduler ended although it had been paused, skipped or left before that is taken back.
- **Clients act first.** The client applies the action to its cache, emits its cosmic event, sends the operation, and reconciles with the server's answer.
- **Advancing.** The server scheduler is the authoritative advancer; clients also send a fallback `advance` when a phase they display runs out. An advancer at most 10 s late (`ADVANCE_GRACE_MS`) starts the next phase exactly at the boundary, so a slow tick doesn't shorten or stretch the next phase.
- **Blocking rule.** There are two lists of websites, each with a switch in `sp_focus_settings`. The **nuclear list** is blocked all the time. The **focus list** is blocked iff `phase = 'focus'` and the status is `running` or `paused`. **Blocks stay on while a focus phase is paused**; breaks, `awaiting` and `idle` unblock. There is no bypass. `sp__blocking` answers with both (`patterns` for focus, `always`); its `lists` is only for a Stellar Focus from before 1.5. Stellar Focus never blocks the planner's own host, also when a pattern covers it: that is where a site is taken off again.

**The scheduler** (`lib/server/scheduler.ts`) is one `setInterval` every 2 s in the server process, guarded against overlapping a slow tick. Each tick calls `sp_scheduler_tick()`, which advances every due timer and returns each completed phase exactly once; for each, the server sends one web push ("Focus done, take a short break"). Once a day it calls `sp_purge_deleted()` to purge soft-deleted rows older than 30 days. Errors are logged once, not every 2 s.

## The REST API

`apps/web/app/api/v1` is a thin REST facade over the same tables and RPCs, for integrations and the extension. It forwards the caller's bearer token, so RLS applies exactly as in the browser (for an API token, the server's own session of the owner: see [Authentication](#authentication)).

- `lib/server/resource.ts`: delta sync (`updated_since` plus `deleted_ids` from tombstones), idempotent create (client ids), update, delete and reorder for each resource. Lists are read to their end in pages, because PostgREST cuts an answer at 1,000 rows without saying so. Deleted rows are purged after 30 days, so a cursor older than 29 days gets every live row again, marked `reset: true`.
- `lib/server/asked.ts` is the `fetch` of every Supabase client on the server. A gateway that is starting answers in Supabase's place, with a `404` and a list, or a `200` and nothing, which supabase-js takes for "no rows, and all is well". There it becomes a 502, and so an `upstream_error`, which an app tries again; a `404` would be final. An empty list of the database's own (`200`, `[]`) stays one. What begins like an answer and is not one is told by its ids (`rows.ts`, `same()` in `resource.ts`).
- `GET /api/v1/sync` (`sp_sync` in SQL) is the same for everything at once: settings, timer, devices and every table, in one consistent answer. It is what an app with its own store should call.
- `GET /api/v1/live` says when to ask again (see [The live stream](#the-live-stream)).
- `POST /goals/{id}/increment` takes an `op_id`, so a step that is sent twice counts once.
- `lib/server/http.ts`: the error envelope `{ error: { code, message } }`, a word to act on and a sentence to show (`explain.ts` makes one of what a schema refuses), `Retry-After` on 429 and 503, CORS, rate limits. An address that is none answers in the same way. Postgres errors map to 400/403/404/409.
- `GET /api/v1/openapi.json` describes every route under `/api`, setup and health included, and is built by `packages/shared/src/openapi.ts` from the zod schemas; a unit test fails on a route missing from it.
- `GET /api/v1/instance` lets the extension discover an instance; `/api/health` answers 200 whenever the server can answer, even before setup, with `configured` and whether the scheduler runs.

## The installed app: service worker, push, iPhone

**The service worker** (`apps/web/sw/sw.ts`, Serwist, built by `scripts/build-sw.mjs` after `next build`):

- Precaches the app shell (every hashed JS and CSS file, fonts, icons).
- Serves pages stale-while-revalidate, so a cached open is instant and the app starts offline; any route falls back to the cached shell. Pages are static shells, and list detail is a query parameter (`/tasks?list=…`), so every page is precacheable.
- When a page is answered with a redirect (the passcode screen, or a sign-in in front of the instance whose session ran out), the next opening asks the network first, so that the owner gets to sign in and the installed app to its update. Without a network the cached shell still opens.
- **Never caches API or Supabase responses.** Data lives in the persisted query cache and the outbox; signing out deletes both.
- **A new version never loads by itself.** The app compares the name of the build it runs with the server's (`build` in `/api/health`) when it opens, comes back to the screen, hears from Realtime again, and every 30 s while it stays in front, and says so with _Reload_ (`components/shell/service-worker.tsx`).
- On activating a new version it drops the cached page shells, because they point at script files the new precache just removed.
- Shows push notifications and focuses or opens the app when one is tapped.

**Web push**: the device subscribes (`sp_push_subscriptions`), and the server sends with VAPID from the scheduler. On iPhone, push works only from the Home Screen app, permission is asked only from a button tap, and every push must show a notification.

**One size, and upright** (`globals.css`, `tests/e2e/upright.spec.ts`): no finger zooms the page, and a phone on its side is asked to be turned, as [Apps for one person](https://github.com/prabhask5/standards/blob/main/docs/one-person-apps.md) has it. The galaxy's own pinch moves its camera, not the page. Meanwhile nothing reaches the page under it (`lib/upright-script.ts`): the keyboard goes, and no key and no tap arrives, and no field keeps the cursor, so neither the passcode, nor a shortcut, nor an undo. The page does not hear that the cursor was taken out, so nothing half written is saved or closed by it; turned back, the cursor is where it was. A journey of the demo waits.

**The first frames from the Home Screen** (`lib/launch-script.ts`): iOS (27.2) takes its launch picture away as soon as a page has something in it, about 90 ms before that is shown, and shows black meanwhile. So the page is the picture's sky alone for three frames, and then comes up out of it.

**iPhone rules**: safe areas only through `env(safe-area-inset-*)` (`--sat/--sar/--sab/--sal`), nothing to read within `--edge` below the status bar (from version 26 on, iOS blurs the top of an installed app, a little further than the status bar; `--page-top` and `--bar-h` count it in, and `sp-insets-installed` shows it in tests), `dvh`/`svh` instead of `100vh`, inputs at least 16 px (or Safari zooms), the install hint only in iOS Safari outside the installed app, no field that hides its own letters (iOS asks to save it as a password, over the whole app), haptics through the native switch trick on iOS and `navigator.vibrate` elsewhere (`lib/client/haptics.ts`).

**Apple push**, for an iPhone app (`lib/server/apple-push.ts`): HTTP/2 to Apple, signed with the owner's own key, which comes from `PUT /api/v1/push/apple/key` (stored in the encrypted config) or from `APPLE_PUSH_KEY`, `APPLE_PUSH_KEY_ID` and `APPLE_TEAM_ID`. The app registers its tokens with `POST /api/v1/push/apple`, for its own device. `notify()` sends the same message to browsers and iPhones. A Live Activity follows the timer whichever device moves it: while an activity token is registered, each scheduler tick compares the timer's version and sends what changed. Tokens Apple no longer knows are removed, and one registered for the wrong environment is moved to the other. What an iPhone app needs from the API is written down in [docs/iphone-app.md](docs/iphone-app.md).

## The iPhone app

`ios/` is a whole client of the same server, in Swift and Metal with no third-party code. An address and an API token are all it is given ([docs/iphone-app.md](docs/iphone-app.md) is how it uses the API). [standards](https://github.com/prabhask5/standards/blob/main/docs/iphone.md) makes its Xcode project, tests it on GitHub's Macs, signs and delivers it; `[iphone]` in `tests/ci.toml` is all there is to say of that.

- **`ios/Core`** has no screen and is tested on Linux. `Planner` is what the pages see: its `contents` are what the server said, and over them what was done here, field by field. A deed changes them at once, goes into a file on the phone and then into a queue that is sent in order. The file, the queue, the live stream and every request are standards' module `Wire`. The rules (recurrence, streaks, the timer, what counts as a website) are the third copy of those in `packages/shared` and SQL, and are held to it by answers recorded from the web app's own code (`ios/Tests/Core/golden.mjs`).
- **What happens in the sky follows from the contents.** `Contents.sky(to:)` compares before and after and says what the sky plays, whoever did it and wherever, so no press has to remember it. `Heavens` (`ios/App/Frame`) is the one place that hands it on.
- **`ios/App/Motion`** draws the sky in Metal as a function of the time: the galaxy, the day's planets, the eclipse and the collision, with the numbers of the web's engine. It stops when nothing moves or nobody looks.
- **Two windows.** Pages and sheets are in one. Over it lies another that takes touches only where something of it is: the lock, a question, the planner's passcode, and what comes out of the Dynamic Island. So they are above every sheet, and a sheet that was open under the lock is there again as it was.
- **The lock is the phone's own**: a slow salted hash in the keychain of this device. It touches no connection, and where the keychain does not answer the app stays shut.
- **What a token may not ask alone** is sent with the planner's passcode (`proof`), typed each time and kept nowhere. An older server is told apart by `/instance`, and the app says so.
- **Outside the app**: widgets, controls and the Live Activity read a small copy (`Glance`) in the shared keychain, and what is pressed there goes straight to the server (`Errand`). The Live Activity's type, `FocusActivityAttributes`, and its fields are what the server sends and can't change.
- **Every screen and state is a step** (`ios/App/Demo/steps.json`) on an invented planner. None of it is in what is installed.

## Stellar Focus, the extension

`apps/extension` (WXT, Manifest V3). Entrypoints: `background.ts`, `popup/`, `blocked/` (the block page); logic in `lib/`: `background.ts` (the sync loop), `client.ts` (supabase-js with a `storage.local` adapter), `rules.ts` (the rule builder), `blocking.ts` (the block decision), `icon.ts` (the toolbar icon), `sky.tsx` (the galaxy behind the block page), `face.tsx` (the timer), `storage.ts`, `api.ts` (instance discovery and passcode sign-in). The ring, its controls and the passcode keys are the app's own (`@stellar/ui-tokens/ring`, `css/eclipse.css`).

- **Connect**: instance URL → `GET /api/v1/instance` → passcode → `POST /api/v1/auth/passcode` with `kind: "extension"`, which returns tokens.
- **No state in memory**, because a Manifest V3 background can be stopped at any moment: connection, session and the last snapshot are in `storage.local`. It re-syncs on install, browser start, a 30-second alarm, `online`, popup or block-page open and every Realtime event, reading everything in one call (`sp_focus_get`).
- **Blocking** uses dynamic `declarativeNetRequest` redirect rules, one per blocked domain. `domainRegex()` matches a top-level navigation to the domain or any subdomain, over http or https, including the fully qualified form with a trailing dot (`youtube.com.`), and `regexSubstitution` carries the original URL to the block page, which opens it by itself once it is no longer blocked. `decide()` puts the two lists together: what is on the nuclear one has no end. Chrome allows 1,000 regex rules, so past 900 domains, or for a domain whose regex the browser refuses, a plain `urlFilter` rule is used instead. An update replaces all rules at once (all-or-nothing), so one refused rule falls back rather than leaving nothing blocked. Tabs already open on a blocked site are redirected.
- **Offline**: a running focus phase blocks until its cached end time, and an alarm lifts the block exactly then; a paused one blocks until a state change arrives. The nuclear list stays blocked. A session that is really gone (not merely offline) clears the cached timer and the focus list; the nuclear list stays until the owner signs in again or disconnects the browser (`signedOut()`).
- **The toolbar icon** is drawn (`OffscreenCanvas` → `action.setIcon`): a planet when ready, a gold ring that empties with the focus phase, the same ring in lilac for a break, an empty orbit when not connected. No number; the minutes are in its title. It is redrawn on every sync, so at least every 30 seconds.
- **The block page** has no way through. It loads the planner's engine (`universe-worker.js`, the same file, in the extension's own package) after its first paint and puts the galaxy's core behind the ring. For a site on the nuclear list, which has no end to count to, a black hole stands in the timer's place (CSS only: its gas is painted once and turned), and draws itself in when the site is taken off. When it sees the block lift, the light bursts past the edge and, 2.8 s later and only while somebody is looking, it goes back to the page that was wanted. One page is opened by itself at most once in 15 s, so a rule that is still in place cannot make a loop.
- **Firefox**: add-on id `stellar-focus@stellar.local`, minimum version 140, `data_collection_permissions: authenticationInfo`. Host permissions are optional there, so the popup asks for them on connect. `wxt zip` also builds the sources archive Mozilla's reviewers need.
- The web build copies both zips into `apps/web/public/extension/`, so every instance serves its own extension.

## The universe

A spiral galaxy drawn behind the interface, with momentary events for what the owner does. Around it are other galaxies, two satellites with their streams, a neighbour that falls in when a goal is reached, the cosmic web from far out, and one small star for each of the owner's devices. It shows nothing about the owner's data and stores nothing. **Priority, always: interaction latency, then frame rate and battery, then richness.**

### Engine and threads

- **One custom WebGL2 renderer, no three.js.** `renderer/engine.ts` owns the GL context and the frame loop and is driven only by messages (`protocol.ts`). `host.ts` on the main thread creates the one canvas and forwards size, page, quality, focus, events with their screen origins, pointer input, visibility and reduced motion.
- **Worker first.** The engine runs in a worker on the canvas's `OffscreenCanvas` wherever a worker can draw WebGL2 (Chrome 80, Firefox 114, Safari 17); otherwise the same engine runs on the main thread behind the same messages. The host asks the worker to _try_ before transferring the canvas, because a transfer can't be undone, and it never reads the user agent. Only an answer sends the engine to the main thread. A worker that says nothing is waiting for a busy graphics chip, and the main thread would hang on the same chip and the app with it; so the starfield stays until the worker speaks.
- **Built outside Next.** The worker is bundled by esbuild (`packages/universe/scripts/build-worker.mjs`) into `public/universe-worker.js` of the app and of the extension. There is one copy of the engine: where the main thread has to draw, the page loads this same file with a script tag and takes the engine from it. Turbopack passes a worker its chunk list in the URL fragment, and WebKit gives a worker its URL without one, so a Next-bundled worker would silently never start in Safari.
- **Lazy.** A server-rendered CSS starfield (`components/sky`) is the first paint. `UniverseHost` (mounted once in the root layout) imports `@stellar/universe/react` from an idle callback once signed in; the canvas fades in over the starfield (400 ms) after its first galaxy frame. Without WebGL2 the starfield stays. `bus.ts` and `state.ts` are the only universe modules in initial JavaScript, and they import nothing.
- **Zero per-frame allocations.** The frame loop and every effect program write only into arrays that exist before the first frame.

### The galaxy and the picture

- **Generated once** from a fixed seed into typed arrays (`renderer/galaxy.ts`): an exponential disk, two major and two minor log-spiral arms (pitch 13°), a bar and bulge, young blue stars and pink star-forming knots on the arms, dust on each arm's trailing edge, an unresolved-starlight haze and a far sky. Every point stores its orbit and the **vertex shader moves it**, so the CPU never touches a star after upload. Arms, knots and dust turn rigidly at one pattern speed (the spiral never winds up); only the bulge and field stars turn differentially.
- **Picture** (`renderer/shaders.ts`): a half-float scene target (8-bit fallback), additive light with multiplicative dust, bloom (half → quarter downsample, separable blur), an analytic core glow, ACES tone mapping, vignette and dither.
- **Anti-flicker rules**: a point smaller than a minimum size is drawn at that size with its light scaled down by area; no twinkle; the first bloom downsample averages 4×4 pixels; point sizes are clamped to the device's maximum.
- **Modes** (`modes.ts`): _Home_ is explorable (drag to orbit with inertia, pinch or scroll to zoom, double tap to reset, a slow orbit after 4 s idle); _Focus_ has a closer, lower framing with the core below the timer; every other page shows the galaxy wide and dimmer behind content, still turning. Between pages the camera eases, and behind a page that scrolls the galaxy rises with it (`scrollShare`): all the way on Focus, where it stays around the timer. A hidden tab draws nothing.
- **Reduced motion**: the sky is still on every page. The galaxy is drawn once and no frame is requested while idle; an event wakes it for a soft glow of at most 400 ms (the cached galaxy plus the glow; the stars aren't redrawn).

- **As many frames as it needs** (`pace()` in `engine.ts`): at most about 60 a second, also on a 120 Hz screen, and about 30 when the galaxy only turns. Anything the page says to it brings the full rate back for a moment.

### Around the galaxy

- `renderer/surroundings.ts` generates it once from fixed seeds. The neighbour stands beside ours until a goal is reached.
- `renderer/collision.ts` and `renderer/tide.ts` are what happens then, and it is a simulation. Each galaxy is a halo of matter that pulls (`HALO`; the other has half the mass of ours); the two cores fall around each other, and what each drags along brakes it, so the orbit shrinks: a first pass at 2.5 s, a swing back out, a second pass, and the merger at 6.4 s (`MERGE_S`) with its flash, shock waves and shell of gas. Every star has a place and a speed and falls in both pulls at once: a vertex shader works out its next step and writes it into a buffer (transform feedback), so the CPU touches no star. The tails, the bridge and the shells are drawn by nobody. Each disk is simulated around its own core, which gives the tides by itself. The stars' time begins slowly, so that the spiral is still one when the other arrives, and is cut into steps of 11 ms at most, whatever the frame rate. From 7.8 s on (`LANDS_S`) the stars are let go of and come down on their orbits in the spiral, each from where it is and with the speed it has. It needs 48 bytes a star (9 MB at Balanced), kept only while it lasts.
- `renderer/devices.ts`: each device is a star on a wide circle; its colour and place come from `sp_devices.star`, so they are the same on every device. The star of the device something is done on flares, also this one's own (`act()`). Online ones are lit, the others dim. No names in the sky.
- `renderer/waves.ts`: up to four waves of light cross the disk at once.
- Home looks out over three reaches (_Galaxy_, _Neighbours_, _Everything_); pinching or scrolling out does the same.
- The engine tells the page where the galaxy's core and the device stars are on the screen (`place`), which is all the interface needs to be lit by them.

### Quality

`renderer/quality.ts`: a tier sets star count, pixel budget and bloom only — High 190k stars / 2.4 MP / bloom, Balanced 110k / 1.4 MP / bloom, Low 60k / 0.9 MP / none. _Auto_ reads the GPU string, memory, cores, data saver and battery, then judges the first 120 live frames. A step down is remembered for a week and **never applied mid-view**, only at the next navigation under a cross-fade. Software rendering, data saver, and a device that manages under about 12 frames a second get Low and a still sky. A tier chosen in Settings is kept, also there, but after each slow frame the engine rests for as long as the frame took (`restAfter`): drawn flat out in software, a galaxy takes the processor from the interface.

### Events

The app calls `emitCosmic()` (`bus.ts`); events emitted before the host loads are replayed. Each type is one spec (duration, origin, target, particle program) in `renderer/effects.ts`, and all particles come from one pool of 6,000. The target is a real star on a major arm picked by **hashing the item's id**, so the same item always lands in the same place.

| Event                  | Trigger                               | Effect                                                                                     |
| ---------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------ |
| `task_created`         | quick add, create, Undo of a delete   | a star is born on an arm: motes fall together, a pop, a ring                               |
| `task_completed`       | checkbox, swipe, Today card           | its star goes supernova; a wave crosses the disk                                           |
| `task_uncompleted`     | uncheck, Undo                         | the light is taken back                                                                    |
| `task_deleted`         | delete                                | the star is swallowed                                                                      |
| `tasks_cleared`        | the last open task of the day is done | both arms light up from the core outward                                                   |
| `overdue_postponed`    | "Move all to today"                   | a comet across the disk, its tail longer with the count                                    |
| `goal_progress`        | stepper, increment                    | light runs along an arm, as far as the step was large                                      |
| `goal_completed`       | a goal reaches 100% or is checked     | the neighbour galaxy collides with ours and they become one; the page steps aside to watch |
| `routine_checked`      | a routine's day is done               | a small shooting star                                                                      |
| `routine_day_complete` | the day's routines reach 100%         | a meteor shower (in place of `routine_checked`)                                            |
| `event_arrived`        | a date counted down to is here        | a satellite falls into the core                                                            |
| `focus_started`        | a focus phase begins (any device)     | the camera pushes in, the core brightens, a ring wave                                      |
| `focus_paused`         | the timer is paused (any device)      | the light draws back into the core                                                         |
| `focus_resumed`        | it goes on (any device)               | and is let out again as a ring                                                             |
| `focus_break`          | a break begins (any device)           | the core relaxes, a faint ring settles inwards                                             |
| `focus_completed`      | a focus phase runs out (any device)   | a core flare, a particle shell and a big ring                                              |
| `focus_ended`          | the session is stopped (any device)   | what was gathered drifts out as embers                                                     |
| `changed`              | anything else the owner does          | a star on an arm glints and rings once                                                     |
| `device_joined`        | a device not seen before connects     | its star falls in from far out                                                             |

- **Coalescing**: the same type again starts 120 ms after the one before; at most six of a type at once; a burst of more than six task completions becomes one meteor shower; nothing waits longer than 1.5 s.
- **Where they come from**: the data layer emits when the owner's own optimistic mutation is applied, never on its own Realtime echo, and Undo emits the inverse. Every write also says `noticed(id)`: if nothing more telling was emitted in the same breath, that becomes `changed`, so no action is without an answer. A change made on another device emits the same event with that device's id, and plays out of its star. The focus events are derived by `watchFocusEvents` from every change of the shared timer, so they play once on every open device, out of the star of the one whose button was pressed.
- **On the way there** (`setConductor()` in `bus.ts`): the interface stands between an event and the sky. A spark flies from the control into the galaxy, the event plays when it lands, and its light comes back as a wave through the glass. Offline, sparks wait and go up one after another when the connection returns.
- **Test hook**: `window.__stellarUniverse` has `events()`, `emit()` and `probe()` (the engine's state, frame count and how many pixels around the centre are lit, read inside the engine because a transferred canvas can't be read from the page).

## The interface in the light of the galaxy

The glass is lit by the galaxy behind it, and pages, sheets and loading are lit moments rather than spinners. All of it is `apps/web/app/nebula.css` plus one lazy chunk, `lib/client/light/` (reached only through `lib/client/light.ts`), so nothing here stands between the owner and the first paint: until the chunk is there, everything works and simply does not shine.

- **Glass** (`light/glass.ts`): each pane has `--lx/--ly`, where the galaxy's core is seen from its corner. They are registered, non-inherited properties, so moving the light restyles a pane and its rim and nothing written on it. It is one layout read per change. While the camera flies, the glass is lit for where the core will be, once; while a page scrolls, the light follows a few times a second and exactly when it stops.
- **Frost** (`renderer/frost.ts`): what is behind the glass is blurred by the sky, once for all panes, from a small copy of its own picture; the page only says where the panes are (`setSkyPanes()`). While it does (`html[data-frost]`) no card has a `backdrop-filter`, which costs the browser a picture of its own per card in every frame the sky moves. Without a live galaxy with bloom, and for what lies over the page (sheets, menus), the browser blurs as usual.
- **Waves** (`flare()`): light that crosses a pane is an element painted once at its strongest, and only its opacity moves.
- **Changing pages** (`components/light/stage.tsx`, `light/stage.ts`): the new page is there, whole and taking input, in the same frame. The old one is a picture of itself that falls back for 240 ms; then the new title comes in letter by letter and the panes from the galaxy outward, about half a second in all. Everything that moves keeps its layer until all of it rests (`hold()`, `[data-moving]`): a layer given back in the middle makes the browser sort and paint the rest again. Not on an iPhone: iOS loses what is in some layers for seconds, so there each card has one for good and nothing else has any.
- **Loading** (`light/dust.ts`): a page that waits is laid out with sample content (`data/sample.ts`) that is hidden from sight and from the accessibility tree; dust in its exact shape is drawn from it, and one comet flies over the page and lights what it passes. When the data is there the comet bursts and its light turns dust into words. A page whose data takes under 160 ms just shows it. Without an answer the comet burns out, the shapes stay, and one card says what is going on. A page waits for what it cannot do without; for the rest (`useWaiting`) only while an answer can come, so offline the timer can be started although its chart was never brought to this device.
- **Things that change places** (`components/light/slide.tsx`): rows and panes marked `data-flip` slide to where they now are.
- **Sheets** (`ui/sheet-impl.tsx`) slide up from below the screen on a phone, and move with the keyboard. In a wider window they grow out of what was pressed and go back into it (`lib/client/pressed.ts`). Both are `transform` and `opacity` only: a sheet whose size is animated wraps its text again in every frame. While one is open, messages (`shell/messages.tsx`) wait behind it and keep their time.
- **Back** (`lib/client/back.ts`) takes away what lies over the page, one thing at a time, and the page stays. Nothing about it is in the history: the step is undone at once (`history.forward()`), and the router, which must not hear of it, is asked second because `instrumentation-client.ts` loads the file before the app. What the address itself names (a goal list, `?list=`) is left to the address.
- **Cut-off text**: the app's own words wrap; the owner's may end in "…", and then show in full in a bubble (`components/shell/tip.ts`: under a mouse, on a tap, or held where a tap does something else).
- **The first time on a device**, new or cleared, the app opens with a flight home from the cosmic web, which shows how much has come in and lands when everything has (`components/light/homecoming.tsx`). Every table is asked how many rows it has beside being asked for them, so the whole number is known first and never changes.
- **The opening** (`lib/pictures/opening.ts`, drawn by `workers/opening.worker.ts`): when the app is started, a spark becomes the star of the icon, a moon draws its orbit, and the star opens onto the page, in 2.6 s. A script in the layout decides before the first paint whether there is one: once a tab, not when a link or a reload comes back to it, and none with reduced motion. A tap or a key skips it. iOS shows a still while an app starts: the same sky before the spark, one per iPhone size (`scripts/generate-launch.mjs`).
  - **One film, two ways to draw it.** `momentOf(ms)` is all there is to know of a moment. The graphics card draws it (`opening-gl.ts`), and a pen (`drawOpening`) where there is none that is any faster: on a canvas in a worker Safari paints with the processor, which takes a tenth of a second for one picture of a laptop's screen. `opening-pictures.spec.ts` holds the two together.
  - **Nothing starts during it.** The page under it starts as early as without it, and the galaxy too, under the empty night the film begins with (`html[data-film="night"]`, 1.2 s at most). Then the page tells the worker to go on (`"on"`): Safari shows a worker's picture only when the page has a moment for it, and one graphics card draws for everybody. Until the end the galaxy stands still, and what waits for an idle moment (`whenIdle`) waits. The galaxy makes itself ready a step at a time (`warmUp` in the engine), so it is no pause elsewhere either.
- **While the whole app isn't ready** (`lib/pictures/`), after the opening and only if it takes that long, planets go round their sun and a comet flies by. After that a page that waits has the shapes above.
- **A wrong address and a page that breaks** have a picture each and a way out. A page that breaks takes only itself with it: the bar, the other pages and the outbox go on.
- **Stepping aside** (`components/light/lighting.tsx`): when a goal is reached (on another device too, if nobody has touched this one for a few seconds and no sheet is open), and when a running timer is left alone for 5 s, everything but the sky (and the ring) fades. Any touch or key brings it back, and nothing under a finger is ever taken away. The timer is the exception to that touch: whoever pauses, skips or ends it there stays there, and a mouse has 0.7 s to reach it.
- **Less motion** (`calm()`): none of the above is played. What was a movement becomes a short fade or nothing.
- One set of curves for all of it: `@stellar/ui-tokens/motion`.

### While something is under way

What the owner does to their planner is done at once and sent by the outbox, so there is nothing to wait for. A few things only the server can do: tokens, devices, passkeys, the passcode, an export, the connection, setup. Each shows it **where it was pressed**: the words of the button give way to a moon that goes round a star (`Orbiting` in `packages/ui-tokens`, which the extension uses as well; all of it moves inside one small drawing, because an iPhone stops showing a card in which elements of the page get layers of their own), its size stays, and a second press does nothing. An answer within a blink (0.1 s) shows none of it. `useWaits` names what is under way on a page, `useGoing` is for what leads to another page of the browser's, and `rowGoes` takes a row out of its list: it fades, and what stood below moves up. While a passcode is looked at, a wave goes through its dots. Lists that only the server has show their shape first (`RowsSkeleton`). In the demo a change takes about 0.7 s, so that all of this is seen there. `waits.spec.ts` holds the server's answers back and looks.

## Demo mode

Everything under `/demo` is the real interface on invented data: `/demo/tasks` is `/tasks`. It is there for visitors, and it is where every screen, state and animation of the app is looked at. No demo user or rows exist, so it can't leak or damage the owner's data.

**It is the live app.** Only where the data comes from and where it is kept is different, and that nothing reaches the server or the owner's own. These are requirements:

1. Every page under `/demo` is the live page to the pixel: layout, spacing, sizes, words, rows of Settings, tips, messages, movements. Nothing may move, shrink, make room, be reworded, be hidden or be added because it is the demo. So no component asks whether it is (only `providers.tsx`, for the data), and the app's style sheets don't know of it.
2. Everything of the demo's own floats over the page, takes no room in it, and folds into one dot, always in the same place: 42% down the screen, 2 px from the right edge, in the page's side margin, with nothing under it. A finger has all of that margin for it, 72 px tall. The margin is 44 px on a computer, where the dot is 20 px; on a phone it is 20 px, and 16 beside the cards of Settings, so there the dot is 12 px. On its side, a phone has it between the island and the page.
   - **The sign** (`sign.tsx`) grows out of the dot when the demo is opened, and folds back at the first tap or letter on the page, which still does what it was meant to do, by its own key, or with Escape. From then on it is a dot in that tab until the dot is tapped. Where the page asks for the passcode it says it at the head of the screen, and stays until it is entered. _Open_ in the demo's own Settings opens it.
   - **The list of journeys** (`list.tsx`) covers the page like another page of the app, and closes to the dot.
   - **The bar of a journey** (`bar.tsx`) folds into the same dot, with its line as a ring in it, and stays open or folded from page to page.
   - Nothing of it goes behind the clock or into the strip that iOS blurs. With less motion it changes at once.
3. The demo opens in the mode the viewer has. Stellar is dark only, so there is no light frame: not at the tap, not under a card, not while a page loads.

`demo-dot.spec.ts` measures every page with the demo's controls and styles and without them, and looks at every frame of a start.

**The address decides.** `lib/paths.ts` turns the app's paths into the demo's and back. The pages in `app/demo/` re-export the app's own, `usePath()` tells components which page they are on in the app's own names, `Link` (`components/ui/link.tsx`) and `here()` stay on the side they are on, and `isDemo()` reads the address.

**Whether it is on** is known by the tab alone (`sessionStorage`, `lib/client/demo.ts`): opening any page under `/demo` switches it on, and it lasts until the tab is closed or _Exit_. Meanwhile a script before the first paint leads the app's own addresses in that tab to their twins under `/demo` (an icon on the Home Screen, a bookmark); other tabs are the planner's. If the lock is on, it asks when the demo is left. The pages are static shells without data, and every API still requires the owner's session.

**One path is all of it.** Scripts, styles and fonts are served from `/demo/_next` for the whole app (`assetPrefix`), and rewrites in `next.config.ts` give the demo its icons, emoji, worker, manifest and service worker there too. So an instance can be closed with a sign-in in front (Cloudflare Access, for example) with `/api` and `/demo` as its only exceptions. `demo.spec.ts` proves it by refusing every other request.

**Nothing leaves the tab.** `ask()` is the one way to our own server; in the demo it is answered by a stand-in for it (`lib/client/demo-server.ts`), which also has the sample tables (`demo-data.ts`). `getSession()` and `getSupabase()` refuse, the outbox neither stores nor sends, notifications are played, view preferences stay in memory, and neither the persisted cache nor what the app keeps in `localStorage` about the owner is touched.

**Journeys** (`components/demo`) are how the demo is watched: somebody uses the real app from a beginning to an end, by itself, like a film. `journeys-*.ts` has them, each a list of moments: what the bar says, what is done with `hands.ts` (a finger that taps, types and scrolls; what another device or a lost connection would do; `world`, how things are going on the server), and how long it is looked at. A new page is reached by pressing what is on the page.

- **The player** (`player.ts`) puts the app back to a fresh start between two journeys (`stand.ts`) without loading the page again. A jump to a part is made by doing everything before it at once, unseen, under a card with the part's name. `passed` in a moment is a shorter way to the same end for that.
- **Time** (`clock.ts`): while a journey plays, the page's timers, frames and time of day go by a clock of the journey's. Held, everything stands still, the timer and the sky included; rushed, no wait is one.
- **The bar** (`bar.tsx`, `line.ts`, `parts.ts`) has the line of a journey along its foot, which bends into the ring in the dot when it is folded. Each part of the line is as long as the part takes: `lengths.json`, measured by `pnpm demo:lengths` after a journey has changed.
- **The extension** is shown in the browser it lives in: `apps/extension/scripts/publish-zips.mjs` copies the built popup and blocked page next to the zips with a stand-in for `browser` (`stand-in.js`), and `extension.tsx` holds their state and shares the demo's timer with them.
- **Everything there is to see is in a journey.** `tests/e2e/demo-shown.spec.ts` plays all of them on a phone and a computer, and fails for a text, an animation or an event of the sky in the source that never came up. What a journey can't show is listed with its reason in `tests/support/unshown.ts`.

## Design system

- **Tokens** live in `packages/ui-tokens/tokens.json`; `pnpm tokens` generates `css/tokens.css` (`--sp-*` variables) and `css/theme.css` (Tailwind v4 `@theme`), both committed and checked by a test. The universe reads its `universe.*` colours through `renderer/palette.ts`.
- **Palette "Nebula Gold", dark only**: void `#070615`, glass over the sky, Starlight Gold `#F6C76E` as the single accent, and matte pastels from the sky (lilac, azure, rose, mint, peach) for secondary data and washes; `warning` for overdue (always with a word).
- **Apple-clean controls**: the system font with Inter as fallback (`packages/ui-tokens/fonts`), Apple's type ramp, hairline separators; depth from glass and light. **One glow per view.** No emoji as icons: UI icons are one line set; emoji only as identities the owner picked.
- **The reference design is in the repository** (`tests/design`): a page that shows every screen with invented data, under a sky of its own. `tests/e2e/design.spec.ts` photographs the app and the design side by side, still and in motion on a stepped clock, and fails when they part: on average, or in any one square of 40 pixels. It also checks that every word stands where the design has it, in the same size, weight and colour. `design-sky.spec.ts` does the same for the galaxy.
- **Touch**: targets at least 44×44 (invisible hit areas on coarse pointers), pressed state on pointerdown, chrome not selectable.
- **Motion**: quick and springy, on shared curves; input is live from the first frame of a page change, whatever is still arriving. Ambient loops belong to the universe, the timer's corona and the quote's nebula, and all stop with reduced motion.

## Performance budgets

`pnpm budgets` (`scripts/check-budgets.mjs`, after a build) holds initial JavaScript to ≤ 200 KB gzip on `/`, `/lock` and `/setup`, ≤ 230 KB on the other pages, with none of the universe in it; the universe itself (layer and worker) to ≤ 45 KB gzip, with one copy of the engine; and three.js not installed. `tests/e2e/universe.spec.ts` holds the runtime budgets: a still sky draws no frames while idle, and an event burst while a list scrolls causes no main-thread task over 50 ms (120 ms in CI's WebKit, which paints the scroll in software on the main thread).

**Fluid** means that what moves is moved by the graphics card and painted once (`tests/e2e/fluid.spec.ts`):

- Animate `transform`, `opacity` and `filter` only. A bar fills by sliding, a colour changes by fading a copy in that colour, a glow grows by fading in.
- No mask on a card, not even for its rim (which is drawn in eight pieces instead): each costs two pictures of the card whenever a part of it is painted. Clip an inner wrapper, not the glass, or its light is cut off.
- No picture (`url()`) in a CSS variable: Chrome takes it for a new one each time it looks at the style, and paints the whole element in every frame (`tests/unit/web/client/styles.test.ts`).
- No `backdrop-filter` on anything that is there often or many times.

Keeping the budgets means: zod stays out of the browser, `@supabase/supabase-js` and Motion's engine load lazily, and sheets, popovers and the command bar fetch their code on idle or first open (`lib/client/preloadable.tsx`). Emoji data is self-hosted, fonts come through `next/font` from a file in the repository, and the GPU tier is classified locally: no third-party requests at runtime.

## Infrastructure and deployment

**Image** (`Dockerfile`, three stages on `node:24-bookworm-slim`): install with the lockfile; build the extension zips and then the web app (`next build` standalone, the service worker, the universe worker); a runtime stage with only Next's standalone output, static assets and `public/` (including both extension zips). It runs as the `node` user, exposes 3000, declares `VOLUME /data`, and has a `HEALTHCHECK` on `/api/health`.

**Running it.** Any host that runs the image with a volume at `/data` and HTTPS in front of port 3000 works. Serverless platforms don't, because of the on-disk config and the scheduler loop. Without `/data` mounted, every redeploy returns to setup. No environment variables are required; `APP_SECRET`, `PUBLIC_APP_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and `DATABASE_URL` override what setup saved. `APPLE_PUSH_KEY`, `APPLE_PUSH_KEY_ID` and `APPLE_TEAM_ID` let the server notify an iPhone app.

**Connecting to Supabase.** The Supabase URL must be the public HTTPS one, because browsers and the extension call it directly. The Postgres connection string is used only by the server (migrations, per-device revoke), so it must be reachable **from the container**: for a Supabase on the same host, usually its pooler or database service on a shared Docker network, not `localhost`.

**Updating** is redeploying; migrations apply themselves on start. `docker-compose.yml` runs the image, locally or on any host that takes a compose file; hosts that build from the `Dockerfile` need only the volume and the port.

## Testing and CI

All tests are in `tests/`, found by glob ([tests/README.md](tests/README.md)).

| Layer                | Where                               | What it proves                                                                                                                                           |
| -------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit                 | `tests/unit/**/*.test.ts` (Vitest)  | Shared logic, the outbox, the universe's effects, the extension's rule builder and decisions, tokens in sync, every API route documented                 |
| Database             | `tests/db/**/*.test.ts` (Vitest)    | SQL behaviour against the local stack: RLS, triggers, RPCs, migrations re-runnable, and **parity** with the TypeScript on shared fixtures                |
| End to end           | `tests/e2e/*.spec.ts` (Playwright)  | Every spec in every project (desktop Chrome, two Chromium phones, two WebKit iPhones, Firefox desktop), against the standalone build and the local stack |
| Extension in Firefox | `tests/extension-firefox/smoke.mjs` | The real extension in real Firefox (Selenium + geckodriver, because Playwright can't load extensions into Firefox)                                       |
| Image                | `tests/image.toml`                  | The image starts unconfigured, answers health, sends pages to setup, serves both extensions, runs as `node` with `/data` a volume                        |

End-to-end tests run **with animations on**, because reduced motion once hid a navigation that froze the page, and every test ends with the screen-wide invariants in `tests/e2e/support/invariants.ts`. WebKit with iPhone descriptors is the primary mobile target; on Linux it renders at 1× because WebKit paints in software there. Firefox runs under a virtual display (`xvfb-run`), because headless Firefox on Linux has no WebGL.

**CI** is [prabhask5/standards](https://github.com/prabhask5/standards). It finds the unit tests, format, lint, types, links and the image by itself; `tests/ci.toml` says what it cannot see: that the database, browser and Firefox suites need the local stack, and the last two a build. The browser suite is split over several machines by what its tests took lately, every project of `tests/playwright.config.ts` included. A test that fails runs once more by itself, with a trace, and is reported as flaky if it then passes. The `ci / required` check gates merges into `main`, which takes squash-merged pull requests only.

## Decisions

- **Logic in Postgres, mirrored in TypeScript.** One source of truth for every client (web, extension, API); the mirror exists only for optimistic UI and is kept honest by parity tests.
- **Direct browser → Supabase** rather than proxying through Next: the fastest path, and RLS is the guard. The cost is that the Supabase URL must be public.
- **Refresh token in httpOnly cookies, access token in memory**, so page scripts never hold the long-lived credential. The cost: an access token already handed out stays valid until it expires (up to an hour) after a sign-out everywhere.
- **Global passcode lockout, not per IP**: there is one owner, so guesses are counted together.
- **Idempotent migrations embedded in the bundle**, so the runner, the pg-meta route and the paste-into-the-SQL-editor fallback share one source and the server reads no files.
- **Hard delete with tombstones** where history must really go (routines) or Undo re-inserts the same id (events); soft delete elsewhere so offline clients can sync deletions.
- **Goal increments as deltas with operation ids**, so offline increments add up and replays apply once.
- **The universe is a backdrop, not a record.** It used to grow with the owner's history; that made the sky a second, slower copy of the data and tied its cost to how much the owner had done. Now it is the same galaxy for everyone and only reacts.
- **One WebGL2 renderer in a worker, written for this scene**, instead of three.js on the main thread: about 30 KB instead of several hundred, no main-thread frame work, and events are particles in the same 3D scene.
- **Live behind content too**: a sky that stops when you open a list reads as broken. Drawing in a worker costs the main thread nothing; the price is GPU time and battery, which reduced motion and the Low tier cut.
- **End to end against the standalone build with animations on**: it is the artefact the image runs.
- **Demo mode is client-only**: no demo user or rows exist.
- **The demo is a path, not a flag**: a sign-in in front of an instance can only be told about paths.

## Limits and future work

- Dynamic Type is not honoured: the type ramp is fixed pixels.
- An access token in memory stays valid until it expires (up to an hour) after "Sign out everywhere" or a device was signed out from another. Signing out one device needs the Postgres connection string.
- Blocking is per browser profile and by domain (no paths); private windows only if the extension is allowed there. It is a commitment device, not parental control.
- A hosted Supabase project with neither a connection string nor pg-meta needs its migrations pasted by hand.
- Realtime's per-instance change limit delays other devices after a large burst.
- Real-finger behaviour on iPhone and the universe's frame time on a real phone (budget: 8 ms a frame in the worker on an iPhone 13-class device at Balanced) are checked by hand; CI draws WebGL in software. Without WebGL2 the starfield stays; in Safari 16 and older the engine runs on the main thread.

## Glossary

- **Owner**: the one user. **Hidden owner**: the Supabase user the passcode signs in as.
- **Outbox**: the ordered queue of pending writes in IndexedDB.
- **Echo**: the Realtime notification of one's own write.
- **Phase**: a focus period or a break; **round**: one focus phase and its break.
- **Advance**: moving a timer from a finished phase to the next.
- **Focus block list**, **Nuclear block list**: the two sets of domains that are blocked, during focus phases and all the time.
- **Tier**: a quality level of the universe (Low, Balanced, High; Auto picks).
- **Cosmic event**: a momentary effect in the galaxy for an action.
- **Tombstone**: the id of a hard-deleted row, kept for delta sync.
