# LowKey: Progress

> HOW TO USE: Attach this file (plus `project.md` and `roadmap.md`) at the start of every new chat. At the end of each day, say "wrap up" and Claude will produce an updated version of this file. **Replace** this file each time. Don't keep old copies in context.

## Status

- **Current day:** Day 1 complete (next: Day 2)
- **Last updated:** 2026-12-12
- **Phase:** 1 Foundations
- **Overall health:** Postgres and Redis run via Compose; one unverified push and one parked pnpm warning

## Learner profile (filled on Day 0)

- TypeScript: never | React/Next.js: never | Backend (Node, REST): basics | SQL: basics | Git/terminal: comfortable | Docker: basics
- OS/editor: Windows + VS Code
- Hours per day: 1-2 (each roadmap Day will usually take 2 sessions; split at natural checkpoints)
- **Teaching level:** A (full small snippets with line-by-line explanation; I type them myself). Move to B (skeletons with TODOs) for Git, Docker and SQL work as confidence grows.
- Notes on pace and preferences: go slower on TypeScript syntax, React's mental model (components, state) and Docker networking. Likes precise explanations plus a plain-language version, and specific actionable guidance over generic advice. Existing background: Python, Playwright/Selenium test automation, Postman, basic AWS.
- Habit to build: give a prediction before running things (skipped several times on Day 1).

## Current state

- **What works:** repo `github.com/sahilsable-24/lowkey` (local path `C:\LowKey`), pnpm workspace sees 4 projects (`pnpm ls -r --depth -1`), `docker compose up -d` starts Postgres and Redis, both `(healthy)`. `psql` connects (18.7); Redis answers `PONG` and set/get works.
- **What's broken or half-done:** nothing broken. Unverified: whether the third commit (`chore: add compose file for postgres and redis`) was pushed. Run `git log --oneline` and `git status` first thing on Day 2 (expect 3 commits and "up to date with 'origin/main'"). Parked: pnpm "running through Node.js because the script that installs its native binary was skipped" warning (harmless).
- **Versions in use:** Node v26.15.0 (Node 26 is LTS; upgraded from 26.13.0 for the Dec 9 2026 security release), pnpm 12.29.0, Git 2.56.0.windows.4, Docker 29.9.2, VS Code 1.150.0, Postgres `postgres:18` (psql 18.7), Redis `redis:8-alpine` (exact patch not recorded). Seen but not installed yet: Fastify v5 line (5.9.1), Next.js 16.x (16.3 line). Drizzle: version NOT verified (searches failed); verify on Day 2.

## How to run the project

From `C:\LowKey`:
- Start: `docker compose up -d` (needs a local `.env`, copy from `.env.example` and set a password; `.env` is git-ignored)
- Status: `docker compose ps`
- Postgres shell: `docker compose exec postgres psql -U lowkey -d lowkey`
- Redis shell: `docker compose exec redis redis-cli`
- Stop (keep data): `docker compose down`. Stop and wipe data: `docker compose down -v`.

## Latest day, in detail

### Day 1: Repo, monorepo, Docker Compose

- **Goal:** GitHub repo, pnpm workspace (`apps/web`, `apps/api`, `packages/shared`), Postgres and Redis via Compose.
- **Done:** versions checked; Node upgraded; public repo created and cloned; README and `.gitignore` committed; workspace created by hand (root + 3 `package.json` files, `pnpm-workspace.yaml`, scoped names `@lowkey/*`, all `private`); `compose.yml` with healthchecks and named volumes; `.env.example` committed, `.env` ignored; containers started and tested.
- **Files created:** `README.md`, `.gitignore`, `package.json`, `pnpm-workspace.yaml`, `apps/web/package.json`, `apps/api/package.json`, `packages/shared/package.json`, `compose.yml`, `.env.example` (and local-only `.env`).
- **Commits:** `initial commit` (not conventional style, left as is); `chore: set up pnpm workspace with web, api and shared packages`; `chore: add compose file for postgres and redis` (push not verified).
- **Decisions and why:**
  - Keep current Git email (it is public on commits; can still switch for future commits).
  - Postgres 18 over 19 (19 released Nov 19 2026, too new; 18 matches AWS RDS).
  - Postgres 18 data volume mounts at `/var/lib/postgresql` (not the older `/var/lib/postgresql/data`; the image changed PGDATA to a version-specific path). Using the old path loses data on container re-creation.
  - Ports bound to `127.0.0.1` so databases are not exposed to the local network.
  - Compose file at repo root for dev; production compose comes on Day 23.
  - Hand-made `package.json` files instead of `pnpm init` or scaffolders (the typing is the lesson); `create-next-app` is for Day 5.
- **Concepts covered:** monorepo and workspace (root counts as a project); scoped package names; `private: true`; untracked vs staged vs committed; `.gitignore` and `.env` handling; container vs VM; image vs container; Docker client vs daemon; Compose services, `${VAR}` substitution from `.env`, named volumes, healthchecks, host:container port mapping, private Compose network (service name = hostname).
- **Skipped on purpose:** the `docker compose down` vs `down -v` persistence test (learner has done it before). Verify the Postgres 18 mount naturally on Day 2 by confirming the `users` table survives `docker compose down` then `up`.
- **Explain-back result:** client vs daemon: partly right (daemon does the work; client only sends commands). Container vs VM: not answered. Monorepo purpose: said "so they can communicate"; correct answer is shared code (zod schemas in `packages/shared`) and atomic changes, runtime communication is over HTTP/WebSockets.
- **Weak spots to revisit:** container vs VM (still open), monorepo purpose, Docker networking (service names as hostnames, will matter when the API connects to Postgres), giving predictions before running.

## History (one line per past day)

- Day 0: calibrated (level A, 1-2 h/day, Windows + VS Code); all tools verified; pnpm installed; one parked pnpm warning.
- Day 1: repo and pnpm workspace created; Postgres 18 and Redis 8 running via Compose, healthy and reachable; versions verified; Node upgraded to 26.15.0.

## Open issues and parked items

- Confirm the third commit is pushed (see Current state).
- pnpm native-binary warning (low priority).
- Verify Drizzle version on Day 2.
- Optional: VS Code "Restricted Mode" notice for `package.json` schema; click Trust on the folder if it bothers you.

## Next day plan

- **Day 2:** API skeleton and database
- **Goal:** Fastify server in `apps/api` with typed env config (zod), `GET /health`, pino logging. Drizzle with migrations and a `users` table; insert and read a user.
- **First 3 steps:**
  1. Verify git state, then verify current Fastify, Drizzle, drizzle-kit, zod and TypeScript tooling versions (record them).
  2. TypeScript basics for the api (strict mode, tsconfig, a runner such as tsx), slowly, since TS is new.
  3. Fastify server with a `/health` route and pino logging.
- **Design PNGs to attach:** none needed today.
- **Things to verify first (versions, pricing, docs):** Drizzle and drizzle-kit versions and current setup docs for Postgres; Fastify v5 plugin and TypeScript conventions; recommended TS runner for Node 26.
- **Questions to resolve:** none.

## Resume bullets earned so far

- (none yet; candidate for later: reproducible Docker Compose dev environment with Postgres and Redis in a pnpm monorepo)

## AWS tracking (fill when the account exists)

- Account created on: not yet (do NOT create until Day 22)
- Free plan ends / credits expire: ?
- Billing alarm and budget set: ?
- Running resources (so nothing is forgotten): none
