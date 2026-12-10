# WAYLO — OWNER ACTION CHECKLIST

Date: 2026-12-09.

**Current phase (as you stated it): development and testing only.** No domain, no email provider, no App Store or Play Store publishing. Testing is on an Android phone with an APK, with the backend running on this PC. Because of that, almost everything below is marked **Later**. The only thing worth doing **now** is section A (one Google Cloud account for the map).

Rules that apply to every item:

- Never paste a secret into chat, a document, or a file that is committed. Put it only where the "Where it goes" column says.
- I have not created any account, bought anything, or deployed anything. Nothing below has been supplied yet, so nothing that depends on it has been tested.
- Prices and free allowances change. Check the provider's page before relying on any number; see `COST_ESTIMATE.md` (list prices, unverified).

---

## A. Google Maps Platform — the one thing to do now

Create one Google Cloud project (billing account required, card needed). Then create **three separate keys**.

| # | Item | Why | Where to get it | API to enable | Variable | Billing | Mandatory? |
|---|---|---|---|---|---|---|---|
| A1 | Google Cloud project with billing | Keys do not work without a billing account | console.cloud.google.com → New project → Billing | — | — | Yes (card on file) | Mandatory for any Google map |
| A2 | Android map key | Draws the real Google map in the Android app | APIs & Services → Credentials → Create API key. Restrict: **Android apps**, package `com.waylo.app` + the SHA-1 of the APK's signing certificate; API restriction: Maps SDK for Android | Maps SDK for Android | `GOOGLE_MAPS_ANDROID_API_KEY` (build-time, `apps/mobile/.env`, never in code) | Map display on mobile has been free of charge; confirm on Google's pricing page | Mandatory for the real map; without it the app shows the built-in canvas labelled "not a real map" |
| A3 | iOS map key | Same, for iPhone builds | Same screen. Restrict: **iOS apps**, bundle id `com.waylo.app`; API restriction: Maps SDK for iOS | Maps SDK for iOS | `GOOGLE_MAPS_IOS_API_KEY` (build-time) | Same | Later (needs an Apple Developer build anyway) |
| A4 | Server key | Place names for start/end, planned group-ride routes along roads, optional road snapping and elevation | Same screen. Restrict by **API** to the four APIs on the right. Add an IP restriction once the backend has a fixed address (on a home PC the address changes, so API restriction only for now) | Geocoding API, Routes API, Roads API, Elevation API | `GOOGLE_MAPS_SERVER_KEY` in `apps/api/.env` | Paid per request beyond the monthly free allowance | Optional. Without it: place names are empty and planned routes are straight lines between checkpoints |
| A5 | Daily request cap | Stops a bug or abuse from running up a bill | Already built: the server stops calling Google after the cap each day | — | `GOOGLE_MAPS_DAILY_REQUEST_CAP` in `apps/api/.env` | — | Recommended; also set a budget alert in Google Cloud Billing |

To give me the SHA-1 for A2, nothing is needed from you: I will read it from the APK's signing certificate and tell you the value to paste into Google's form.

**Not used, do not enable:** Places API, Directions API (legacy), Distance Matrix.

## B. AWS — Later

Nothing is deployed. Terraform exists in `infra/terraform` but has never been planned or applied.

| # | Item | Why | Where | Variable / place | Billing | When |
|---|---|---|---|---|---|---|
| B1 | AWS account with billing and MFA on the root user | To host the backend so the app works away from home Wi-Fi | aws.amazon.com | — | Yes | Before closed beta |
| B2 | An IAM user or role for deployment | Terraform and CI need credentials | IAM console | Local AWS profile; GitHub Actions secrets (see `DEPLOYMENT_GUIDE.md`) | No extra | Before closed beta |
| B3 | Your approval of the resource list and monthly cost | I must not create paid resources without it | `COST_ESTIMATE.md`, `infra/terraform/README.md` | — | Yes | Before I run `terraform apply` |
| B4 | Region choice | Latency and price (default in the code: `ap-south-1`, Mumbai) | — | `S3_REGION`, Terraform variables | — | With B3 |

Cheaper first step when you outgrow the PC: one small cloud server running the same Docker stack, instead of the full AWS design. Say so and I will prepare it.

## C. Firebase and Apple — Later

| # | Item | Why | Where | Variable / place | Billing | When |
|---|---|---|---|---|---|---|
| C1 | Firebase project + Android app (`com.waylo.app`), `google-services.json` | Android push notifications | console.firebase.google.com | File goes into the mobile build (not committed) | Free | Before closed beta (optional before) |
| C2 | Firebase service account key | Lets the server send pushes | Firebase → Project settings → Service accounts | `FCM_SERVICE_ACCOUNT_BASE64` in the API environment | Free | With C1 |
| C3 | Apple Developer Program membership | Required for any iPhone build outside Expo Go, background GPS on iPhone, TestFlight, App Store | developer.apple.com | — | Yes, yearly fee | Before iPhone testing beyond Expo Go |
| C4 | APNs auth key (.p8), Key ID, Team ID | iPhone push notifications | Apple Developer → Keys | `APNS_KEY_BASE64`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_BUNDLE_ID`, `APNS_PRODUCTION` | Included in C3 | With C3 |

Status today: the server's push adapters exist and are untested against the real services. The mobile app does not yet register a device token, because there is nothing to register with. That last step is wired when C1 or C3 exists.

## D. Email and OTP — Later

| # | Item | Why | Where | Variable | Billing | When |
|---|---|---|---|---|---|---|
| D1 | SMTP credentials from an email provider (Amazon SES, Postmark, Resend, etc.) | Real verification and password-reset emails | The provider's dashboard | `MAIL_PROVIDER=smtp`, `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE` | Usually free tier, then paid | Before closed beta |
| D2 | A sending domain with SPF/DKIM records | Emails land in the inbox, not spam | Your DNS + the provider | — | Needs E1 | With D1 |
| D3 | Decision: require a verified email to sign in? | Currently off for testing | — | `REQUIRE_VERIFIED_EMAIL` | — | Before public launch |

Today: emails are captured locally (Mailpit at http://localhost:8025 when `MAIL_PROVIDER=smtp` points at it, otherwise the server console). Sign-in works without verification.

**SMS / phone OTP: not built.** `SMS_PROVIDER` and `TWILIO_*` are reserved names only; no code sends SMS. Nothing to supply.

## E. Domain and legal — Later

| # | Item | Why | When |
|---|---|---|---|
| E1 | A domain | API address (`api.…`), emailed links, sending domain | Before closed beta on the cloud |
| E2 | Privacy policy and terms of service, hosted at a public address | Required by both stores; the app collects location | Before store submission |
| E3 | Final app name and trademark check ("Waylo" is provisional) | Store listing; the name is a single setting (`EXPO_PUBLIC_APP_NAME`) | Before store submission |
| E4 | A support / contact email address | Store listings, account-deletion requests | Before store submission |
| E5 | Legal review of location data handling for your launch countries | Location is sensitive personal data | Before public launch |

I can draft E2 for a lawyer to review; I cannot give legal sign-off.

## F. App publishing — Later

| # | Item | Why | When |
|---|---|---|---|
| F1 | Expo account (you already have one, used for Expo Go) | Cloud builds with EAS, if you choose them over local builds | Optional |
| F2 | Google Play Console account (one-time fee) | Play internal testing and release | Before Play testing |
| F3 | An upload keystore for Android release signing, kept safe and backed up | Play requires a consistent signing key. Today's APKs are signed with the Android debug key, which is fine for sideloading only | Before Play testing |
| F4 | App Store Connect app record (needs C3) | TestFlight and App Store | Before TestFlight |
| F5 | Store listing assets: icon, screenshots, description, data-safety / privacy answers | Both stores | Before submission |
| F6 | Final Android package name and iOS bundle id (`com.waylo.app` today) | Cannot be changed after first upload | Before first store upload |

## G. Other external services actually used

| # | Item | Why | Variable | Billing | When |
|---|---|---|---|---|---|
| G1 | ffmpeg installed where the backend runs | Video transcoding, poster frames, metadata stripping. Without it videos are stored as uploaded. Already included in the Docker image; **not** installed on this PC | `FFMPEG_PATH` (optional) | Free | Optional now |
| G2 | NestJS Observe (traces, errors, logs) | Production monitoring; off until linked. You link it yourself by running `npx @nestjs/observe link` in `apps/api` and approving in the browser; I never write these keys | `OBSERVE_APP_KEY`, `OBSERVE_APP_SECRET` | Free tier | Optional |
| G3 | A strong `JWT_ACCESS_SECRET` for any non-local environment | Signs sign-in tokens. The local one is a development placeholder | `JWT_ACCESS_SECRET` (generate: `openssl rand -base64 48`) | Free | Before any cloud deployment |
| G4 | The email address that becomes the first admin | Admin dashboard access | `ADMIN_BOOTSTRAP_EMAIL` | — | Before closed beta. Locally, the seed script creates an admin |

**Creator monetisation (added 2026-12-09).** Your feature-expansion brief of 2026-12-09 added subscriptions, live streaming and creator payouts (Super Chats, gifts and brand contracts were also built, then removed on 2026-12-09 at your request), reversing the earlier "no payments" rule. For development nothing is needed: a built-in test provider moves no money. Everything below is **Later**, and none of it has been set up or tested. Read `docs/MONETISATION.md` first.

| # | Item | Why | Variable | Billing | When |
|---|---|---|---|---|---|
| G5 | Decisions on money rules: confirm the subscription commission (I used 20 % founding, 30 % regular, because the brief gave none); founding-period dates; minimum withdrawal (₹500 now); hold period (7 days now); price limits | These are set in the admin dashboard, not in code | Admin → Monetisation | — | Before any real money |
| G6 | A chartered accountant's decision on GST and TDS | Both tax settings are 0 until decided. I cannot give tax advice | `tax.gstBps`, `payout.tdsBps` in Admin → Settings | Professional fee | Before any real money |
| G7 | Razorpay business account (needs your business KYC), API keys, webhook | Taking payments | `PAYMENTS_PROVIDER=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Per-transaction fees; check Razorpay's page | Before any real money. Start in test mode and run the sandbox checklist |
| G8 | RazorpayX account | Paying creators | `PAYOUT_PROVIDER=razorpayx`, `RAZORPAYX_ACCOUNT_NUMBER` | Per-payout fees | Before the first real payout |
| G9 | A key for encrypting PAN and bank details | Without it KYC is refused in production | `PII_ENCRYPTION_KEY` (generate: `openssl rand -base64 32`; keep a backup) | Free | Before any cloud deployment with KYC |
| G10 | LiveKit Cloud project or server | Live **video**. Without it live sessions work with chat and viewers but no video | `STREAMING_PROVIDER=livekit`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Usage-based; check LiveKit's page | When you want video. Also needs a development build of the app with the LiveKit SDK |
| G11 | Decision on app-store billing | The stores generally require their own billing for subscriptions. Not integrated. Check the official policy pages | — | Store commission | Before any store submission |
| G12 | (Removed: e-signature for brand contracts. Brand contracts were removed on 2026-12-09) | — | — | — | — |
| G13 | Legal terms: creator monetisation terms (including the founding programme), subscriber terms and refund policy | The app shows rates and takes consent; the legal text does not exist | — | Legal fee | Before any real money |
| G14 | Storage rule that keeps exclusive media private (`x/` prefix) | Otherwise a guessed address could expose subscriber-only media | Bucket / CDN policy (see `DEPLOYMENT_GUIDE.md` section 16) | — | With the hosted backend |

Still not used anywhere, nothing to supply: analytics SDKs, ad networks (ads are first-party, managed in the admin dashboard), Ola Maps, Mappls, Mapbox.

## H. Environment template

- **Complete backend template:** `apps/api/.env.example` (every variable, with comments, no real values).
- **Mobile template:** `apps/mobile/.env.example`.
- **Full reference** (purpose, default, secret or not, where configured): `ENVIRONMENT_VARIABLES.md`.

### Owner configuration template

Fill the right-hand column yourself, in the place named. Do not send the values to me.

| Name | Purpose | Required? | Where you get it | Where it is configured |
|---|---|---|---|---|
| `GOOGLE_MAPS_ANDROID_API_KEY` | Real map on Android | Required for the real map | A2 | `apps/mobile/.env` (build time) |
| `GOOGLE_MAPS_IOS_API_KEY` | Real map on iPhone | Later | A3 | `apps/mobile/.env` or EAS environment |
| `GOOGLE_MAPS_SERVER_KEY` | Place names, road routes | Optional | A4 | `apps/api/.env`; secrets manager in the cloud |
| `GOOGLE_MAPS_DAILY_REQUEST_CAP` | Spending guard | Recommended | You choose | `apps/api/.env` |
| `EXPO_PUBLIC_API_URL` | Which backend the app talks to. Empty = demo mode | Required for live mode | This PC's Wi-Fi address now; your API domain later | `apps/mobile/.env` (build time) |
| `EXPO_PUBLIC_APP_NAME` | App name | Optional | E3 | `apps/mobile/.env` |
| `DATABASE_URL`, `REDIS_URL` | Database and cache | Required | Local Docker now; AWS later | `apps/api/.env`; secrets manager |
| `JWT_ACCESS_SECRET` | Token signing | Required | G3 | `apps/api/.env`; secrets manager |
| `APP_PUBLIC_URL`, `CORS_ORIGINS` | Emailed links; which web origins may call the API | Required in the cloud | E1 | API environment |
| `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE`, `MEDIA_CDN_URL` | Photo and video storage | Required | Local store now; B later (in AWS the keys are replaced by a role) | `apps/api/.env`; Terraform outputs |
| `MAIL_PROVIDER`, `MAIL_FROM`, `SMTP_*` | Email | Later | D1 | API environment |
| `REQUIRE_VERIFIED_EMAIL` | Force email verification | Decision | D3 | API environment |
| `ADMIN_BOOTSTRAP_EMAIL` | First admin | Later | G4 | API environment |
| `FCM_SERVICE_ACCOUNT_BASE64` | Android push | Later | C2 | Secrets manager |
| `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_KEY_BASE64`, `APNS_BUNDLE_ID`, `APNS_PRODUCTION` | iPhone push | Later | C4 | Secrets manager |
| `OBSERVE_APP_KEY`, `OBSERVE_APP_SECRET` | Monitoring | Optional | G2 (the link command writes them) | `apps/api/.env` |
| `VITE_API_URL` | Admin dashboard's backend address | Required for the dashboard | Same as the API address | `apps/admin/.env` |
| `PAYMENTS_PROVIDER`, `PAYOUT_PROVIDER` | Which payment and payout service is used. `mock` on this PC (no money moves); never `mock` in production | Later | You choose | `apps/api/.env`; API environment |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Razorpay payments | Later | G7 | Secrets manager |
| `RAZORPAYX_ACCOUNT_NUMBER` | Creator payouts | Later | G8 | API environment |
| `PII_ENCRYPTION_KEY` | Encrypts PAN and bank details | Later (required in production for KYC) | G9, you generate it | Secrets manager |
| `STREAMING_PROVIDER`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Live video | Optional | G10 | API environment; secret in secrets manager |

## I. Status table

Statuses are literal. "Built" means the code exists and its automated tests pass; it does not mean it was exercised with the real external service.

| Item | Status | Required from me | Verification |
|---|---|---|---|
| Backend API (auth, social, activities, groups, realtime, messaging, notifications, media, ads, moderation, admin) | Built and tested locally | Nothing | 58 unit + 227 end-to-end tests passed in one combined run; see `TESTING_REPORT.md` |
| Backend running for phone testing | Running on this PC | Keep the PC on, same Wi-Fi | `/ready` answered on the Wi-Fi address |
| Database (PostgreSQL + PostGIS), Redis, local media store | Running locally in Docker | Nothing | Used by every end-to-end test |
| Mobile app, demo mode | Working | Nothing | Ran on your iPhone in Expo Go and on the Android emulator |
| Mobile app, live mode (accounts, feed, posts, uploads, GPS recording, groups, live map, chat, notifications) | Built; checked by typecheck, 115 unit tests and scripted calls against the PC backend | Install the APK and try it | See `LAUNCH_READINESS.md` for what was actually observed on a device |
| Real GPS in the background on a phone | Built, **untested on a real phone** | Record a real trip outdoors with the APK | Not verified |
| Google map in the app | Integration built, **never run with a key** | A2 | Not verified |
| Google server lookups (place names, road routes, snapping, elevation) | Integration built, **never run with a key** | A4 | Not verified |
| Push notifications | Server adapters built, **untested**; app does not register tokens yet | C1–C4 | Not verified |
| Email delivery | Local capture only | D1, D2 | Real delivery not verified |
| SMS / phone OTP | Not built | Tell me if you want it | — |
| Video processing | Code written; **untested** (no ffmpeg on this PC) | G1 or run the Docker image | Fallback path tested |
| Admin dashboard | Built | Nothing now | Build passed; one browser pass by its author; no automated UI tests |
| Docker image of the API | Built from the final code | Nothing | Booted in production mode locally; `/ready` OK |
| AWS infrastructure (Terraform) | Written; `terraform validate` passed; **never planned or applied** | B1–B4 | Not verified |
| CI/CD workflows | Written; linted; **never run on GitHub** | A GitHub repository and secrets | Not verified |
| iOS build, signing, TestFlight | **Not done** | C3 | Not verified |
| Play Store / App Store submission | **Not done** | F2–F6 | — |
| Communities, sponsored events in the app | Backend built; **no screens in the approved UI** | Decide whether to add screens (a UI change) | Backend tests only |
| Story creation, video upload in the app | Backend built; **no creation UI in the approved design** | Decide whether to add | Backend tests only |
| Privacy policy, terms | Not written | E2 | — |
| Monetisation backend (payments core, ledger, commission programmes, subscriptions and exclusive content, live sessions, wallet, KYC, payouts, admin routes) | Built and tested locally **with the test payment provider only** | Nothing now | Full backend run after the expansion: 74 unit + 349 end-to-end tests passed; live check on this PC: ₹99 test subscription credited ₹69.30 pending to the creator. See `TESTING_REPORT.md` |
| Real payments (Razorpay) | Adapter written, **never run against Razorpay** | G7 | Not verified |
| Real payouts (RazorpayX) | Adapter written, **never run** | G8 | Not verified |
| Live video | Provider adapter written (LiveKit), **never run**; the app has no video SDK. Sessions work without video | G10 | Not verified |
| Recording of live sessions | **Not built** (consent is stored only) | Decide whether you want it | — |
| App-store billing for digital purchases | **Not built** | G11 | — |
| Automatic PAN / bank verification | **Not built**; an admin verifies KYC by hand | Tell me if you want a provider | — |
| Private storage rule for exclusive media | Code keeps it out of public links; the bucket rule is **not applied or tested** | G14 | Not verified |
| Tax handling (GST, TDS) | Fields and settings exist; both rates are 0 | G6 | — |
| Mobile screens and admin dashboard pages for the new features | See `TESTING_REPORT.md` and `LAUNCH_READINESS.md` for their current state | — | — |

## J. Launch blockers and order

**Before internal testing on your Android phone (now)**
1. Nothing is strictly required: install the APK, stay on the home Wi-Fi with this PC on.
2. If the phone cannot reach the backend, allow Node.js through Windows Firewall for private networks (ports 3000 and 9100). This needs your approval on the PC; I have not changed firewall settings.
3. Optional but recommended: A1, A2 (real map), then A4 + A5 (place names and road routes).

**Before closed beta (other people, away from your Wi-Fi)**
1. A hosted backend: B1–B4, or the single small server option.
2. G3 (real token secret), E1 (domain), D1–D2 (email), G4 (first admin).
3. C1–C2 (Android push). For iPhone testers: C3, C4, A3.
4. A real-phone GPS test pass.

**Before public launch**
1. E2–E5 (policy, terms, name, support address, legal review).
2. F2–F6 (store accounts, signing key, listings).
3. D3 decided; monitoring linked (G2); backups and alarms confirmed in the hosted environment.
4. A security review and a load test. Neither has been done.

**Before any real money moves (creator monetisation)**
1. G5 (money rules confirmed) and G6 (accountant's decision on GST and TDS).
2. G13 (legal terms for creators and subscribers).
3. G7 in Razorpay test mode → the sandbox checklist in `docs/MONETISATION.md` section 7 → only then live keys.
4. G9 (encryption key) and G14 (private storage rule) on the hosted backend.
5. G8 before the first payout.
6. G11 decided before any store submission: the paid digital features cannot go to the stores as they are.
7. G10 and a development build with a video SDK if live video is wanted.

**Optional, after launch**
- Screens for communities and sponsored events; story creation; video upload.
- SMS OTP, two-factor authentication, data export.
- Infinite scrolling in feeds; scroll-back in long chats.

**Exact order to supply credentials**
1. `GOOGLE_MAPS_ANDROID_API_KEY` (A2) → I rebuild the APK.
2. `GOOGLE_MAPS_SERVER_KEY` (A4) → restart the backend.
3. Hosting decision and approval (B) → domain (E1) → `JWT_ACCESS_SECRET` (G3).
4. Email (D1, D2) → `ADMIN_BOOTSTRAP_EMAIL` (G4).
5. Firebase (C1, C2).
6. Apple (C3 → C4 → A3).
7. Store accounts and signing key (F).
8. Monetisation, only when you decide to take real money: Razorpay test keys (G7) → sandbox checklist → `PII_ENCRYPTION_KEY` (G9) → RazorpayX (G8) → LiveKit (G10, optional).
