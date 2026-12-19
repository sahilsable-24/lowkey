# LowKey: Project Spec

## 1. What it is

**LowKey** is a real-time messaging app for the few people who matter to you. It is installable on Android and iOS from the browser (PWA), with no app-store listing.

**The why:** most chat apps are built to keep you scrolling and checking. LowKey is built the other way round: a short list of people, quiet by default, nothing that asks you to stay longer than you want to.

**Tagline:** keep it lowkey.

**Brand motif:** the **key**. An invite link is a key you hand to someone. Landing copy plays on quiet versus loud.

### Goals

1. A full-fledged, deployed, industry-standard app.
2. I learn the entire process, step by step.
3. $0 spend (AWS free plan credits on a new account, free tools only).
4. A strong resume project: real-time systems, caching, auth, CI/CD, cloud deployment.

## 2. Features

### MVP (must ship)

- Sign up / log in (email or username + password), log out, forgot password
- Profile: username, display name, avatar (upload a photo, initials, or default silhouette)
- Add people by username through **friend requests** (send, accept, decline, cancel, block)
- 1:1 chats and **group chats**
- **Invite keys**: expiring links with a max-use count, for joining a group or adding a person
- Real-time messaging (WebSockets)
- Typing indicator, presence (online/offline), delivered and read states, unread counts
- Notifications: in-app (socket) + **Web Push** when offline
- Settings: push notifications, quiet mode, read receipts
- Landing page with scroll animations, Why, How it works, FAQ
- PWA: installable, offline page, responsive for phone and desktop
- Full deployment on AWS with CI/CD

### Stretch (only after MVP is deployed)

- Image messages (S3 presigned uploads)
- Message search, reactions, reply-to
- End-to-end encryption
- Load testing report (k6) with real numbers
- Capacitor wrap for store listings

## 3. Tech stack

Versions are **not pinned here**. Verify current versions on Day 1 and record them in `progress.md`.

| Layer | Choice | Why |
|---|---|---|
| Frontend | Next.js (App Router) + TypeScript | Routing, SSR for landing SEO, one codebase for site and app |
| Styling | Tailwind + shadcn/ui, customised to our tokens | Accessible primitives; we restyle so it doesn't look default |
| Animation | Motion (Framer Motion) for UI, GSAP + ScrollTrigger for landing, Lenis for smooth scroll | Scroll storytelling needs scrubbing and pinning |
| Server state | TanStack Query | Caching, refetching, optimistic updates |
| Backend | Node + TypeScript + Fastify | Fast, typed, good plugin system |
| Realtime | Socket.IO (+ Redis adapter) | Rooms, reconnect, scaling across instances |
| Database | PostgreSQL | Relational data with constraints |
| ORM | Drizzle (+ drizzle-kit migrations) | Close to SQL, good for learning |
| Cache / pub-sub | Redis | Presence, typing TTLs, unread counters, rate limits, adapter |
| Auth | Own implementation: argon2id, JWT access + refresh in httpOnly cookies | Teaches the real mechanics |
| Validation | zod, shared through `packages/shared` | One schema, both ends |
| Push | web-push (VAPID) + service worker | Free, no Firebase |
| File storage | S3 on AWS (MinIO locally) | Avatars |
| Logging | pino | Structured logs |
| Tests | Vitest, Supertest, Playwright | Unit, integration, e2e smoke |
| Infra | Docker, Docker Compose, Caddy, GitHub Actions | Reproducible, portable |
| Cloud | AWS (EC2, S3, SSM Parameter Store, CloudWatch) | Primary deployment target |

## 4. Architecture

```
Browser / installed PWA
        |  HTTPS + WSS
        v
      Caddy (auto TLS, reverse proxy)
        |-----------------> web  (Next.js, :3000)
        |
        '-----------------> api  (Fastify + Socket.IO, :4000)
                                |            |
                         PostgreSQL        Redis
                       (source of truth)  (cache, presence,
                                           pub/sub, rate limit)
                                |
                               S3  (avatars, DB backups)
```

- **Postgres** is the source of truth. **Redis** is disposable: if it is wiped, the app still works, just slower.
- Every Socket.IO server instance subscribes through the Redis adapter, so a message sent via instance A reaches users connected to instance B.
- Authorisation is checked on **every** socket event (is this user a member of this conversation?), not only at connect.

### Repo structure (monorepo, pnpm workspaces)

```
lowkey/
  apps/
    web/            Next.js app (landing + app + PWA)
    api/            Fastify + Socket.IO server
  packages/
    shared/         zod schemas, types, constants
  infra/
    docker/         Dockerfiles, compose files
    caddy/          Caddyfile
    scripts/        backup, deploy
  docs/
    design/         exported PNGs
    progress.md
  .github/workflows/
```

## 5. Data model (Postgres)

- `users`: id, username (unique, case-insensitive), email (unique), password_hash, display_name, avatar_url, created_at
- `refresh_tokens`: id, user_id, token_hash, expires_at, revoked_at, user_agent, created_at
- `friend_requests`: id, from_user_id, to_user_id, status (`pending|accepted|declined|cancelled`), created_at, responded_at; unique pair
- `blocks`: blocker_id, blocked_id
- `conversations`: id, type (`dm|group`), name (nullable), created_by, created_at
- `conversation_members`: conversation_id, user_id, role (`member|admin`), last_read_message_id, muted, joined_at
- `messages`: id, conversation_id, sender_id, body, created_at, edited_at, deleted_at; index on `(conversation_id, created_at DESC)`
- `invite_keys`: id, token_hash, kind (`group|friend`), conversation_id (nullable), created_by, expires_at, max_uses, uses, revoked_at
- `push_subscriptions`: id, user_id, endpoint, p256dh, auth, created_at
- `notification_prefs`: user_id, push_enabled, quiet_mode, read_receipts

Rules:
- A DM conversation is created only after a friend request is **accepted**.
- Invite tokens are random (128-bit+) and **only the hash is stored**.
- Message history uses **cursor pagination**, not offset.

## 6. Realtime contract (Socket.IO events)

Client to server: `message:send`, `typing:start`, `typing:stop`, `conversation:read`, `conversation:join`

Server to client: `message:new`, `message:delivered`, `message:read`, `typing`, `presence:update`, `request:new`, `request:accepted`, `conversation:added`

Every payload has a zod schema in `packages/shared`.

## 7. Redis usage

| Purpose | Key pattern | Notes |
|---|---|---|
| Presence | `presence:{userId}` | TTL, refreshed by heartbeat |
| Typing | `typing:{convId}:{userId}` | ~5s TTL |
| Unread counts | `unread:{userId}:{convId}` | Increment on message, reset on read |
| Recent messages cache | `recent:{convId}` | Capped list; invalidated on write |
| Rate limiting | `rl:{route}:{id}` | Login, requests, message spam, invite keys |
| Socket.IO adapter | managed by the adapter | Pub/sub across instances |

## 8. Security checklist

- argon2id hashing; never log passwords or tokens
- JWT access token (short-lived) + rotating refresh token; httpOnly, Secure, SameSite cookies
- Rate limit login, register, forgot password, friend requests, invite-key use
- zod validation on every route and socket payload
- CORS allowlist, security headers (helmet), no stack traces to clients
- Membership check on every conversation action
- Secrets in SSM Parameter Store on AWS, `.env` locally, never in git

## 9. Deployment plan (AWS primary)

**Important:** the AWS free plan for new accounts is credit-based (about $100 on sign-up, up to $100 more for completing activities) and ends after 6 months or when credits run out. **Do not create the AWS account until the deploy phase** so the clock doesn't run while we build locally. Check current rules on that day.

1. Build and run everything locally with Docker Compose.
2. Create a new AWS account: MFA, IAM user, billing alarm and budget first.
3. One EC2 instance running Docker Compose: Caddy, web, api, Postgres, Redis. S3 for avatars and backups.
4. HTTPS needs a domain. Use a free subdomain service (no purchases).
5. GitHub Actions: test, build images, deploy over SSH.
6. Optional learning phase: try RDS and ElastiCache while credits last, then cut back to the cheap setup.
7. Keep everything portable so the app can move to another host after the free period.

## 10. Design system

**Direction:** dark, minimal, iMessage-like chat. Flat. **No gradients, no glows, no shadows.** One accent colour. It must not look AI-generated: no purple gradients, no glassmorphism, no three-card feature grids.

### Tokens

| Token | Value |
|---|---|
| Background | `#000000` |
| Surface 1 (sidebar, panels) | `#111113` |
| Surface 2 (cards, inputs) | `#1C1C1E` |
| Surface 3 (incoming bubble, chips, secondary buttons) | `#2C2C2E` |
| Border / input border | `#3A3A3C` |
| Divider | `#2C2C2E` |
| Text | `#FFFFFF` |
| Muted text | `#8E8E93` |
| Accent (outgoing bubble, primary buttons, unread dot, badges) | `#0A6CFF` |
| Default avatar (initials) | bg `#636366`, text `#FFFFFF` |
| Default avatar (silhouette) | bg `#48484A`, figure `#AEAEB2` |

- **Font:** Poppins (400, 500, 600). Large headlines: weight 600, letter-spacing about -3 to -4px.
- **Radii:** bubbles 20, cards 24, inputs 12, buttons fully round (pill), avatars circle.
- **Primary button:** pill; white with black text on the landing page, blue with white text in forms and app.
- **Presence and unread:** solid dots only (a blue dot for unread). No glow.
- **Touch targets:** at least 44px.
- **Responsive:** one design. Desktop has a sidebar and a chat pane; on phones the list and chat become separate full screens with a bottom tab bar (Chats, Requests with badge, You).

### Motion principles

- Landing page tells the story **loud to quiet**. Scroll scrubs the animation (pinned sections, parallax on notification chips fading away, masked headline reveal, staggered avatars).
- Hero: the cursor pulls the people who matter forward; everything else stays dim.
- In-app motion is subtle: spring on message arrival, a breathing typing indicator, a key-turn animation when an invite key is created or used.
- Respect `prefers-reduced-motion`.
- Lazy-load anything heavy. Keep the chat fast.

### Screens (exported PNGs in `docs/design/`)

1. `01-landing-hero`: hero with headline and a preview card (avatars, bubbles, dim notification chips)
2. `02-landing-loud`: "the world is loud." with crowded notification chips
3. `03-landing-turned-down`: "keep a few. hear them clearly." with avatars and three principles
4. `04-landing-why`: manifesto
5. `05-landing-how`: three steps
6. `06-landing-faq`: FAQ accordion, final call to action, footer
7. `07-signup`, `08-login`: split layout, brand statement centred on the left, form on the right
8. `09-chat-desktop`: sidebar (Messages, Requests row, conversations, profile panel with settings gear at the bottom), chat pane
9. `10-add-menu`: New message, Add by username, Requests (count), Create a group, Invite with a key
10. `11-requests`: Received (Accept/Decline) and Sent (Cancel)
11. `12-invite-key`: "Hand over a key": link, expiry, max uses, Copy key
12. `13-avatar`: choose photo, use initials, default silhouette
13. `14-settings`: Account, Notifications, Appearance, Privacy, Devices; toggles
14. `15-mobile-messages`, `16-mobile-chat`: phone layout with bottom tab bar

The landing page on mobile uses the **same design**, made responsive.

## 11. Copy

**Hero:** keep it lowkey. / A messaging app for the handful of people who actually matter. No feeds, no noise, no pressure to be loud. / Get your key. Free, always.

**Why:** A conversation should feel like a room with a few people in it, not a stadium.

**How it works:** 01 Make an account. 02 Hand over a key. 03 Talk quietly.

**Principles:** No feeds. Invite by key. Quiet by default.

### FAQ (placeholder answers; confirm before launch)

- **Is LowKey really free?** Yes. No ads and no subscriptions.
- **Who can message me?** Only people you've accepted. Anyone can send a request using your username, but nothing reaches you until you say yes.
- **What is an invite key?** A link you create to bring someone into a chat or group. You choose when it expires and how many people can use it.
- **Can I use it on my phone?** Yes. Install it from your browser. On Android, use Chrome's install prompt. On iPhone, use Share, then Add to Home Screen.
- **Are my messages private?** Messages are encrypted in transit and stored securely. End-to-end encryption isn't available yet.

## 12. PWA notes

- Needs a web manifest (`display: standalone`, icons), a service worker, and HTTPS.
- Android (Chrome) offers an install prompt. iPhone has no install prompt, so show an in-app hint: Share, then Add to Home Screen.
- Web Push on iPhone works **only for the installed home-screen app**. Detect standalone mode and prompt for notification permission only then.
- iOS push can be unreliable; design for graceful fallback (in-app unread badges always work).

## 13. Out of scope for now

Voice and video calls, stories or feeds, public channels, bots, payments.
