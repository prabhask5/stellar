# Packages

Four internal workspace packages. Each exports its TypeScript source directly (`exports` → `./src/*.ts`); Next.js and WXT transpile them, so there is no build step and an edit shows up at once. Their tests are in [`tests/unit`](../tests/unit) and [`tests/db`](../tests/db).

## `shared`

Pure TypeScript with one dependency (zod): dates in the owner's time zone, routine recurrence and streaks, the focus timer state machine, goal and routine progress, task views, fractional ranks, site and URL normalisation, the zod schemas for every API boundary, and the OpenAPI document built from them.

- **Used by** the web app (client and server), the extension, `universe`, and the tests.
- **Why separate:** it is the single source of logic for the web app and the extension, so both make the same decision from the same state (for example, whether a site is blocked right now). It is also the TypeScript twin of the SQL functions; `fixtures.ts` holds the cases both sides are tested against.

## `db`

The SQL migrations (`migrations/`), the runner that applies them, `bundle.generated.ts` (the same SQL embedded as a module, so the standalone server needs no files at runtime) and `types.ts` (table types generated from a migrated database).

- **Used by** the web app's server (setup wizard, migrations on boot), both apps for row types, and the tests.
- **Why separate:** these are the migrations production applies. Keeping them apart from application code makes the rule visible: a migration that has shipped is never edited, only followed by a new one. After adding one, run `pnpm --filter @stellar/db bundle`.

## `ui-tokens`

The design tokens (`tokens.json` → `css/tokens.css` and `css/theme.css`, generated), and what the app and the extension both draw: the timer's ring (`ring.tsx`, `css/eclipse.css`), the motion curves (`motion.ts`) and the font.

- **Used by** the web app, the extension (popup and block page) and `universe` (scene colours).
- **Why separate:** one design source for both apps, so the extension cannot drift from the app.

## `universe`

The galaxy and everything around it: one WebGL2 renderer without a library, the worker it runs in, the cosmic events and the bus they arrive on.

- **Used by** the web app and the extension's block page. Both serve the same bundled file, made by `scripts/build-worker.mjs`.
- **Why separate:** the app imports only `bus`, `state` and `modes` (no dependencies, a few hundred bytes) into its pages. The host is a lazy chunk, and the engine is only ever in the worker's file; `pnpm budgets` fails if a second copy of it, or three.js, reaches the build.
