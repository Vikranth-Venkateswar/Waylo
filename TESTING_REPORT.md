# Waylo — Testing Report

Date: 2026-12-09. Machine: the owner's Windows PC (Node 22.14, Docker dev stack).

This report lists only checks that were actually executed, who executed them, and what was **not** tested. "Integrator" means the final combined run on this machine after all workstreams were merged. "Workstream" means the run made by the workstream that built the feature, before the merge.

> **Update, 2026-12-09 (feature expansion).** Sections 1–5 describe the runs made before the creator-monetisation features were added. Section 6 is the run made after. Where the two differ, section 6 is the current state of the backend.

## 1. Backend (apps/api)

### Combined run by the integrator

| Check | Command | Result |
|---|---|---|
| Typecheck | `npx tsc --noEmit` | 0 errors |
| Unit tests | `npx vitest run` | 58 passed, 0 failed (2 files: geo maths, activity engine) |
| End-to-end tests | `npx vitest run --config ./vitest.config.e2e.ts` | 227 passed, 0 failed (13 files) |
| Production build | `npm run build` | succeeded |
| Local start | `node dist/main.js` | `/ready` reports database up, Redis up, reachable on the PC's Wi-Fi address |
| Real trip flow over HTTP | script: register → create → start → 300 GPS points → finish → read → records → analytics | all calls succeeded; 2.99 km / 598 s computed from the samples |

After the combined run, one test in `test/activities.e2e-spec.ts` was changed to create and delete a privacy zone through the real endpoints. That file was re-run alone: 45 passed. The full suite was not re-run after that single-file change.

The end-to-end tests run the real application against a real PostgreSQL + PostGIS database (a fresh copy per test file), real Redis and a local S3-compatible store.

### End-to-end files

| File | Area | Tests (workstream count) |
|---|---|---|
| `auth.e2e-spec.ts` | registration, sign-in, refresh rotation, verification, reset, deletion | 14 |
| `users.e2e-spec.ts`, `social.e2e-spec.ts`, `communities.e2e-spec.ts` | profiles, follows, blocks, posts, comments, feeds, stories, search, communities | 47 |
| `activities.e2e-spec.ts` | lifecycle, GPS ingestion, statistics, stops, privacy trimming, analytics | 45 |
| `groups.e2e-spec.ts` | group rides and membership | 11 |
| `realtime.e2e-spec.ts` | live location, sharing, emergencies over real Socket.IO connections | 22 |
| `messages.e2e-spec.ts` | conversations, requests, read state | 13 |
| `notifications.e2e-spec.ts` | notifications, devices, push adapters against a stand-in | 10 |
| `media.e2e-spec.ts` | presigned upload, validation, processing | 12 |
| `ads.e2e-spec.ts` | ad serving, tracking, sponsored events | 20 |
| `moderation.e2e-spec.ts` | reports | 8 |
| `admin.e2e-spec.ts` | admin API, role checks on all 49 admin routes, audit log | 25 |

### Earlier, not repeated after the merge

- Docker image: rebuilt from the final code by the integrator and booted with `NODE_ENV=production` against the local database and Redis: `/ready` reported both up, `/docs` returned 404 as intended in production, logs are JSON. The test container was removed afterwards.
- `terraform validate` and `actionlint` on the workflows: passed in the infrastructure workstream. Nothing was planned or applied; no workflow has run on GitHub.

## 2. Admin dashboard (apps/admin)

Workstream run only: typecheck and production build passed; a headless-browser pass covered sign-in, all ten pages, user and report dialogs, sponsor create/delete, moderator menu and refusal of a non-staff account. No automated UI test suite exists. Not re-run by the integrator.

## 3. Mobile app (apps/mobile)

| Check | Who | Result |
|---|---|---|
| `npx tsc --noEmit` | integrator | 0 errors |
| `npx vitest run` | integrator | 115 passed, 0 failed (10 files: GPS filter, live stats, stop detector, recorder, sync queue, HTTP client, social mapping and upload, realtime session, outbox, live state) |
| `npx expo export` Android, demo and live mode | workstreams | both bundled |
| `npx expo-doctor` | workstream | 20/20 |
| Social endpoints script against the PC backend | workstream | 47 checks passed |
| Groups / realtime / messaging script against the PC backend (drives the app's own HTTP client and socket session from Node) | workstream | 75 checks passed |
| `npx expo lint` | workstream | **fails**: about 130 errors in the approved prototype screens (mostly React Compiler rules on animation refs). Left as is because the UI is frozen. |
| Android release APK, live mode | integrator | see section 4 |

## 4. Device testing

See `LAUNCH_READINESS.md` for the current state of the APK build and what was observed on the emulator. Anything not listed there as observed has not been run on a device.

## 5. Not tested

| Area | Why |
|---|---|
| Google Maps rendering on a phone; geocoding, routing, road snapping, elevation | No Google Maps key has been supplied. The code paths exist; the fallbacks (vector canvas, empty place names, straight-line routes) are what was exercised. |
| Push notifications (FCM, APNs) | No Firebase or Apple credentials. Adapters report "unconfigured" and send nothing. The app never registers a device token. |
| Real GPS on a physical phone: background recording, the Android foreground service, permission prompts, battery use, accuracy | Needs the APK on a real phone outdoors. |
| iOS build, signing, TestFlight | No Apple Developer account. Nothing was built or signed for iOS. The iPhone has only run the demo mode inside Expo Go. |
| Video transcoding and metadata stripping | ffmpeg is not installed on this PC. Videos are accepted as uploaded, with a note. |
| Email delivery through a real provider | Local capture only (Mailpit / console). |
| SMS | No code sends SMS. |
| AWS deployment | Nothing deployed. Terraform never planned or applied. |
| Multi-instance behaviour (Socket.IO fan-out through Redis across instances) | Only one instance has ever run. |
| Load, performance and security penetration testing | Not done. |
| Moderator removal followed by reads across every module | Covered per module and by code review of the read filters; no single cross-module test. |
| Socket token expiry mid-connection; scheduled sweep timers | Logic unit-called in tests; the timers themselves are off in tests. |

## 6. Feature expansion: creator monetisation (2026-12-09)

Subscriptions and exclusive content, live sessions with Super Chats and gifts, brand contracts and partnership badges, founding-creator programme, wallet, KYC, payouts, monetisation admin. Every payment in these tests goes through the built-in **test provider**, which signs its webhooks like a real gateway but moves no money.

> **Later on 2026-12-09 the owner asked for Super Chat, live gifts and brand collaborations (contracts, partnership badges) to be removed.** The results below are the record of the run before that removal; the tests for those features (`test/brands.e2e-spec.ts`, the Super Chat and gift parts of `test/live.e2e-spec.ts`, `brandLogic.test.ts`) no longer exist. See "Removal of Super Chat, gifts and brand collaborations" at the end of this section.

### Combined run by the integrator (after all workstreams merged)

| Check | Command | Result |
|---|---|---|
| Typecheck | `npx tsc --noEmit` | 0 errors |
| Unit tests | `npx vitest run` | 74 passed, 0 failed (4 files) |
| End-to-end tests | `npx vitest run --config ./vitest.config.e2e.ts` | 349 passed, 0 failed (19 files) |
| Production build | `npm run build` | succeeded |
| Seed | `npm run db:seed` | completed against the local development database |
| Local start | `node dist/main.js` | `/ready` reports database up, Redis up |
| Live check over HTTP against the running backend | script: demo creator enables a ₹99 plan → second user subscribes → test payment → read status → read wallet → read profile → install starter gifts | subscription `active`; creator wallet 6,930 paise pending (70 % of ₹99, regular rate); profile shows the plan price; 7 starter gifts created |

Two things about that run:

- The first full end-to-end run failed in 6 files with "too many clients": 19 test files each start the whole application with its own database connections, which exceeded PostgreSQL's connection limit. This was a test-harness limit, not an application fault. The e2e configuration now runs at most 6 files at a time (`maxWorkers: 6`); the 349 / 349 result is from the run after that change.
- After the full run, four files were changed (suspending a creator now stops subscription renewals; profile badges merge overlapping contracts; the brands test additionally checks that the profile agrees with the badge endpoint) and four files were re-run together: brands, subscriptions, monetisation-admin and users, 87 passed. The full suite was not re-run after that.

### New test files (counts as reported by the workstream that wrote each; all are included in the 349 / 74 totals)

| File | Area | Tests |
|---|---|---|
| `src/modules/monetisation/money.spec.ts` (unit) | commission rates, split arithmetic, included tax, refund reversal, financial year | 13 |
| `test/payments.e2e-spec.ts` | orders, signed webhooks, forged and replayed webhooks, idempotency keys, amount mismatch, 70 % and 80 % shares, founding rate kept after the window closes, refunds, append-only ledger, hold period, chargeback, payment history | 10 |
| `test/subscriptions.e2e-spec.ts` | plan rules, subscribe → active only after the webhook, renewal, cancel and expiry, refund and chargeback revocation, price change, locked and unlocked posts for stranger / subscriber / ex-subscriber / author, no caption or media leaks, management access control | 30 |
| `test/live.e2e-spec.ts` | eligibility, start / join / comment / like / end over real sockets, blocked and removed viewers, hidden comments, viewer counts, interruption, Super Chat visibility and shares, gift pricing, refunds, moderation and admin access control | 24 |
| `src/modules/live/streaming/livekit.provider.spec.ts` (unit) | LiveKit token shape and signature only | 3 |
| `test/brands.e2e-spec.ts` | brand verification, schedule validation, negotiation, stale-version and wrong-turn refusals, frozen contract (database trigger), badge before / after payment and after end, cancel, dispute, suspension, founding vs regular commission, instalments, refunds, third-party access, admin-only actions | 25 |
| `test/wallet.e2e-spec.ts` | apply / approve, rates, KYC validation, encryption at rest and masking, payout rules, full payout lifecycle through signed webhooks (paid, failed, reversed), duplicate webhook, concurrent requests, cancel, TDS | 17 |
| `test/monetisation-admin.e2e-spec.ts` | role checks and audit entries on admin routes, settings validation, programme changes not altering existing entries, adjustments, no manual "mark paid" route | 16 |

### Mobile and admin dashboard

Run on 2026-12-09 after all mobile and admin work was merged.

| Check | Command / method | Result |
|---|---|---|
| Mobile type-check | `npx tsc --noEmit` (apps/mobile) | 0 errors |
| Mobile unit tests | `npm test` (apps/mobile) | 169 passed, 0 failed (15 files; new: `subscriptions.test.ts`, `creatorLogic.test.ts`, `brandLogic.test.ts`, `money.test.ts`, `stream.test.ts`) |
| Mobile lint on changed files | `npx eslint <file>` per workstream | no new errors; older React-Compiler errors in `PostCard.tsx`, `ReelViewerScreen.tsx`, `CreatePostScreen.tsx` remain on lines not written in this expansion |
| Admin dashboard | `npm run build` (apps/admin: `tsc --noEmit && vite build`) | succeeded; pages not exercised against a running API |
| Account purge with retained payment records (fix found during this work) | `test/auth.e2e-spec.ts`, `admin.e2e-spec.ts`, `media.e2e-spec.ts` | 52 passed. A deleted account that has payments, ledger entries, payouts or contracts is now anonymised instead of deleted, and no longer stops the purge of other accounts |
| New `Waylo-live.apk` on the Android emulator (x86_64), against this PC's backend | launch → home feed → creator profile → Subscribe → test checkout → own profile → Creator hub → Explore → Live hub | All screens opened. The subscription became active only after the server confirmed the test payment ("Subscribed · Renews Jan 9, 2027"). Explore shows no Trending tags, Popular reels or Creators to follow. Live hub refused go-live for an unapproved account |
| Crash found on the emulator and fixed | opening a profile whose post has no media rows | `MediaView` read `media.uri` of a missing item and closed the app; it now draws an empty tile. Rebuilt and re-checked |

Not run on a device: going live (no video provider), KYC and payout screens, locked-post views, composing an exclusive post, light theme. Nothing was run on a physical phone.

### Not verified in this expansion

| Area | Why |
|---|---|
| Razorpay (orders, subscriptions, refunds, disputes, webhooks) | No account or keys. The adapter has never made a request to Razorpay |
| RazorpayX payouts | No account. Only the test payout provider was exercised |
| A user paying on an abandoned earlier subscription checkout | Cannot occur with the test provider; must be checked in the Razorpay sandbox |
| LiveKit video, room teardown | No server. Only the token format is unit-tested. The mobile app has no video SDK |
| Recording of live sessions | Not built |
| Bucket / CDN rule that keeps exclusive media (`x/` prefix) private | The local storage stand-in has no access rules. Tested instead: exclusive files are stored under `x/`, only entitled viewers receive signed links, nobody else receives a link, key or media id |
| Exclusive video posts | No ffmpeg on this PC; images only |
| KYC in production without `PII_ENCRYPTION_KEY` (the 503 path) | Tests run outside production mode |
| `PAYOUT_PROVIDER=none` (approved but not sent) | Tests use the test payout provider |
| App-store billing | Not built |
| Scheduled timers (earning release, subscription expiry, live sweep) on a real clock | Their logic was called directly in tests with shifted times |
| Several API instances running the timers at once | Only one instance has ever run |
| Docker image | Not rebuilt since the expansion |

### Removal of Super Chat, gifts and brand collaborations (2026-12-09)

Removed at the owner's request: Super Chat, live gifts, brand accounts, proposals, contracts, deliverables, disputes, contract payments, partnership badges and creator collaboration settings. The code was deleted, not hidden. A source backup from before the removal is at `C:\wb\backup-before-removal-2026-12-09`.

| Check | Command | Result |
|---|---|---|
| Mobile type-check | `npx tsc --noEmit` (apps/mobile) | 0 errors |
| Mobile unit tests | `npm test` (apps/mobile) | 153 passed, 0 failed (14 files). Down from 169 because `brandLogic.test.ts` and the Super Chat / gift tests in `stream.test.ts` were deleted with the features |
| Mobile lint on changed files | `npx eslint` on the live, creator, navigation, services and changed screens | 0 errors; 3 older warnings in untouched lines |
| Admin dashboard | `npm run build` (apps/admin) | succeeded |
| API, database migration | `prisma migrate deploy` of `20261209230000_remove_superchat_gifts_brands` on the dev DB, schema diff clean; API `tsc` 0 errors, lint 0 errors, unit 73/73, e2e 316/316 (18 files) | passed; removed endpoints (`/gifts`, `/brands/*`, `/live/super-chats/*`, `/collaborations`) return 404 on the running server |

The Android APK has not been rebuilt since this removal; the current `Waylo-live.apk` still shows the removed features.
| Anything on a physical phone | Not run |
| Load, performance and security testing of the payment paths | Not done |
