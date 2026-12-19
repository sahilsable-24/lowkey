# LowKey: Roadmap

One "Day" is one focused session (about 2-3 hours). Adjust pace on Day 0. Never skip the checks at the end of a day. If a day runs long, split it. The roadmap is a plan, not a contract.

Each day lists: **Goal**, **Learn**, **Done when** (acceptance check), and a **Resume angle** where relevant.

---

## Phase 0: Setup

### Day 0: Calibration and tooling check
- **Goal:** set my level (A/B/C), pace, and verify tools: Node, pnpm, Git, Docker, VS Code, GitHub account.
- **Learn:** how the project works, how we use `progress.md`.
- **Done when:** `node -v`, `pnpm -v`, `git --version`, `docker --version` all work; learner profile written in `progress.md`.

---

## Phase 1: Foundations

### Day 1: Repo, monorepo, Docker Compose
- **Goal:** create the GitHub repo and pnpm workspace (`apps/web`, `apps/api`, `packages/shared`). Run Postgres and Redis with Docker Compose.
- **Learn:** monorepos, Git workflow, conventional commits, containers vs VMs, what Compose does. Verify and record current stack versions.
- **Done when:** `docker compose up` starts Postgres and Redis; I can connect to both from the terminal; first commit is pushed.

### Day 2: API skeleton and database
- **Goal:** Fastify server, typed env config (zod), health route, pino logging. Drizzle set up with migrations and a `users` table.
- **Learn:** HTTP basics, routing, middleware/plugins, environment config, ORMs and migrations, indexes.
- **Done when:** `GET /health` works; a migration creates `users`; I can insert and read a user.

### Day 3: Auth I, register and login
- **Goal:** register and login with argon2id, zod validation, JWT access token in an httpOnly cookie.
- **Learn:** password hashing vs encryption, why never to store plain passwords, JWTs, cookies and their flags (httpOnly, Secure, SameSite).
- **Done when:** I can register, log in, and call a protected `/me` route; wrong passwords fail correctly.
- **Resume angle:** secure authentication with argon2id and httpOnly cookie sessions.

### Day 4: Auth II, refresh tokens and rate limiting
- **Goal:** refresh token rotation (hashed in DB), logout, Redis-backed rate limiting on auth routes.
- **Learn:** why access tokens are short-lived, token rotation and reuse detection, how rate limiting works, first real use of Redis.
- **Done when:** access token expiry triggers a silent refresh; logout revokes; spamming login returns 429.

### Day 5: Frontend skeleton and design system
- **Goal:** Next.js app, Tailwind, shadcn init, Poppins, our tokens from `project.md` as CSS variables, base layout, sign-up and log-in pages wired to the API.
- **Learn:** App Router, server vs client components, how shadcn works (components copied into the repo), theming with CSS variables.
- **Attach:** `07-signup`, `08-login` PNGs.
- **Done when:** I can sign up and log in from the browser and see a placeholder app page; styling matches the PNGs.

---

## Phase 2: Core chat

### Day 6: Conversations and messages (REST)
- **Goal:** tables for conversations, members, messages. Endpoints to list conversations, fetch messages with **cursor pagination**, and post a message.
- **Learn:** relational modelling, foreign keys, composite indexes, why cursor beats offset, authorization (membership checks).
- **Done when:** two test users can exchange messages through REST; pagination returns correct pages.

### Day 7: WebSockets I
- **Goal:** Socket.IO server with authenticated handshake, rooms per conversation, `message:send` to `message:new`.
- **Learn:** HTTP vs WebSocket (upgrade handshake, persistent connection, heartbeats), what Socket.IO adds on top of raw WebSockets, rooms, acks, reconnection.
- **Done when:** two browser tabs receive each other's messages instantly.
- **Resume angle:** real-time messaging over WebSockets.

### Day 8: Chat UI
- **Goal:** conversation list, chat view, composer, message bubbles, optimistic updates, TanStack Query combined with socket events.
- **Learn:** client state vs server state, optimistic UI and rollback, keeping cache and socket in sync, scroll anchoring.
- **Attach:** `09-chat-desktop`, `15-mobile-messages`, `16-mobile-chat`.
- **Done when:** chat works end to end in the browser and matches the design.

### Day 9: Delivery state, unread, typing
- **Goal:** sent, delivered, read states, unread counts, typing indicator.
- **Learn:** event design, idempotency, ordering and duplicates, debouncing.
- **Done when:** the read marker updates live on the other side; unread badge clears on open.

### Day 10: Redis I, presence and typing TTLs
- **Goal:** presence with heartbeat and TTL; typing keys with short TTL; unread counters in Redis with Postgres as the source of truth.
- **Learn:** Redis data types and TTLs, atomic increments, why ephemeral state belongs in Redis, cache-aside pattern.
- **Done when:** online dots and typing show correctly and recover after a refresh.
- **Resume angle:** Redis for presence and unread counts.

### Day 11: Redis II, scaling WebSockets
- **Goal:** Socket.IO Redis adapter; run **two API instances** locally behind a simple proxy; cache recent messages with invalidation.
- **Learn:** why one server isn't enough, pub/sub, sticky sessions, cache invalidation, what happens when Redis is down.
- **Done when:** a message sent to instance A appears for a user on instance B.
- **Resume angle:** horizontally scalable WebSocket layer with Redis pub/sub.

---

## Phase 3: Social features

### Day 12: Friend requests
- **Goal:** `friend_requests` table, add by username, accept/decline/cancel, block. Realtime events. Requests screen, sidebar row with count badge, add menu.
- **Learn:** state machines, unique constraints, race conditions, rate limiting abuse paths.
- **Attach:** `10-add-menu`, `11-requests`.
- **Done when:** the full request flow works live between two accounts; accepting creates the DM.

### Day 13: Groups and invite keys
- **Goal:** create groups; generate invite keys (random token, hashed, expiry, max uses); join via link; key-turn animation.
- **Learn:** secure token generation, hashing tokens at rest, expiry logic, authorization for group admins.
- **Attach:** `12-invite-key`.
- **Done when:** a link joins a user to a group, then stops working after expiry or max uses.

### Day 14: Profile, avatars, settings
- **Goal:** profile panel with settings gear; avatar upload (photo, initials, default silhouette) using presigned URLs (MinIO locally, S3 later); settings page with toggles.
- **Learn:** object storage, presigned URLs, file validation, why not to upload files through the API.
- **Attach:** `13-avatar`, `14-settings`.
- **Done when:** I can change my avatar and toggle settings that persist.

### Day 15: Notifications and Web Push
- **Goal:** in-app notification handling; Web Push with VAPID keys and service worker; quiet mode and per-user prefs.
- **Learn:** how push works (push service, subscriptions, VAPID), service worker lifecycle, notification permissions UX.
- **Done when:** a message to an offline user triggers a push notification on a desktop browser.

---

## Phase 4: Experience

### Day 16: PWA and responsive pass
- **Goal:** manifest, icons, service worker with offline page, install prompt (Android), iOS "Add to Home Screen" hint, responsive layouts (sidebar becomes full-screen list with a bottom tab bar on phones).
- **Learn:** what makes a PWA installable, caching strategies, standalone mode detection, safe-area insets.
- **Done when:** the app installs from Chrome on Android and runs full screen; layout works at 390px wide.
- **Note:** iOS push needs the installed app. Re-verify current iOS behaviour.

### Day 17: Landing page I, structure and content
- **Goal:** build the landing page sections: hero, loud, turned-down, Why, How it works, FAQ accordion, footer. Responsive.
- **Learn:** semantic HTML, accessible accordions, SEO basics (metadata, Open Graph), image and font performance.
- **Attach:** `01` to `06` PNGs.
- **Done when:** the whole page exists and looks right on desktop and phone, without animation.

### Day 18: Landing page II, motion
- **Goal:** Lenis smooth scroll; GSAP ScrollTrigger story (pinned section, notification chips drifting and fading as you scroll, headline reveal, avatars stagger); cursor "pull forward" effect in the hero; `prefers-reduced-motion` fallback.
- **Learn:** scroll-driven animation (scrub, pin), performance (transform/opacity only), cleanup in React effects.
- **Done when:** the loud-to-quiet scroll story plays smoothly at 60fps and degrades gracefully.

### Day 19: Polish and accessibility
- **Goal:** empty, loading (skeleton) and error states; keyboard navigation; focus styles; contrast check; Lighthouse pass.
- **Learn:** a11y fundamentals, perceived performance, error boundaries.
- **Done when:** Lighthouse scores are reasonable for performance and accessibility; no unstyled states remain.

---

## Phase 5: Quality and hardening

### Day 20: Testing and CI
- **Goal:** Vitest unit tests, Supertest API tests against a test DB, a Playwright smoke test (sign up, send a message). GitHub Actions runs them on each push.
- **Learn:** the testing pyramid, test databases, flaky tests, what to mock and what not to.
- **Done when:** CI is green on a pull request.
- **Resume angle:** automated testing and CI pipeline.

### Day 21: Security and observability
- **Goal:** helmet, CORS allowlist, input limits, authorization review of every route and socket event, structured logs with request IDs, error handling.
- **Learn:** OWASP top 10 in practice, threat modelling a chat app, logging without leaking secrets.
- **Done when:** the security checklist in `project.md` is fully ticked.

---

## Phase 6: Deploy on AWS

**Only now create the AWS account** (so the free-plan clock starts here). Re-check the current AWS Free Tier rules first.

### Day 22: AWS account and first server
- **Goal:** new account, MFA, IAM user (no daily root use), billing alarm and budget, choose a region, launch a free-tier-eligible EC2 instance, security groups, SSH key, Elastic IP.
- **Learn:** IAM, security groups, regions, how not to get a surprise bill (NAT gateways, idle resources).
- **Done when:** I can SSH into the server; billing alerts are active.

### Day 23: Production containers and HTTPS
- **Goal:** multi-stage Dockerfiles for web and api, `compose.prod.yml`, Caddy with automatic HTTPS on a free subdomain, secrets in SSM Parameter Store, first manual deploy.
- **Learn:** image size and layers, environment-specific config, reverse proxies and WebSocket proxying, TLS.
- **Done when:** LowKey is live at an HTTPS URL; two phones can chat in real time.

### Day 24: CI/CD and backups
- **Goal:** GitHub Actions builds and pushes images and deploys over SSH after tests pass; rollback procedure; nightly Postgres backups to S3; CloudWatch basics.
- **Learn:** deployment strategies, rollbacks, backup and restore (test the restore!), monitoring.
- **Done when:** a push to `main` deploys automatically; a backup restores into a fresh database.
- **Resume angle:** CI/CD to AWS with automated backups.

### Day 25: Load test and showcase
- **Goal:** k6 load test for WebSocket and HTTP; record real numbers (concurrent connections, latency); fix one bottleneck; write the README with an architecture diagram; record a demo video.
- **Learn:** performance measurement, bottlenecks, how to talk about trade-offs.
- **Done when:** README, diagram, demo video and measured numbers exist. Resume bullets drafted.

---

## Phase 7: Go deeper, then cut down (optional)

### Day 26: Managed services experiment
- Try **RDS** and **ElastiCache** while credits last. Compare cost and effort with the Docker versions. Don't leave them running.

### Day 27: Infrastructure as code
- Describe the setup in Terraform (or CDK). Learn why IaC matters.

### Day 28: Cut down and stay portable
- Decide what to keep running cheaply or for free. Document how to move the app to another host once AWS credits or the free plan ends. Final README update.

---

## Stretch goals (any time after Day 25)

Image messages via S3 presigned uploads, message search (Postgres full-text), reactions and replies, end-to-end encryption, Capacitor wrap for the app stores.

---

## Resume bullets to collect along the way

Keep a running list in `progress.md`. Aim for bullets with **measured** results, for example: real-time chat over WebSockets with Redis pub/sub scaling across multiple instances; sub-X ms message delivery at Y concurrent connections (from Day 25); CI/CD with automated tests and deployments to AWS; PWA installable on Android and iOS.
