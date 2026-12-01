# Development

Everything you need to run Stellar Planner locally, change it and check the change. How the parts work is in [ARCHITECTURE.md](../ARCHITECTURE.md); the rules are in [CLAUDE.md](../CLAUDE.md).

## Setup

You need Node 22.18 or newer (with Corepack, which provides the pinned pnpm), and Docker for the local Supabase.

```bash
corepack enable
pnpm install
git config core.hooksPath .githooks   # format, lint and typecheck before every push
pnpm stack:up                         # local Supabase: API on :54321, Postgres on :54322
pnpm dev                              # http://localhost:3000
```

Open the app and finish `/setup` with the dev-only keys in [`dev/supabase/dev.env`](../dev/supabase/dev.env). `pnpm dev:seed` then fills the instance with a realistic data set (`--keep` adds to what is there; it refuses a non-local database). `pnpm stack:down` stops the stack and deletes its data.

[`dev/README.md`](../dev/README.md) describes both local stacks: the lean one tests use, and the official Supabase images for a smoke test before a release.

## Commands

| Command                                        | What it does                                                                           |
| ---------------------------------------------- | -------------------------------------------------------------------------------------- |
| `pnpm stack:up` / `pnpm stack:down`            | Start / stop and wipe the local Supabase stack (`dev/supabase`, gateway on :54321)     |
| `pnpm dev`                                     | Web app on :3000                                                                       |
| `pnpm dev:seed [--keep]`                       | Fill the local instance with a realistic data set (after setup)                        |
| `pnpm build`                                   | Extension for both browsers, zips into `apps/web/public/extension/`, then the web app  |
| `pnpm budgets`                                 | Initial-JavaScript budget check, after a build                                         |
| `pnpm typecheck` / `pnpm lint` / `pnpm format` | Types (apps, packages, tests), ESLint, Prettier                                        |
| `pnpm test`                                    | Unit tests (no services)                                                               |
| `pnpm test:db`                                 | SQL behaviour, migrations and parity (needs the stack)                                 |
| `pnpm test:e2e [--project=<name>]`             | Playwright against the standalone build (needs the stack and a build)                  |
| `pnpm test:firefox`                            | Real-Firefox extension smoke test (needs the stack, a build and Firefox)               |
| `pnpm test:all`                                | All four suites                                                                        |
| `tests/image.test.sh`                          | Builds the Docker image and checks a fresh instance (needs Docker)                     |
| `pnpm tokens`                                  | Regenerate the CSS from `tokens.json`                                                  |
| `pnpm screenshots`                             | Regenerate the README images in `.github/assets/screenshots/` from demo mode           |
| `pnpm --filter @stellar/db bundle`             | Re-embed the migrations after adding one                                               |
| `pnpm --filter @stellar/db gen-types`          | Regenerate `src/types.ts` from the migrated dev stack                                  |
| `pnpm --filter @stellar/web pwa:assets`        | Regenerate icons and iPhone splash screens from `apps/web/assets/icon.svg` (committed) |
| `node apps/web/scripts/copy-emoji.mjs`         | Refresh the self-hosted emoji data after upgrading `emojibase-data` (committed)        |
| `pnpm --filter @stellar/extension dev`         | Extension dev mode in Chrome (`dev:firefox` for Firefox)                               |

For the end-to-end suites, install the browsers once: `pnpm exec playwright install chromium webkit firefox`. On Linux, run the Firefox project under a virtual display: `xvfb-run -a pnpm test:e2e --project=firefox-desktop`. How the tests are laid out, and their prerequisites, is in [tests/README.md](../tests/README.md).

## CI

CI is the shared pipeline ([prabhask5/standards](https://github.com/prabhask5/standards)); this repository's stages are in [`tests/ci.toml`](../tests/ci.toml):

| Stage               | Runs                                                                                      |
| ------------------- | ----------------------------------------------------------------------------------------- |
| `static`            | format, lint, typecheck, Markdown links                                                   |
| `unit`              | `pnpm test`                                                                               |
| `db`                | `pnpm test:db` against the stack                                                          |
| `build`             | `pnpm build`, `pnpm budgets`, and an archive of the build for the browser stages          |
| `e2e`               | one job per Playwright project (read from `tests/playwright.config.ts`), under `xvfb-run` |
| `extension-firefox` | `pnpm test:firefox`                                                                       |
| `image`             | `tests/image.test.sh`                                                                     |

Every test file must be covered by a stage (the sync check fails otherwise). The pre-push hook runs the `[quick]` list (format, lint, typecheck); skip it once with `git push --no-verify`. A stage's commands are plain shell, so a failure can be reproduced by running them locally; the e2e stage also uploads `e2e-report-<project>` with the Playwright report and traces.

## Making a change

1. Read the section of [ARCHITECTURE.md](../ARCHITECTURE.md) for the part you change, and the matching row of CLAUDE.md's "Common tasks".
2. Write or change the test first, then the code.
3. Run the quick checks and `pnpm test`, push, and open a pull request. CI runs everything else.
4. Update ARCHITECTURE.md in the same pull request when how something works changes, and README.md for what a user sees.
5. Merge (squash) when `ci / required` is green.
