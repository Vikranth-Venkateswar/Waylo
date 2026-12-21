# Waylo — Launch Readiness

Date: 2026-12-21 (replaces the 2026-12-09 version).

**Verdict: ready for the owner and a few trusted testers on Android, against the hosted test backend. Not ready for a public launch, and not ready to take real money.** Each gap is listed below; nothing is marked done without having been run.

## Deadline first

| What | When | Why it matters |
|---|---|---|
| Render **free database** expires | About **2027-01-09** (created 2026-12-10; Render deletes free databases after their trial; check the exact date in the Render dashboard) | Every account, ride, post, booking and order on the test backend is deleted with it. Take a backup, then upgrade to a paid plan (`basic-256mb`) or move to another Postgres host. Paid: owner's decision |

## What exists today

| Piece | Where | State |
|---|---|---|
| Backend (API) | https://waylo-api.onrender.com/api/v1 (Render, Singapore, blueprint `render.yaml`) | HTTPS. Deploys on every push to `main`. **Free plan: sleeps after ~15 min idle**, first request then takes about a minute and live-map connections drop. Payments, payouts: test provider (`mock`). Email: written to the server log, not sent. Push: no Firebase credentials yet |
| Database / cache | Render Postgres 16 (free) and Redis (free, not persisted) | See the deadline above. No backups on the free plan. Not reachable from outside Render (`ipAllowList: []`) |
| Photos | Cloudflare R2 bucket `waylo-media` | Working |
| Android app | `Waylo-beta.apk` on the Desktop | Live mode against Render. Contains Google Maps. Since 2026-12-21: signed with the private upload key (see "Signing" below), code shrinking on, push support built in but switched off until a Firebase file is added |
| iPhone | Expo Go only | No iOS build exists. Push does not work in Expo Go |
| Partner website | https://waylo-api.onrender.com/partners/ | Stays, gear and experiences listings, bookings, gear orders (cash on delivery), analytics. Partners see earnings but cannot withdraw yet |
| Admin dashboard | `apps/admin` | Runs on this PC only |

## What has been checked

- **Automated tests**: API 97 unit + 355 end-to-end (last full run 2026-12-19; the notification and message suites re-run 2026-12-21 after the push change, 23 passed). Mobile 204 unit tests and type check pass. Mobile lint: **0 errors** (was about 130; fixed 2026-12-21).
- **Android emulator** against Render: sign-in, feed, Explore, stay detail, My bookings, Live Map with Google tiles, trip set-up, notifications, messages, partner booking flow, analytics counting a view.
- **Partner website** end to end on this PC and smoke-tested on Render.

**Not yet run on a physical phone**: recording a trip with real GPS, background recording and battery use, two-phone group rides, live location sharing, SOS, chat between two people, push delivery. These are the most important tests still missing.

## Signing (since 2026-12-21)

- Release APKs are signed with a private **upload key** kept outside the repo in `C:\Users\Vikranth\waylo-keys\` (key store + password file + README). Back both files up somewhere private. Google Play App Signing can reset a lost upload key, but it takes days.
- The build finds the key through `~/.gradle/gradle.properties`; other machines fall back to the debug key. See `ENVIRONMENT_VARIABLES.md`, "Android release signing".
- **Anyone who installed an older Waylo APK must uninstall it once** before installing a build signed with the new key (Android refuses an update from a different key). They will need to sign in again.

## Turning push notifications on (free)

The server and the app are ready; two files are missing.

1. Create a Firebase project (free) and add an Android app with package `com.waylo.app`.
2. Download `google-services.json` and put it in `apps/mobile/`. Rebuild the APK: the app then asks for notification permission after sign-in and registers the phone.
3. In Firebase → Project settings → Service accounts, generate a private key. Base64-encode it and set it as `FCM_SERVICE_ACCOUNT_BASE64` in the **Render dashboard** (never in the repo or in chat).
4. Test: a like, comment, booking update or chat message to a phone whose app is closed should show a notification; tapping it opens the right screen.

## Gaps by stage

**Before inviting testers (closed beta)**
- Database backup and the paid-plan decision (deadline above); web service on a paid plan so it does not sleep.
- Push turned on (above) and tested on a real phone.
- Email through a real provider, so password reset and verification reach people.
- Real-phone tests of GPS recording, background tracking, group rides, SOS and chat (two Android phones).
- Server-side Google Maps key confirmed on Render (`GOOGLE_MAPS_SERVER_KEY`; place names and route lines need it).
- Monitoring: link NestJS Observe (`npx @nestjs/observe link` in `apps/api`).
- Demo partner data and seeded test people removed from Render.

**Before public launch**
- Own domain and HTTPS address for the API.
- Google Play: developer account ($25 once), store listing, data-safety form, privacy policy URL, first upload (internal testing track).
- iOS: Apple Developer account ($99 a year), build service, TestFlight. Nothing has been built for iOS.
- Security review, load test, backup-restore drill, alerts.
- Decisions on features with a backend but no screen (communities, sponsored events).

**Before real money moves**
- Razorpay account with KYC, live keys, sandbox run of `docs/MONETISATION.md`'s checklist. Partner and creator payouts (RazorpayX) are written but untested.
- GST / TDS treatment decided with a chartered accountant (rates are 0 now).
- Written terms for partners (commission, cancellations, refunds, liability) and for creators and subscribers; lawyer review.
- App-store billing position for creator subscriptions: the stores generally require their own billing for paid digital content. **Keep subscriptions out of store builds until this is decided.**
- Live video needs a streaming service and SDK; it is switched off.

## Creator monetisation (status unchanged since 2026-12-09)

Subscriptions, exclusive posts, live sessions without video, the creator wallet with KYC and payouts. Super Chat, gifts and brand partnerships were removed on 2026-12-09 and must not come back. Everything runs on the test payment provider; nothing has touched Razorpay. Details: `docs/MONETISATION.md`. Assumed commission: 20 % founding, 30 % regular creators (to confirm).

See `OWNER_ACTION_CHECKLIST.md` for what each item needs from the owner.
