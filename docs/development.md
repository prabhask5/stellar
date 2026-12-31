# Development

Everything you need to run Stellar locally, change it and check the change. How the parts work is in [ARCHITECTURE.md](../ARCHITECTURE.md); the rules are in [CLAUDE.md](../CLAUDE.md).

## Setup

You need Node 22.18 or newer, pnpm 12, and Docker for the local Supabase. Node 24 and older have Corepack, which provides the pinned pnpm (`corepack enable`); newer ones do not. A pnpm older than 12 may fail with "Exec format error" when it switches itself to 12.

```bash
git clone https://github.com/prabhask5/stellar.git && cd stellar
npm install -g pnpm@12
pnpm install
git config core.hooksPath .githooks   # format, lint and typecheck before every push
pnpm stack:up                         # local Supabase: API on :54321, Postgres on :54322
pnpm dev                              # http://localhost:3000
```

Open the app and finish `/setup` with the dev-only keys in [`dev/supabase/dev.env`](../dev/supabase/dev.env). `pnpm dev:seed` then fills the instance with a realistic data set (`--keep` adds to what is there; it refuses a non-local database). `pnpm stack:down` stops the stack and deletes its data. What setup saved is in `apps/web/.data`; without that folder the app is new again.

[`dev/README.md`](../dev/README.md) describes both local stacks: the lean one tests use, and the official Supabase images for a smoke test before a release.

## Commands

| Command                                        | What it does                                                                                   |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `pnpm stack:up` / `pnpm stack:down`            | Start / stop and wipe the local Supabase stack (`dev/supabase`, gateway on :54321)             |
| `pnpm dev`                                     | Web app on :3000                                                                               |
| `pnpm dev:seed [--keep]`                       | Fill the local instance with a realistic data set (after setup)                                |
| `pnpm build`                                   | Extension for both browsers, zips into `apps/web/public/extension/`, then the web app          |
| `pnpm budgets`                                 | Initial-JavaScript budget check, after a build                                                 |
| `pnpm typecheck` / `pnpm lint` / `pnpm format` | Types (apps, packages, tests), ESLint, Prettier                                                |
| `pnpm test`                                    | Unit tests (no services)                                                                       |
| `pnpm test:db`                                 | SQL behaviour, migrations and parity (needs the stack)                                         |
| `pnpm test:e2e [--project=<name>]`             | Playwright against the standalone build (needs the stack and a build)                          |
| `pnpm test:firefox`                            | Real-Firefox extension smoke test (needs the stack, a build and Firefox)                       |
| `pnpm test:all`                                | All four suites                                                                                |
| `standards run image`                          | Builds the Docker image and checks a fresh instance (needs Docker)                             |
| `pnpm tokens`                                  | Regenerate the CSS from `tokens.json`                                                          |
| `pnpm screenshots`                             | Regenerate the README images in `.github/assets/screenshots/` from demo mode                   |
| `pnpm --filter @stellar/db bundle`             | Re-embed the migrations after adding one                                                       |
| `pnpm --filter @stellar/db gen-types`          | Regenerate `src/types.ts` from the migrated dev stack                                          |
| `pnpm --filter @stellar/web pwa:assets`        | Regenerate the icons from `icon-day.svg` and `icon-night.svg` in `apps/web/assets` (committed) |
| `node apps/web/scripts/generate-launch.mjs`    | Take the iPhone launch pictures from the galaxy, with a Chrome (committed)                     |
| `node apps/web/scripts/copy-emoji.mjs`         | Refresh the self-hosted emoji data after upgrading `emojibase-data` (committed)                |
| `pnpm --filter @stellar/extension dev`         | Extension dev mode in Chrome (`dev:firefox` for Firefox)                                       |

For the end-to-end suites, install the browsers once: `pnpm exec playwright install chromium webkit firefox`. On Linux, run the Firefox project under a virtual display: `xvfb-run -a pnpm test:e2e --project=firefox-desktop`. How the tests are laid out, and their prerequisites, is in [tests/README.md](../tests/README.md).

## CI

CI is [prabhask5/standards](https://github.com/prabhask5/standards), which finds the tests by itself. [`tests/ci.toml`](../tests/ci.toml) says only what it cannot see: which suites need the local stack and a build. With its command [installed](https://github.com/prabhask5/standards#on-your-computer):

| Command                                                | What it does                                                                                                                                    |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `standards suites`                                     | What is tested                                                                                                                                  |
| `standards check`                                      | Format, lint, types and the tests your change can affect. The pre-push hook runs it before every push; skip it once with `git push --no-verify` |
| `standards run e2e tests/e2e/tasks.spec.ts:12@desktop` | One browser test as CI runs it: the build, the stack on its own, a display for Firefox                                                          |
| `standards wait`                                       | After a push: every failure, as soon as it is known                                                                                             |

## Making a change

1. Read the section of [ARCHITECTURE.md](../ARCHITECTURE.md) for the part you change, and the matching row of CLAUDE.md's "Common tasks".
2. Write or change the test first, then the code.
3. Run `standards check`, push, and open a pull request. CI runs everything else.
4. Update ARCHITECTURE.md in the same pull request when how something works changes, and README.md for what a user sees.
5. Merge (squash) when `ci / required` is green.
