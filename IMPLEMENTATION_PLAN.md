# Waylo — Implementation Plan and Progress

The plan for taking Waylo from an approved UI prototype to a system ready for controlled beta testing, and the status of each phase. Status values are only ever "Done" when the work was executed and its tests ran; see `TESTING_REPORT.md` for evidence.

_Last updated: 9 December 2026._

## Guiding rules

1. The approved UI is preserved. Screens change only where real functionality requires it.
2. Build everything that can be built without external credentials. Every integration reads its credentials from environment variables, has a safe fallback, and is documented in `OWNER_ACTION_CHECKLIST.md`.
3. Nothing is deployed and no paid resource is created without the owner's approval.
4. No test is reported as passed unless it was run.
5. Only the approved business model is implemented: a free app, labelled ads in the home feed and stories, and brand-sponsored journeys, challenges, rides and events.

## Phases

| # | Phase | Scope | Status |
|---|---|---|---|
| 0 | Audit | Inspect the repository; record architecture, gaps and debt (`PROJECT_AUDIT.md`) | Done |
| 1 | Foundation | API project, configuration validation, database schema and migrations (PostGIS), Redis, security pipeline, shared access rules, local Docker stack, test harness | Done |
| 2 | Authentication | Registration, sign-in, rotating refresh tokens, email verification, password reset, deactivation, deletion and purge | Done |
| 3 | Social | Profiles, follows, blocks, posts, comments, likes, saves, feed, explore, reels, stories, search, hashtags, communities | Done (backend + app wiring) |
| 4 | Activity tracking | Lifecycle, GPS ingestion, processing engine, stops, segments, splits, replay, analytics, records, privacy trimming | Done; real-phone GPS untested |
| 5 | Maps | Google Maps Platform: server-side geocoding, routes, roads, elevation; mobile map provider behind the existing abstraction | Built; untested without a Google key |
| 6 | Groups and realtime | Group rides, invitations, live location over Socket.IO, separation alerts, emergency alerts, summaries | Done (backend + app wiring); untested on a device |
| 7 | Messaging and notifications | Direct, group and ride chat; in-app notifications; push through FCM and APNs | Done except push delivery (no credentials) |
| 8 | Media | Presigned uploads, validation, image and video processing, CDN delivery, deletion | Done; video transcoding untested (no ffmpeg locally) |
| 9 | Advertising and sponsorship | Labelled ads, sponsors, campaigns, sponsored events and challenges, reporting | Done |
| 10 | Administration | Admin API with role-based access and audit log; admin dashboard | Done |
| 11 | Mobile integration | API client, secure tokens, real GPS engine with offline buffer and background tracking, Google Maps, wiring every screen to the API | Built; device testing pending |
| 12 | Infrastructure | Dockerfile, Terraform for AWS, CI/CD, backups, monitoring, cost estimate | Written; nothing deployed |
| 13 | Verification | Full automated test run, production-mode boot, mobile builds, device testing | Partly done: see TESTING_REPORT.md |
| 14 | Hand-over | Owner action checklist, environment template, launch readiness | Done: see OWNER_ACTION_CHECKLIST.md |

## Progress log

### Phase 0 — Audit
- **Completed**: full repository inspection; `PROJECT_AUDIT.md`.
- **Finding**: no backend existed; all data and GPS were simulated; the repository root is not under version control.

### Phase 1 — Foundation
- **Completed**: NestJS 12 API (`apps/api`); environment validation; Prisma schema with 55 tables; PostGIS generated columns, spatial and trigram indexes; Redis; global authentication, rate limiting, validation and error handling; `AccessService` for privacy rules; Docker Compose stack (PostGIS, Redis, S3 mock, mail catcher); per-file test databases cloned from a migrated template.
- **Tests executed**: 5 unit tests (geographic maths) — 5 passed.
- **Verified**: the built API boots in production mode with database-backed token storage; `/health` and `/ready` respond.

### Phase 2 — Authentication
- **Completed**: every endpoint listed in `API_SPECIFICATION.md` under Auth.
- **Tests executed**: 14 end-to-end tests against the real database — 14 passed (registration, duplicate handling, validation, identical answers for wrong password and unknown email, protected routes, refresh rotation and reuse detection, sign-out, email verification, password reset, password change, deactivation, deletion and purge, readiness).
- **External dependency**: an email provider for real delivery (messages are captured locally until then).

### Phase 3 — Social
- **Completed**: profiles, settings, privacy zones, follows, blocks, posts, comments, likes, saves, shares, feeds, reels, stories, search, hashtags, communities. App wired in live mode for everything that has a screen.
- **Tests executed**: users, social and communities end-to-end files, part of the 227-test combined run (all passed).
- **Remaining**: no app screens for communities or story creation (not in the approved UI); feeds load the first 50 items.
- **Known issues**: `liveLocationAudience` and `allowMentions` have no server setting; post views are not de-duplicated.

### Phase 4 — Activity tracking
- **Completed**: lifecycle, idempotent GPS batch ingestion, processing engine (distance, moving time, stops, segments, splits, elevation), replay, analytics, records, privacy trimming of routes shown to others. Changing "hide route ends" or a privacy zone rebuilds public routes before the request returns.
- **Tests executed**: 58 unit tests (geo + engine) and 45 end-to-end tests, all passed; a scripted real trip over HTTP against the running backend.
- **Remaining**: real-phone recording outdoors, background recording, battery behaviour.
- **Known issues**: processing runs synchronously on finish; no comments on activities.

### Phase 5 — Maps
- **Completed**: server-side Geocoding, Routes, Roads and Elevation behind a cache and a daily cap; mobile Google map behind the existing map component with the vector canvas as fallback; separate keys per platform, none in the JS bundle.
- **Tests executed**: only the no-key fallbacks.
- **External dependency**: Google Maps keys (checklist section A). **No live Google call has ever been made.**

### Phase 6 — Groups and realtime
- **Completed**: group rides, invitations, requests, live location over Socket.IO with opt-in sharing, emergency alerts, HTTP fallback. App wired: lists, dashboard, create, live map, sharing toggle, SOS.
- **Tests executed**: groups (11) and realtime (22, real socket connections) end-to-end; a 75-check script driving the app's client code against the running backend.
- **Remaining**: device testing; background location sharing (foreground only today); multi-instance fan-out never exercised.

### Phase 7 — Messaging and notifications
- **Completed**: direct, group and ride chat, message requests, read and delivered state, typing; in-app notifications; push adapters for FCM, APNs and Expo.
- **Tests executed**: messages (13) and notifications (10) end-to-end.
- **External dependency**: Firebase and Apple credentials. Push has never been sent; the app does not register device tokens yet.

### Phase 8 — Media
- **Completed**: presigned uploads, file-signature validation, image processing, deletion; video accepted with transcoding when ffmpeg is present.
- **Tests executed**: 12 end-to-end tests. Video transcoding untested (no ffmpeg on this PC).

### Phase 9 — Advertising and sponsorship
- **Completed**: labelled ads for home feed and stories only, impression and click tracking with de-duplication, sponsors, campaigns, sponsored events and challenges. No placement exists for tracking, map or safety screens.
- **Tests executed**: 20 end-to-end tests.

### Phase 10 — Administration
- **Completed**: 49 admin routes with role checks and an audit log; dashboard in `apps/admin`; seed script.
- **Tests executed**: admin (25) and moderation (8) end-to-end; one headless-browser pass of the dashboard by its author.

### Phase 11 — Mobile integration
- **Completed**: API client with secure token storage and refresh, live-mode auth, GPS engine with on-device buffer and upload queue, Google Maps support, all screens with a backend counterpart wired; demo mode unchanged.
- **Tests executed**: typecheck clean; 115 unit tests passed.
- **Remaining**: device testing (see `LAUNCH_READINESS.md`); lint fails in the frozen prototype screens.

### Phase 12 — Infrastructure
- **Completed**: Dockerfile, Terraform for AWS, CI/CD workflows, deployment guide, cost estimate.
- **Tests executed**: `terraform validate`, workflow lint, image rebuilt from the final code and booted in production mode locally (`/ready` OK).
- **Remaining**: nothing has been planned, applied or run in the cloud.

### Phases 13 and 14 — Verification and hand-over
See `TESTING_REPORT.md`, `LAUNCH_READINESS.md` and `OWNER_ACTION_CHECKLIST.md`.

