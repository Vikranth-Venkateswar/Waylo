# Waylo — External Dependencies

Every outside service the code actually uses, what it is for, what happens without it, and how far it has been verified.

**Current phase:** development and testing only. No domain, no email provider and no App Store or Play Store publishing yet. The backend runs on the owner's PC in Docker; the app is tested from an Android APK (and Expo Go on iPhone) on the same Wi-Fi. Nothing below has been purchased or deployed.

## Summary

| Service | Needed now | Paid account | Works without it | Verified against the real service |
|---|---|---|---|---|
| PostgreSQL + PostGIS | Yes (local Docker) | No, locally | No | Yes, locally |
| Redis | Yes (local Docker) | No, locally | No | Yes, locally |
| S3-compatible storage | Yes (local Docker) | No, locally | Media upload fails | Local stand-in only; real AWS S3 not used |
| Google Maps SDK (mobile) | Optional | Billing account required for a key | Yes, built-in map | No key has been used |
| Google Maps server APIs | Optional | Same | Yes, reduced | No key has been used |
| Email (SMTP) | No | Depends on provider | Yes, emails are logged only | Local test inbox only |
| SMS | No | — | Not implemented | — |
| Push: FCM | Optional | No (Firebase is free for push) | Yes, no push | No credentials have been used |
| Push: APNs | Later | Apple Developer Program | Yes, no push | No credentials have been used |
| Push: Expo | Optional | No | Yes | Stand-in endpoint only |
| ffmpeg | Optional | No | Yes, videos unprocessed | Not installed here; untested |
| NestJS Observe | Optional | Free tier | Yes, no telemetry | Not linked |
| Expo / EAS | Expo Go: yes | Free tier for now | — | Expo Go on iPhone used; EAS builds not run |
| AWS (hosting) | No | Yes | — | No account used; Terraform never applied |
| Razorpay (payments) | No (test provider locally) | Yes, business account with KYC | Yes: test provider in development; paid features off (503) otherwise | **Never.** No account, no keys |
| RazorpayX (creator payouts) | No | Yes, current account | Withdrawals can be requested and approved but not sent | **Never** |
| LiveKit (live video) | No | Cloud plan or own server | Yes: live sessions without video | **Never.** Token format unit-tested only |
| Google Play Billing / Apple In-App Purchase | Before store release of paid digital features | Store accounts | — | Not integrated |
| KYC / PAN / bank verification provider | No | Yes | Yes: manual review by an admin | Not integrated |

---

## 1. PostgreSQL with PostGIS

- **Used for:** all application data. PostGIS stores routes and locations; `pg_trgm` powers name search.
- **Configured by:** `DATABASE_URL`.
- **Without it:** the API does not start.
- **Now:** `postgis` container from `infra/docker-compose.dev.yml` on port 54329. Free.
- **Later:** a managed PostgreSQL that allows the PostGIS extension (billing needed).
- **Verified:** migrations applied and the automated tests run against the local container. No managed database has been used.

## 2. Redis

- **Used for:** rate limits, background job queues (BullMQ), latest live positions of a group ride, Socket.IO fan-out between API instances, the Google response cache and the Google daily request counter.
- **Configured by:** `REDIS_URL`.
- **Without it:** the API does not become ready.
- **Now:** local container on port 6380. Free.
- **Verified:** locally, single API instance. Fan-out across several instances has not been exercised.

## 3. Object storage (Amazon S3 or compatible)

- **Used for:** photos, videos, avatars, covers, ad images. The phone uploads straight to storage with a signed address; the API never receives the file body.
- **Configured by:** `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, optional `MEDIA_CDN_URL`.
- **Without it:** everything else works; media uploads fail. If the `S3_*` block is empty the API targets real AWS.
- **Now:** `adobe/s3mock` container on port 9100 (bucket `waylo-media`). It does not check signatures or enforce bucket policies, so it proves the upload flow, not AWS permissions.
- **Later:** an S3 bucket, optionally behind CloudFront (billing needed). Uploading ad images from the admin dashboard additionally needs a bucket CORS rule allowing `PUT` from the dashboard's address.
- **Verified:** local stand-in only. Real S3, CloudFront and bucket CORS are untested.

## 4. Google Maps Platform

Google Maps is the chosen provider. Three separate keys are used, each restricted to its own platform and APIs. All need a Google Cloud project with a billing account attached, even while usage stays inside the free allowances.

**No Google key has been supplied, so nothing in this section has been tested against Google.**

### 4a. Mobile map display

| API | Key variable | Used for |
|---|---|---|
| Maps SDK for Android | `GOOGLE_MAPS_ANDROID_API_KEY` (mobile build) | Map tiles on Android |
| Maps SDK for iOS | `GOOGLE_MAPS_IOS_API_KEY` (mobile build) | Map tiles on iOS |

- **Without a key:** the app draws routes on its built-in map canvas. GPS recording, statistics and live sharing are unaffected, because tracking does not depend on map rendering.
- Keys take effect only in an installed build, not in Expo Go.

### 4b. Server-side APIs

One server key, `GOOGLE_MAPS_SERVER_KEY`, kept only in the API's environment. Calls made by `apps/api/src/modules/maps/maps.service.ts`:

| API to enable | Used for | Without the key |
|---|---|---|
| Geocoding API | Place names for an activity's start and end; address lookup | Place names stay empty |
| Routes API (`computeRoutes`) | Planned route of a group ride, once per create or route edit | Straight lines through the checkpoints |
| Roads API (`snapToRoads`) | Optional tidy-up of a finished route | Route stays as recorded |
| Elevation API | Optional elevation fill-in for a finished route | Elevation comes only from the device's own readings |

- The legacy Directions API and the Places API are **not** called.
- **Cost controls as coded:** responses are cached in Redis; requests stop for the day at `GOOGLE_MAPS_DAILY_REQUEST_CAP` (default 2000); Roads and Elevation are limited to a few requests per activity; nothing is requested per GPS sample. With no key, no request is made at all.

## 5. Email (SMTP)

- **Used for:** email verification and password reset links.
- **Configured by:** `MAIL_PROVIDER`, `MAIL_FROM`, `SMTP_*`.
- **Without it (`MAIL_PROVIDER=console`, the default):** nothing is sent; the message is only written to the local log. Sign-in works because `REQUIRE_VERIFIED_EMAIL` defaults to `false`. Password reset by email cannot reach a real inbox.
- **Now:** optional local test inbox (Mailpit, SMTP 1025, web page on port 8025). Free.
- **Later:** any SMTP provider plus a domain to send from.
- **Verified:** not against a real email provider.

## 6. SMS / OTP

- **Not implemented.** The configuration accepts `SMS_PROVIDER` and `TWILIO_*`, but no code sends SMS and no sign-in flow uses a phone code. Nothing to obtain.

## 7. Push notifications

One push is sent per new notification through the provider the device registered with (`apps/api/src/modules/notifications/push/push.adapters.ts`). Pushes never contain message text.

| Provider | Used for | Needs | Without it |
|---|---|---|---|
| Firebase Cloud Messaging | Android (and iOS through Firebase) | `FCM_SERVICE_ACCOUNT_BASE64`; a free Firebase project | Devices registered with `fcm` are skipped |
| Apple Push Notification service | iOS directly | `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_KEY_BASE64`, `APNS_BUNDLE_ID`; paid Apple Developer Program | Devices registered with `apns` are skipped |
| Expo push service | Expo Go and Expo push tokens | Nothing (`EXPO_ACCESS_TOKEN` optional) | Always available |

- **Without any of them:** notifications still appear inside the app and arrive live over the socket while the app is open. Only alerts to a closed or locked app are missing.
- **Verified:** the FCM and APNs adapters have never been run against the real services. The Expo adapter was tested only against a stand-in for Expo's endpoint.

## 8. ffmpeg

- **Used for:** video poster image, 720p rendition and removal of metadata embedded in the video file.
- **Configured by:** on the system path, or `FFMPEG_PATH`.
- **Without it:** videos are accepted and become `ready` with the note `video_not_transcoded`; they are stored as uploaded, with no poster and with their embedded metadata intact. Images are unaffected (processed by `sharp`, bundled).
- **Verified:** ffmpeg is not installed on this machine. The fallback is tested; the transcode path is written but **untested**. The production container image must include ffmpeg.

## 9. NestJS Observe (optional monitoring)

- **Used for:** traces, errors, logs and metrics of the API.
- **Configured by:** `OBSERVE_APP_KEY`, `OBSERVE_APP_SECRET`, written by `npx @nestjs/observe link`.
- **Without it:** no telemetry leaves the API. Nothing else changes.
- **Verified:** not linked.

## 10. Expo and EAS

- **Used for:** the mobile toolchain. Expo Go runs the app on a phone during development; EAS Build produces installable and store builds in the cloud.
- **Now:** Expo Go with a free Expo account. Android APKs are built locally with Gradle, which needs no Expo service.
- **Limits in Expo Go:** no background GPS and no Google map tiles; both need an installed build.
- **Later:** EAS builds for iOS need the paid Apple Developer Program. `apps/mobile/eas.json` exists but no EAS build has been run.
- **Verified:** the app runs in Expo Go on the owner's iPhone. No iOS build has been signed or installed.

## 11. Hosting (AWS) — prepared, not used

- **Prepared:** container image, Terraform for staging and production, and GitHub workflows (`infra/terraform`, `.github/workflows`, [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md), [COST_ESTIMATE.md](COST_ESTIMATE.md)).
- **Status:** no AWS account has been used. Terraform has been validated but never planned or applied; the workflows have never run. Every resource in it needs the owner's billing approval first.
- **Not needed** while the backend runs on the PC.

## 12. Creator monetisation services (added 2026-12-09) — written, none configured

The owner's feature-expansion brief of 2026-12-09 added paid creator features, reversing the earlier "no payments" rule. The services below are what those features need in production. **No account exists for any of them and none has been exercised.** In development a built-in test provider stands in for payments and payouts and moves no money. Details and checklists: `docs/MONETISATION.md`.

### 12a. Razorpay — payments

- **Used for:** subscription billing (monthly mandates), refunds, dispute notifications.
- **Configured by:** `PAYMENTS_PROVIDER=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and a webhook registered at `POST /api/v1/payments/webhooks/razorpay`.
- **Without it:** with `PAYMENTS_PROVIDER=none` every route that would take money answers 503. With `mock` (development only, refused in production) the whole flow runs with signed test webhooks and no money.
- **Verified:** only the test provider. The Razorpay adapter was written from the public API reference and has never called Razorpay. The mobile app has no Razorpay checkout SDK. Any other gateway can be added by implementing the same `PaymentProvider` interface.

### 12b. RazorpayX — payouts to creators

- **Used for:** bank transfers of approved withdrawals, with confirmation by webhook.
- **Configured by:** `PAYOUT_PROVIDER=razorpayx`, the Razorpay keys, `RAZORPAYX_ACCOUNT_NUMBER`. Needs `PAYMENTS_PROVIDER=razorpay` too, because payout webhooks arrive on the payments webhook.
- **Without it:** creators can request withdrawals and an admin can approve them, but nothing is sent and nothing is marked paid.
- **Verified:** only the test provider.

### 12c. LiveKit — live video

- **Used for:** carrying the video and audio of live sessions (WebRTC). The API only issues access tokens and closes rooms.
- **Configured by:** `STREAMING_PROVIDER=livekit`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`. The mobile app also needs the LiveKit React Native SDK in a development build.
- **Without it:** live sessions, chat and viewer counts work; no video is carried and the API and app say so.
- **Verified:** token format unit-tested. Never connected to a LiveKit server. Recording is not implemented.

### 12d. Google Play Billing and Apple In-App Purchase

- **Used for:** the stores generally require their own billing for digital goods used in the app (subscriptions to exclusive content). Verify the current rules on the official policy pages.
- **Status:** not integrated. The paid digital features must not be shipped to the stores as they are. See `docs/MONETISATION.md`, section 9.

### 12e. KYC / PAN / bank-account verification provider

- **Used for:** automatic PAN validation and bank "penny-drop" checks before payouts.
- **Status:** not integrated. An admin reviews and verifies KYC by hand. A `KycVerifier` interface exists for adding a provider.

## 13. Not used

No analytics SDK, advertising network SDK, or map provider other than Google is used anywhere in the code. Ads and sponsored events are served by Waylo's own API.
