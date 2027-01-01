# Stellar

A self-hosted, single-user planner (tasks, goals, routines, a focus timer) over a WebGL galaxy: one Next.js container on the owner's own Supabase, an installable iPhone app, and the Stellar Focus extension. `README.md` is for people running it; [`ARCHITECTURE.md`](ARCHITECTURE.md) explains every part in depth (read the section for what you change); `docs/development.md` has the commands. This file holds the rules.

This app follows [Apps for one person](https://github.com/prabhask5/standards/blob/main/docs/one-person-apps.md).

Pillars, used to break ties in this order: **speed first** (nothing the user taps waits on the network; the galaxy never delays paint, input or navigation), **clean where you touch, cosmic where you look**, **a galaxy that answers you** (momentary events, no record, no progression).

## Layout

| Path                 | What                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `apps/web`           | Next.js app: UI, service worker, setup, `/api/v1`, scheduler                                                        |
| `apps/extension`     | Stellar Focus (WXT, Manifest V3)                                                                                    |
| `packages/shared`    | Pure logic for both apps: dates, recurrence, timer, progress, zod schemas, OpenAPI                                  |
| `packages/db`        | Migrations, the embedded bundle and runner, generated table types                                                   |
| `packages/ui-tokens` | `tokens.json` → CSS variables and the Tailwind theme; the ring, curves and font both apps use                       |
| `packages/universe`  | The galaxy: WebGL2 renderer in a worker, cosmic events, the event bus                                               |
| `ios/`               | The iPhone app: `Core` (no screen, tested on Linux), `App`, `Shared`, `Widgets`; `ios/README.md` says what there is |
| `dev/`               | Local Supabase stacks ([dev/README.md](dev/README.md))                                                              |
| `tests/`             | Every test ([tests/README.md](tests/README.md)); `ci.toml` says what its suites need                                |

## Rules

**Data**

- **Rules live in Postgres**, prefixed `sp_`, RLS `user_id = auth.uid()` on every table. TypeScript in `packages/shared` mirrors them only for instant UI.
- **TS ↔ SQL parity**: recurrence, streaks, the timer and site normalisation exist in both. Change both, extend `packages/shared/src/fixtures.ts`; `tests/db/parity.test.ts` holds them together.
- **Migrations are immutable and idempotent.** Never edit, rename or reorder a file in `packages/db/migrations/`. Add a new numbered one that can re-run (`if not exists`, `create or replace`, `drop … if exists`), then `pnpm --filter @stellar/db bundle`. Their comments may mention files that no longer exist; that is history.
- **The database knows nothing about the universe.** Do not reintroduce progression (stars per task, eras, scores).
- `sp_devices.kind` keeps `ios` (the legacy name for API clients, labelled "API client"): it is in a constraint and the API schema.

**Client**

- **Never block the UI on a write.** Mutations update the cache, emit their cosmic event and enqueue in the outbox; failures are the outbox's job, not the caller's.
- Emitters live in the client data layer and fire on the owner's own optimistic mutation, never on its Realtime echo; Undo emits the inverse. Every action plays on every open device, out of the star of the device it was done on (`lib/client/light/remote.ts`).
- **Pages are static shells**: no server-rendered data, so every page can be precached. The service worker never caches API or Supabase responses.
- **The universe's frame loop allocates nothing**; effect programs write into `Particles`. No three.js.

**Design**

- Tokens only from `packages/ui-tokens/tokens.json` (`pnpm tokens`; the generated CSS is committed and tested). Dark only, one accent (Starlight Gold), **one glow per view**, no emoji as icons. The reference design is `tests/design`; `design.spec.ts` compares the app with it, so a change of the look is made in both.
- **Safe areas**: never hardcode an inset; use `--sat/--sar/--sab/--sal` (only `env(safe-area-inset-*)`), `dvh`/`svh`, never bare `100vh`. Targets at least 44×44, inputs at least 16px on phones.
- Motion is quick and springy. A new page takes input from its first frame; what is seen of it arrives within about half a second. Everything that moves is in `lib/client/light` (a lazy chunk) or `nebula.css`, never in the way of a tap. The page steps aside only for a reached goal and a timer left alone for 5 s, and any touch brings it back. With `prefers-reduced-motion` loops stop, events become a glow, transitions become fades.
- **Nothing waits in silence.** What asks a server shows it where it was pressed, until there is an answer: `waits` on a `Key` or a `Switch` (`useWaits`, `lib/client/waits.ts`), `useGoing` for what leads to another page; a list only the server has shows its shape (`RowsSkeleton`). It keeps its size and takes no second press (`waits.spec.ts`). What the outbox sends needs none of it: it is done at once.
- Copy: warm, calm, second person, sentence case; no exclamation marks, no space puns in errors.

**Demo** (hard requirements; "Demo mode" in ARCHITECTURE.md has them in full)

- **The demo is the live app, to the pixel.** Only where the data comes from and is kept may differ. Nothing moves, shrinks, makes room, is reworded, hidden or added because it is the demo: no `isDemo()` in a component, nothing about it in the app's style sheets.
- **All of the demo's own UI floats and folds into one dot** in the page's side margin, with nothing under it: the sign, the list, the bar (`components/demo`). A page's content never reaches into its side margin.
- **Light and dark stay as the viewer has them.** Stellar is dark only: no light frame, ever. `demo-dot.spec.ts` holds all three.
- **Everything there is to see is in a journey** (`components/demo/journeys-*.ts`): a new screen, state, message or animation gets its moment there in the same pull request, reached by pressing what is on the page, at the pace of a person. `demo-shown.spec.ts` fails for whatever never comes up; what can't be shown goes into `tests/support/unshown.ts` with the reason. Afterwards `pnpm demo:lengths`.
- The demo needs nothing outside `/demo`. A file in `public/` that a page loads goes into the rewrites in `next.config.ts` and is asked for with `here()`; links are `Link` from `components/ui/link.tsx`, the current page is `usePath()`.
- Requests to our own server go through `ask()` (or `api()`), and get an answer in `lib/client/demo-server.ts`.

**Performance**

- Initial JavaScript ≤ 200 KB gzip on `/`, `/lock`, `/setup` and ≤ 230 KB elsewhere, none of the universe in it; the universe ≤ 45 KB gzip (`pnpm budgets`). zod stays out of the browser; supabase-js, Motion and sheets load lazily.
- **What moves is painted once**: animate `transform`, `opacity` and `filter` only; no mask or `backdrop-filter` on cards (the sky frosts them), no `url()` in a CSS variable. "Fluid" in ARCHITECTURE.md has the reasons.
- No third-party requests at runtime.

**Code**

- **Next.js** here differs from older releases: read `apps/web/node_modules/next/dist/docs` before using an API from memory. `agentRules` and `agentUpgrade` are off in `next.config.ts`, so that `next dev` writes no agent files of its own.
- **TypeScript** is pinned to `~6.0` (typescript-eslint). Scripts run with Node's type stripping, so relative imports in files Node executes need the `.ts` extension.
- A flaky e2e test gets the signal it should have waited for (`tests/e2e/support/helpers.ts`), never a sleep, a retry or a looser assertion.
- Update ARCHITECTURE.md in the same pull request as a change to how something works.

## Common tasks

| Change                   | Where                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add a field              | New migration + `bundle`; `packages/db/src/types.ts` (`gen-types` against the dev stack); the zod schema in `packages/shared/src/schemas.ts`; the data module in `apps/web/lib/client/data/`; export/import if it is user content. Tests: `tests/db/behaviour.test.ts`, `tests/unit/shared/schemas.test.ts`                                              |
| Add an API endpoint      | `apps/web/app/api/v1/<path>/route.ts` with `api()`, `guard()` and `resource.ts`; add it to `OPERATIONS` in `packages/shared/src/openapi.ts` (a unit test fails on an undocumented route). Tests: `tests/e2e/api.spec.ts`                                                                                                                                 |
| Add a screen             | `apps/web/app/(app)/<route>/page.tsx` + `components/<feature>/`; navigation in `components/shell/nav.tsx`; the route in `SHELL_ROUTES` (`sw/sw.ts`) and `ROUTES` (`scripts/check-budgets.mjs`). the same page under `app/demo/(app)/`; a moment in one of `components/demo/journeys-*.ts`. Tests: a spec in `tests/e2e/` and a step in `screens.spec.ts` |
| Add a cosmic event       | The union and `COSMIC_EVENT_TYPES` in `packages/universe/src/bus.ts`; its spec and particle program in `renderer/effects.ts`; a colour in `tokens.json` → `universe.fx` if needed; `emitCosmic()` in the data module; the table in ARCHITECTURE.md. Tests: `tests/unit/universe/effects.test.ts`, `tests/e2e/universe.spec.ts`                           |
| Extension feature        | `apps/extension/lib/` (keep rule building and decisions pure). Tests: `tests/unit/extension/logic.test.ts`, `tests/e2e/extension.spec.ts`, `tests/extension-firefox/smoke.mjs`                                                                                                                                                                           |
| Add a Playwright project | `tests/playwright.config.ts`; CI runs it by itself                                                                                                                                                                                                                                                                                                       |
| Change a design token    | `packages/ui-tokens/tokens.json`, then `pnpm tokens`                                                                                                                                                                                                                                                                                                     |

## Outside programs

- **Browsers on Linux**: Firefox has WebGL only under `xvfb-run`, and WebKit paints in software (hence 1× there). To reproduce on a Mac what only Linux has, run the test in Playwright's image (`mcr.microsoft.com/playwright:v<version>-noble`) against the stack on the host.
- **Supabase** (Postgres 15, GoTrue, PostgREST, Realtime): Realtime throttles database changes per instance (100/s by default), so tests that time a live update call `realtimeDelivering()` first. PostgREST returns a function's NULL row as a row of nulls (`missingRow()` in the outbox).
- **iOS Safari / Home Screen apps**: push only from the Home Screen app, permission only from a tap, every push shows a notification; WebKit strips a worker's URL fragment (why the universe worker is built with esbuild, not Next).
- **Chrome**: at most 1,000 regex `declarativeNetRequest` rules (the extension falls back to `urlFilter` past 900). **Firefox**: host permissions are optional (asked on connect); headless Firefox on Linux has no WebGL.
