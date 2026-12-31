# Stellar

A self-hosted planner for one person, with a galaxy behind it. Tasks, long-term goals, daily routines and a focus timer in one calm, fast app: a single container on top of your own Supabase, on every device you have, with no account anywhere.

**[Try the demo → planner.prabhas.io/demo](https://planner.prabhas.io/demo)** (the whole app with invented data; nothing leaves your browser)

![The Universe home: a spiral galaxy you can turn and zoom, with today's summary](.github/assets/screenshots/universe-desktop.jpg)

## Screenshots

|                                  Tasks                                  |                               Goals                               |
| :---------------------------------------------------------------------: | :---------------------------------------------------------------: |
|    ![Tasks on desktop](.github/assets/screenshots/tasks-desktop.jpg)    | ![Goals on desktop](.github/assets/screenshots/goals-desktop.jpg) |
|                              **Routines**                               |                             **Focus**                             |
| ![Routines on desktop](.github/assets/screenshots/routines-desktop.jpg) | ![Focus on desktop](.github/assets/screenshots/focus-desktop.jpg) |

<p align="center">
  <img src=".github/assets/screenshots/universe-iphone.jpg" alt="Universe on iPhone" width="19%">
  <img src=".github/assets/screenshots/tasks-iphone.jpg" alt="Tasks on iPhone" width="19%">
  <img src=".github/assets/screenshots/goals-iphone.jpg" alt="Goals on iPhone" width="19%">
  <img src=".github/assets/screenshots/routines-iphone.jpg" alt="Routines on iPhone" width="19%">
  <img src=".github/assets/screenshots/focus-iphone.jpg" alt="Focus on iPhone" width="19%">
</p>

## Features

- **Tasks.** Today, All and Calendar views, lists, quick add, swipe actions, one-tap "move overdue to today" with Undo.
- **Goals.** Todo and progress goals in lists, upcoming events with a live countdown, and progress bars for your day, week, month, year and life.
- **Routines.** Daily, weekday or every-N-days habits with a month calendar, per-day rings and streaks.
- **Focus.** A Pomodoro timer that every device shares in real time, with stats and push notifications when a phase ends.
- **Your universe.** A spiral galaxy of up to 190,000 stars turns behind the app, among other galaxies and satellites, and when you reach a goal its neighbour falls into it: the two collide, and one galaxy is left. What you do flies into it as light, and its answer crosses the glass of every card. It is drawn off the main thread, so it never slows a tap or a scroll.
- **Every device is a star.** Whatever you do on one device shows on the others within about a second, falling out of that device's star onto the row it is about. A pause of the timer, a new name, a setting: every action has its answer in the sky.
- **Built iPhone-first.** Installable to the Home Screen, aware of the Dynamic Island and home indicator, instant, and fully usable offline: what you do waits, and goes up when the connection is back.
- **One owner, one passcode.** No accounts; a passkey beside the passcode if you like, and a lock that opens with no signal. Your data lives in your own Postgres, protected by row-level security.

## Browser extension

**Stellar Focus** puts the same focus timer in your browser toolbar and blocks the sites you choose, with no way around it: those on your focus list until the phase ends, those on your nuclear list all the time. Install it from the [Chrome Web Store](https://chromewebstore.google.com/detail/stellar-focus/bbmpcnffjjmnjedignkaocpifhiaoemf) or [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/stellar-focus/), then connect it with your instance's address and your passcode. Source and details: [`apps/extension`](apps/extension).

## Self-hosting

You need:

- **Docker** with Compose.
- **A Supabase**: [self-hosted](https://supabase.com/docs/guides/self-hosting/docker) (the official Docker setup works as is) or a project on supabase.com. Stellar uses its Auth, REST and Realtime services, and makes tables prefixed `sp_` in the `public` schema, so it can share a project with your other apps.
- **A domain with HTTPS** for anything but a try on your own computer. Installing the app, notifications and offline use all require it.

No environment variables are required.

### Quick start

```bash
git clone https://github.com/prabhask5/stellar.git && cd stellar
docker compose up -d --build
# open http://localhost:3000
```

The first build takes a few minutes. Then the browser leads you through [setup](#setup). The compose file keeps `/data` in a volume: it holds the encrypted configuration, and without it every redeploy returns to setup.

### Deploying on a server

Stellar is one long-running container: the `Dockerfile` builds it and `docker-compose.yml` runs it. Any host that can run either works: a VPS, a home server, or a self-hosted or managed platform that builds from a `Dockerfile` or a compose file. It needs three things:

1. **The image**, built from this repository's `Dockerfile`. It listens on port `3000` and reports health at `/api/health`.
2. **A persistent volume mounted at `/data`.**
3. **HTTPS** on your domain, forwarding to port 3000.

On a plain server, run the compose file and put a reverse proxy in front of it, for example [Caddy](https://caddyserver.com) for HTTPS:

```bash
git clone https://github.com/prabhask5/stellar.git && cd stellar
PORT=127.0.0.1:3000 docker compose up -d --build
```

```
# Caddyfile
planner.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

On a platform, point it at the repository and choose either the Dockerfile build (add a volume at `/data` and set the internal port to `3000`) or `docker-compose.yml` (which declares the volume already), then attach your domain. Updating is the platform's redeploy, or `git pull && docker compose up -d --build` on a plain server.

**A sign-in in front** (Cloudflare Access, a proxy with a password) works too. Leave `/api` open, for the extension, an iPhone app and your API tokens: it asks for a session or a token itself. Leave `/demo` open if you want the demo to be public: it needs nothing else and has no data in it.

**Serverless hosts such as Vercel or Netlify do not fit.** The app keeps its encrypted configuration on disk and runs a background loop that advances the focus timer and sends notifications, and neither survives in functions that start per request.

### Setup

The first visit leads to `/setup`, three short pages:

1. **Where it lives**: your Supabase **address**, its **publishable key** (`sb_publishable_…`) and its **secret key** (`sb_secret_…`). On supabase.com they are under Settings → API Keys. The older `anon` and `service_role` keys work as well; a self-hosted Supabase has them in its `.env` as `ANON_KEY` and `SERVICE_ROLE_KEY`. Use the public HTTPS address: browsers and the extension talk to Supabase directly.
   - **A Postgres connection string** is needed where the tables can't be made with the keys alone, as on supabase.com; without one, setup shows the SQL to paste. With it the app can also sign out single devices. On supabase.com take the session pooler's (Connect → Session pooler), unless your server has IPv6. Only the server uses it, so it must be reachable from inside the container: for a Supabase on the same host its pooler or database service on a shared Docker network, not `localhost`.
2. **A passcode** of 6 to 12 digits, and a passkey beside it if you like.
3. Your time zone, week start and birthdate, all optional.

Setup creates one hidden Supabase user that your passcode unlocks. Stellar needs exactly one user, so turning off sign-ups on your Supabase (`GOTRUE_DISABLE_SIGNUP=true`) is good hardening. Do it before anybody else finds the address: until there is a passcode, whoever opens `/setup` first chooses it.

### Environment overrides

All optional. A value set here wins over what setup saved. See [`.env.example`](.env.example).

| Variable                                                         | Purpose                                                                                                   |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `APP_SECRET`                                                     | Key that encrypts the config in `/data`. Generated if unset. Set it before setup; do not change it later. |
| `PUBLIC_APP_URL`                                                 | The app's public address, if it is not detected correctly behind your proxy.                              |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | The Supabase connection, instead of entering it in setup. Publishable and secret keys go here too.        |
| `DATABASE_URL`                                                   | The Postgres connection string.                                                                           |
| `RESET_PASSCODE`                                                 | `1` for one start, to choose a new passcode (below).                                                      |
| `APPLE_PUSH_KEY`, `APPLE_PUSH_KEY_ID`, `APPLE_TEAM_ID`           | Only for an iPhone app: the key that signs its notifications.                                             |

### Updating, passcode recovery, backups

- **Updating:** rebuild and redeploy (`git pull && docker compose up -d --build`). Database migrations apply themselves on start.
- **Forgot your passcode:** set `RESET_PASSCODE=1`, restart, choose a new passcode in the app, then remove the variable and restart again. Your data is untouched.
- **Backups:** your data is in the Supabase database (the `sp_` tables); back it up as you back up Postgres. Also keep the `/data` volume, and `APP_SECRET` if you set it. If `/data` is lost, run setup again against the same Supabase: nothing of yours is gone. **Settings → Bring in and take out** exports and imports everything as one JSON file.

## REST API

Every instance serves a REST API under `/api/v1` for integrations and your own tools. A program signs in with an API token, which you make under Settings → API tokens; [docs/api-tokens.md](docs/api-tokens.md) has an example and the steps for a Shortcut on an iPhone. The API is described by the OpenAPI document at `/api/v1/openapi.json` on your instance, and does everything the web app does, live changes and Apple push included. What a native iPhone app needs from it is in [docs/iphone-app.md](docs/iphone-app.md).

## Development

Prerequisites: Node 22.18 or newer, pnpm 12 and Docker.

```bash
git clone https://github.com/prabhask5/stellar.git && cd stellar
npm install -g pnpm@12   # or: corepack enable, where Node still has it
pnpm install
pnpm stack:up        # local Supabase on :54321 (dev-only keys in dev/supabase/dev.env)
pnpm dev             # http://localhost:3000 → finish /setup with those keys
pnpm dev:seed        # optional: fill the instance with sample data
```

Tests:

```bash
pnpm test            # unit
pnpm test:db         # SQL behaviour and migrations (needs the stack)
pnpm build           # the e2e suites run against the production build
pnpm exec playwright install chromium webkit firefox
pnpm test:e2e        # Playwright: desktop, iPhone (Chromium and WebKit), Firefox
pnpm test:firefox    # the extension in a real Firefox
```

Setup, every command and how CI runs: [docs/development.md](docs/development.md). How every part works: [ARCHITECTURE.md](ARCHITECTURE.md). How the tests are organised: [tests/README.md](tests/README.md).

## Project structure

```
apps/web             Next.js app: UI, PWA, setup, /api/v1
apps/extension       Stellar Focus, the Chrome and Firefox extension
packages/shared      Logic shared by both apps: dates, recurrence, timer, schemas
packages/db          SQL migrations, migration runner, table types
packages/ui-tokens   Design tokens → CSS variables and Tailwind theme
packages/universe    The galaxy (a WebGL2 renderer in a worker) and its cosmic events
dev/                 Local Supabase stacks for development and tests
tests/               Every test: unit, db, e2e, Firefox extension, the image
docs/                Development, API tokens, what an iPhone app needs
```

More on each package in [packages/README.md](packages/README.md), and on the local stacks in [dev/README.md](dev/README.md).

## Questions, problems, ideas

[Open an issue](https://github.com/prabhask5/stellar/issues/new/choose). A security problem goes [here](https://github.com/prabhask5/stellar/security/advisories/new) instead, where only the maintainer reads it. Pull requests are open to collaborators only, so begin with an issue; the code is yours to fork.

## License

[MIT](LICENSE) © 2026 Claude Code
