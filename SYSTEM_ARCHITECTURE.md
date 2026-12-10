# Waylo — System Architecture

How the system is put together and why. Endpoint details are in `API_SPECIFICATION.md`, tables in `DATABASE_SCHEMA.md`, hosting in `DEPLOYMENT_GUIDE.md`.

## 1. Overview

```
┌──────────────────────┐        HTTPS / REST (JSON)         ┌───────────────────────────┐
│  Mobile app           │ ─────────────────────────────────▶ │  Waylo API                │
│  React Native (Expo)  │        WebSocket (Socket.IO)       │  NestJS modular monolith  │
│  iOS + Android        │ ◀────────────────────────────────▶ │  (one container image)    │
└──────────┬───────────┘                                    └──┬──────────┬───────────┬─┘
           │ direct upload with a presigned URL                │          │           │
           ▼                                                   ▼          ▼           ▼
┌──────────────────────┐   ┌───────────────┐       ┌────────────────┐ ┌────────┐ ┌──────────────┐
│  Object storage (S3)  │◀──│  CDN           │       │ PostgreSQL 17  │ │ Redis  │ │ External      │
│  photos and video     │   │  (CloudFront)  │       │ + PostGIS      │ │        │ │ services      │
└──────────────────────┘   └───────────────┘       └────────────────┘ └────────┘ └──────────────┘
                                                                                  Google Maps Platform
┌──────────────────────┐        HTTPS / REST                                      Email (SMTP)
│  Admin dashboard      │ ─────────────────────────────────▶  same API            Push (FCM, APNs)
│  React (Vite) SPA     │                                     (/admin routes)     SMS (optional)
└──────────────────────┘
```

| Part | Technology | Location |
|---|---|---|
| Mobile app | React Native 0.88, Expo SDK 58, TypeScript, React Navigation, Zustand, TanStack Query, React Hook Form, Zod | `apps/mobile` |
| API | Node.js 22, NestJS 12 (ESM), TypeScript, Prisma 7, Socket.IO, BullMQ | `apps/api` |
| Database | PostgreSQL 17 with PostGIS 3.5 and `pg_trgm` | Docker locally; Amazon RDS in the cloud |
| Cache, queues, realtime fan-out | Redis 7 (or Valkey) | Docker locally; ElastiCache in the cloud |
| Media | S3-compatible object storage behind a CDN | S3 mock locally; S3 + CloudFront in the cloud |
| Admin dashboard | React + Vite SPA | `apps/admin` |
| Infrastructure | Docker, Terraform (AWS), GitHub Actions | `infra/`, `.github/` |

## 2. Why a modular monolith

One deployable API with strict internal modules. It is the simplest thing that can serve the first launch: one image to build, one service to scale, one database transaction boundary. The modules are separated cleanly enough that the two heaviest paths — media processing and realtime location — can later run as their own processes from the same image without a rewrite.

## 3. API modules

Each folder under `apps/api/src/modules` owns its controllers, services, validation schemas and DTO mappers.

| Module | Responsibility |
|---|---|
| `auth` | Registration, sign-in, rotating refresh tokens, email verification, password reset, deactivation, deletion and the purge job |
| `users` | Profiles, settings, privacy zones, follows, follow requests, blocks, suggestions |
| `social` | Posts, comments, likes, saves, shares, home feed, explore, reels, stories, search, hashtags |
| `communities` | Communities, membership and community feeds |
| `activities` | Activity lifecycle, GPS batch ingestion, the processing engine, stops, segments, splits, replay, analytics, personal records |
| `maps` | The only code that calls Google Maps web services (geocoding, routes, road snapping, elevation) |
| `groups` | Group rides, invitations, join requests, checkpoints, start/finish, summaries, emergency alerts |
| `realtime` | The Socket.IO gateway: live group location, chat and notification events |
| `messages` | Direct, group and ride conversations, read and delivery status |
| `notifications` | In-app notifications, device registration, push delivery (FCM, APNs, Expo) |
| `media` | Presigned uploads, validation, image and video processing, deletion |
| `ads` | Labelled ads (home feed, stories), sponsors, campaigns, sponsored events and challenges |
| `moderation` | User reports |
| `admin` | Admin and moderator API with audit logging |
| `mail`, `health` | Email delivery; liveness and readiness probes |
| `monetisation` | The money core (added 2026-12-09): admin settings, commission programmes and creator eligibility, the append-only creator ledger, payment orders, verified webhooks, refunds, and the payment / payout provider adapters |
| `subscriptions` | Creator plans, subscriber lifecycle, entitlement checks, exclusive-post access |
| `live` | Live sessions, viewers, chat, host moderation, the streaming provider adapters (no payments) |
| `wallet` | Creator hub, wallet and transaction history, KYC, payouts, monetisation administration |

Shared infrastructure lives in `apps/api/src/common`: the database client, Redis, access rules, pagination, DTO mappers, geographic maths and request security.

## 4. Request handling

Every request passes through the same pipeline:

1. **Helmet** security headers and a CORS allow-list.
2. **Authentication guard** (global). Every route requires a valid access token unless explicitly marked public. The user is re-loaded from the database on each request, so a suspension, deletion or role change applies immediately.
3. **Rate limiting**, per account for signed-in callers and per IP otherwise, with counters in Redis so limits hold across instances. Credential routes have a much tighter limit.
4. **Role guard** for admin and moderator routes.
5. **Validation** of every body, query and parameter with Zod.
6. The handler, then one **exception filter** that returns a consistent error shape and never leaks stack traces or SQL.

## 5. Authentication

- Passwords are hashed with scrypt. Sign-in always runs the hash check, so response time does not reveal which emails are registered.
- A short-lived JWT **access token** (15 minutes) and an opaque **refresh token** (30 days, 180-day family limit).
- Refresh tokens rotate on every use and are stored only as SHA-256 hashes. Presenting an already-used token is treated as theft: the whole token family is revoked and every device in it must sign in again.
- Email verification and password reset use single-use emailed tokens, also stored hashed. A reset signs the user out everywhere.
- The mobile app keeps tokens in the platform keychain / keystore, never in plain storage.

## 6. GPS tracking

Tracking is deliberately independent of any map provider.

```
Device                                              API
──────                                              ───
OS location updates (foreground + background)
   │
   ▼
Raw samples → durable local buffer (SQLite) ──────▶ POST /activities/:id/points   (batches, idempotent on seq)
   │                                                   │
   ├─ light filtering for the live display             ▼
   └─ live stats and stop prompts                   activity_points  (raw, as recorded)
                                                       │  on finish, and on any later upload or edit
                                                       ▼
                                                    Processing engine (pure functions)
                                                       │  filter → distance, time, speeds, elevation
                                                       │  → stops → segments → splits → route geometry
                                                       ▼
                                                    Derived tables: stats, route, track, stops, segments,
                                                    splits, records, privacy-trimmed public route
```

Principles:

- **Raw data is kept; everything else is derived** and can be recomputed when the algorithms improve.
- **The device never loses data.** Samples go to a local database first and are uploaded in batches with retry. Uploads are idempotent, so a retried batch never duplicates points. An activity recorded entirely offline can be created, uploaded and finished later.
- **Nothing is invented.** Elevation is reported only when reliable altitude exists; cadence, power and heart rate only when a real sensor supplied them; names come from reverse geocoding or stay empty.
- **Google is never called per GPS sample.** Reverse geocoding happens for a handful of points per activity; road snapping and terrain elevation are optional, run once after an activity in a background job, and are cached and capped.

## 7. Maps

Google Maps Platform is the provider.

| Where | What | Key |
|---|---|---|
| Mobile, Android | Maps SDK for Android | Android key, restricted to the app's package and signing certificate |
| Mobile, iOS | Maps SDK for iOS | iOS key, restricted to the bundle identifier |
| API | Geocoding, Routes, Roads, Elevation | Server key, restricted to those four APIs, stored as a secret |

The app's screens use one map component with provider-neutral props. A Google implementation sits behind it; when no key is configured the existing vector basemap is used as a development fallback and is labelled as such. The server integration caches every answer in Redis and enforces a daily request ceiling, and every method falls back cleanly (coordinates instead of names, a straight line instead of a road route) when no key is present.

## 8. Realtime

One Socket.IO namespace carries live group location, chat and notification events.

- Connections authenticate with the access token at the handshake, and membership is re-checked on each message.
- Each group ride is a room. Only joined members of that ride receive positions.
- Live location sharing is **opt-in per ride**, shows an active indicator in the app, and ends when the user stops it, leaves, is removed, the ride finishes, or the account is deactivated or deleted.
- Latest positions are held in Redis with a short expiry and written through to the database at a throttled rate, so a reconnecting client or a restarted server can restore the current picture.
- A Redis adapter lets several API instances share rooms.
- A REST fallback exists for clients that cannot hold a socket open.
- Live sessions (added 2026-12-09) use the same namespace: each session is a room for comments, reactions and viewer counts. Viewer presence is counted per person in Redis; the host sends a heartbeat, and a silent host marks the session interrupted, then ended. The video itself never passes through the API: it is carried by the streaming provider (none configured yet).

## 9. Media

Large files never pass through the API.

1. The app asks the API for an upload slot; the API validates the declared type and size and returns a presigned URL.
2. The app uploads straight to object storage.
3. The app confirms; the API verifies the stored object (size and file signature) and queues processing.
4. A background worker creates image renditions and thumbnails, **strips EXIF data including embedded GPS coordinates**, and for video produces a poster and a 720p rendition.
5. Files are served through the CDN.

## 10. Privacy model

Enforced in one service (`AccessService`) used by every module that returns user content.

| Rule | Effect |
|---|---|
| Private account | Content visible only to approved followers |
| Per-item visibility | Public, followers-only or private, on posts and activities |
| Blocking | Hides each party from the other everywhere and removes follows both ways |
| Hidden route ends | The first and last stretch of every route (500 m by default) is removed from what others see |
| Privacy zones | Any part of a route inside a user-defined zone (home, work) is removed from what others see |
| Public route | Other people only ever receive the privacy-trimmed route; raw GPS points are never served to anyone but the owner |
| Live location | Opt-in, members-only, time-limited |
| Location permission | Requested only when the user starts tracking or opts into live sharing, never for browsing |
| Account deletion | Immediate sign-out and hiding, followed by erasure of all rows and media after a 30-day grace period |

Individual location histories are never exposed to sponsors or advertisers; campaign reporting is aggregate only.

## 11. Monetisation boundaries

**Advertising** is unchanged: labelled advertisements in the home feed and in stories, and brand-sponsored journeys, challenges, rides and events. Ad placement is restricted on the server to the two approved placements, and the app never requests ads on tracking, map or safety screens.

**Creator monetisation** was added on 2026-12-09, when the owner's feature-expansion brief reversed the original rule of no subscriptions, tipping, livestreaming or creator payouts. Paid communities remain out of scope. `docs/MONETISATION.md` explains the money flow for the owner; the structure is:

- **One money core** (`modules/monetisation`), used by every paid feature. Feature modules never write payment or ledger tables themselves.
  - *Settings*: admin-editable values with validation and defaults (withdrawal minimum, hold days, price limits, tax rates, master switches).
  - *Programmes*: commission schedules. A creator is attached to one when approved; the server alone decides the rate.
  - *Ledger*: append-only rows per creator in three buckets (pending, available, paid out). Balances are sums. Each movement has a unique key so it happens once, and movements of one creator are serialised with an advisory lock.
  - *Payments*: a feature asks for an order; the provider adapter creates the checkout. The order becomes paid only when a provider webhook with a valid signature arrives. Each webhook event is stored once and applied once.
- **Handler registry.** Each feature registers a handler for its payment purpose (today only subscription). The handler runs **inside the transaction** that marks the order paid, so the feature's state change and the creator's ledger entry commit together or not at all. Notifications and socket broadcasts run after the commit.
- **Provider adapters** behind interfaces: payments (`mock`, `razorpay`), payouts (`mock`, `razorpayx`), streaming (`none`, `livekit`), KYC verification (manual). Only the mock adapters have been exercised.
- **Database guards**: a trigger makes the ledger append-only; constraints keep amounts consistent (see `DATABASE_SCHEMA.md`).
- **Exclusive content**: one entitlement check on the server decides whether a viewer receives a post or a locked placeholder; exclusive media lives under a private storage prefix and is delivered only through short-lived signed links.
- **Not integrated**: app-store billing. The paid digital features cannot go to the stores as they are.

## 12. Background work

BullMQ queues on Redis run media processing and post-activity enrichment, with retries and bounded job retention. Scheduled jobs (account purge, cleanup of abandoned uploads, expiry of stale sharing sessions) use a database advisory lock so only one instance runs each job.

Monetisation adds timers written to be safe on every instance (the ledger release is idempotent through unique keys; the multi-instance case has not been run): releasing earnings whose hold period is over (every five minutes), expiring subscriptions past their paid period, and sweeping live sessions whose host went silent.

## 13. Environments

| Environment | Purpose | Data services |
|---|---|---|
| Local | Development and automated tests | Docker Compose: PostGIS, Redis, S3 mock, mail catcher |
| Staging | Rehearsal with real cloud services | AWS, small sizes |
| Production | Live users | AWS, with backups, alarms and Multi-AZ database |

Configuration comes only from environment variables, validated at startup (`ENVIRONMENT_VARIABLES.md`). Secrets live in a secrets manager in the cloud and are never committed.

## 14. Observability

- Structured JSON logs to standard output in production, with sensitive fields redacted.
- `/health` (liveness) and `/ready` (database and Redis) for load balancers.
- Cloud alarms on error rates, resource use and database health.
- Optional application performance monitoring through NestJS Observe, inactive until the owner links it.

## 15. Scaling path

1. Run more API instances behind the load balancer (the API is stateless; shared state is in PostgreSQL and Redis).
2. Move queue workers into their own service from the same image.
3. Partition the GPS points table by time once it grows (plan in `DATABASE_SCHEMA.md`).
4. Add a read replica for analytics and feeds.
5. Only then consider splitting realtime or media into separate services.
