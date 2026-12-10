# Waylo — Database Schema

PostgreSQL 17 with PostGIS 3.5 and `pg_trgm`. The source of truth is `apps/api/prisma/schema.prisma`; the SQL that creates it is in `apps/api/prisma/migrations`. This document explains the design; the schema file documents every column.

## 1. Conventions

- **Identifiers** are UUID v7 (time-ordered, so new rows land together in indexes). Two high-volume append-only tables, `activity_points` and `ad_events`, use 64-bit identity keys instead.
- **Tables** are snake_case and plural; columns keep the camelCase names used in code.
- **Soft deletion** (`deletedAt`) for user content; moderation removal is a separate `removedAt`.
- **Counters** (`likeCount`, `followerCount` …) are stored on the parent row and updated in the same transaction as the row they count.
- **Enums** are PostgreSQL enum types in UPPER_SNAKE; the API converts them to camelCase strings.
- **Foreign keys** cascade from the user downwards, so erasing a user erases everything they own.

## 2. Tables by area

### Users and authentication

| Table | Purpose |
|---|---|
| `users` | Account, profile, role, status, privacy defaults, notification preferences, counters |
| `refresh_tokens` | Rotating refresh tokens, stored as SHA-256 hashes, grouped in families |
| `revoked_token_families` | Families revoked by sign-out or reuse detection |
| `email_tokens` | Single-use email verification and password reset tokens (hashed) |
| `otp_codes` | Short numeric codes for optional phone verification (hashed) |
| `devices` | Push tokens per device and provider |
| `privacy_zones` | Areas whose routes are hidden from other people |

### Social graph and content

| Table | Purpose |
|---|---|
| `follows` | Follower → following, with `PENDING` for private accounts |
| `blocks` | Blocker → blocked |
| `posts` | Photo, carousel, video, reel, activity share or group update |
| `post_media` | Ordered media of a post |
| `hashtags`, `post_hashtags` | Tags and their posts |
| `post_likes`, `post_saves`, `post_shares` | Interactions |
| `comments`, `comment_likes` | Comments with one level of replies |
| `stories`, `story_views` | 24-hour stories and who has seen them |
| `communities`, `community_members` | Communities and membership |

### Media

| Table | Purpose |
|---|---|
| `media` | One row per uploaded photo or video: owner, status, storage key, renditions, dimensions |

### Activities and GPS

| Table | Purpose |
|---|---|
| `activities` | One recorded journey: lifecycle status, type, visibility, derived statistics, route geometry, full and privacy-trimmed polylines |
| `activity_points` | **Raw GPS samples** exactly as recorded, with the filter verdict |
| `activity_tracks` | Down-sampled series for charts and replay (one row per activity) |
| `activity_stops` | Detected and manual stops |
| `activity_segments` | Legs between start, stops and finish |
| `activity_splits` | Per-kilometre splits |
| `activity_media` | Photos and video attached to an activity |
| `activity_likes` | Likes on an activity |
| `personal_records` | Best efforts per user and activity type |

### Group activities

| Table | Purpose |
|---|---|
| `groups` | A group ride: organiser, route, schedule, status, invite code |
| `group_checkpoints` | Ordered checkpoints |
| `group_members` | Membership, role, status, live-sharing consent, link to the member's own activity |
| `group_live_locations` | Last known live position per member (durable copy; realtime runs through Redis) |
| `group_events` | Timeline: start, checkpoints, stops, alerts, finish |
| `emergency_alerts` | Alerts raised inside a ride |

### Messaging and notifications

| Table | Purpose |
|---|---|
| `conversations` | Direct, group and ride conversations |
| `conversation_members` | Membership, read and delivery markers, mute, request state |
| `messages` | Text and attachments, with a client idempotency key |
| `notifications` | In-app notifications |

### Moderation and administration

| Table | Purpose |
|---|---|
| `reports` | User reports against users or content |
| `audit_logs` | Append-only record of every administrative action |

### Advertising and sponsorship

| Table | Purpose |
|---|---|
| `sponsors` | Brands |
| `campaigns` | Advertising or sponsored journey, challenge, ride or event campaigns |
| `ads` | Creatives for the two approved placements: home feed and stories |
| `ad_events`, `ad_stats_daily` | Impressions and clicks, raw and rolled up per day |
| `sponsored_events`, `sponsored_event_participants` | Sponsored events and challenge progress |

### Creator monetisation (added 2026-12-09)

The original brief had no payments; the owner's feature-expansion brief of 2026-12-09 reversed that. All amounts are integers in minor units (paise) with a currency column. How the money moves is explained in `docs/MONETISATION.md`.

| Table | Purpose |
|---|---|
| `platform_settings` | Admin-editable settings (withdrawal minimum, hold days, price limits, tax rates, master switches) |
| `commission_programmes` | Commission schedules (platform share in basis points per revenue type), enrolment window, founding / default flags. Seeded with `founding` and `standard` |
| `creator_profiles` | One per creator: eligibility, attached programme and join date, KYC status with encrypted PAN / bank account |
| `payment_orders` | One attempt to collect money: payer, creator, purpose, amount, tax, gateway fee, refunded amount, status, idempotency key |
| `refunds` | Refunds requested or reported for an order |
| `payment_webhook_events` | Every gateway webhook event, stored once; the unique key makes processing idempotent |
| `ledger_entries` | **Append-only** creator ledger. A balance is the sum of a creator's rows per bucket (pending, available, paid out) |
| `payout_requests`, `payout_transactions` | Withdrawal requests (amount, TDS, net, financial year, status) and each transfer attempt at the payout provider |
| `subscription_plans`, `subscriptions` | A creator's monthly plan; one row per (subscriber, creator) with the price they joined at and the paid period |
| `live_sessions`, `live_viewers`, `live_comments` | Live broadcasts, who watched (and who was muted or removed), chat comments |

Existing tables changed: `posts.subscribersOnly` (exclusive content flag); new values on the notification-type and report-target enums.

## 3. Geographic data

| Column | Type | How it is maintained |
|---|---|---|
| `activities.route` | `geometry(LineString, 4326)` | Written by the processing pipeline |
| `activities.startLocation` | `geography(Point, 4326)` | Generated by PostgreSQL from `startLat` / `startLng` |
| `activity_stops.location` | `geography(Point, 4326)` | Generated from `lat` / `lng` |
| `group_live_locations.location` | `geography(Point, 4326)` | Generated from `lat` / `lng` |
| `privacy_zones.location` | `geography(Point, 4326)` | Generated from `lat` / `lng` |
| `groups.route` | `geometry(LineString, 4326)` | Written when a group is created or its route changes |

All have GiST spatial indexes. Because the point columns are generated, ordinary inserts and updates keep them correct without any application code.

Routes are also stored as Google-encoded polylines for cheap delivery:

- `activities.routePolyline` — the owner's full route.
- `activities.publicRoutePolyline` — the same route with hidden ends and privacy zones removed. **This is the only route geometry other people ever receive.**

## 4. GPS data at volume

A long motorcycle day can produce 20,000 to 40,000 samples, so `activity_points` is designed as a narrow, append-only table.

- **Raw and derived are separate.** Points are stored as recorded. Statistics, geometry, stops, segments, splits and the replay track live in their own tables and can be rebuilt from the points at any time. An activity is never stored as one unindexed JSON document.
- **Idempotent ingestion.** A unique index on `(activityId, seq)` lets a retried upload be inserted with `ON CONFLICT DO NOTHING`, so duplicates are impossible.
- **Two indexes only**: the unique `(activityId, seq)` and `(activityId, recordedAt)`. Every read is "all points of one activity in order".
- **Reads never touch raw points for lists.** Feeds, profiles and previews use the stored statistics and polylines.

### Growth plan

| Stage | Action |
|---|---|
| Launch | Single table as designed. Comfortable into the hundreds of millions of rows. |
| Growth | Convert `activity_points` to range partitions by month on `recordedAt` (declarative partitioning; the two indexes become per-partition). |
| Retention | After an activity has been processed and is older than a chosen age, thin raw points to the resolution of the derived track, or archive monthly partitions to object storage. This is a product decision to make before it is needed; nothing is deleted today. |

## 5. Search

`pg_trgm` GIN indexes on `users.username`, `users.name`, `posts.caption` and `hashtags.tag` give fast partial-match search without a separate search service. A dedicated search engine can be added later if relevance demands outgrow it.

## 6. Integrity rules in the database

- A user cannot follow or block themself.
- Latitude and longitude of GPS points must be in range.
- Emails and usernames are stored lower-case and are unique.
- One activity per `(userId, clientId)`, one message per `(conversationId, senderId, clientId)`: retried creates from a device never duplicate.
- One membership row per `(groupId, userId)`; one direct conversation per pair of users.

Money rules (added 2026-12-09):

- **`ledger_entries` is append-only.** A trigger (`waylo_forbid_change`) rejects every UPDATE and DELETE. Each row has a unique `dedupeKey`, so a money movement happens at most once.
- CHECK constraints: amounts positive; tax and refunds never exceed the order amount; payout net + TDS = amount; commission rates between 0 and 10 000 basis points.
- One payment order per `(payerId, idempotencyKey)`; one per gateway order id and per gateway payment id; one webhook event per `(provider, eventId)`.
- At most one default commission programme; at most one open live session per host; at most one open payout per creator (partial unique indexes).
- One subscription row per `(subscriberId, creatorId)`; one paid item per payment order.
- Money-bearing rows use `ON DELETE RESTRICT` towards users: an account with payments, ledger entries or payouts cannot simply be erased. Account deletion for such users needs a decided retention process (not built).

## 7. Migrations

- Migrations are **hand-written SQL** in `apps/api/prisma/migrations/<timestamp>_<name>/migration.sql`, applied with `npx prisma migrate deploy`.
- `prisma migrate dev` is not used: the PostGIS generated columns cannot be expressed in the Prisma schema, and the tool would try to remove them.
- Schema changes follow expand-then-contract (add first, switch code, remove later) so an application rollback never requires a schema rollback.
- In the cloud, migrations run as a one-off release task before the new version starts, never from each instance at boot.
- The automated test suite applies every migration to an empty database on each run, so a broken migration fails the build.

| Migration | Content |
|---|---|
| `20261208222957_init` | Original schema |
| `20261209000100_activity_public_route` | Privacy-trimmed route column |
| `20261209120000_creator_monetisation` | All monetisation tables, enums, constraints, the triggers and the two seeded commission programmes. Purely additive: new tables, one new column on `posts`, new enum values |
| `20261209150000_proposal_author_ip` | `proposal_versions.authorIp` (that table was dropped later the same day) |

A later migration of 2026-12-09 drops the Super Chat, gift and brand-collaboration tables, columns and enum values, removed at the owner's request. Migration: `20261209230000_remove_superchat_gifts_brands`.

## 8. Backups and recovery

Covered in `DEPLOYMENT_GUIDE.md`: automated daily snapshots with point-in-time recovery on the managed database, deletion protection in production, and a restore drill to run before launch.
