# Waylo — Environment Variables

Every setting the three apps read. No real secret belongs in this file or in the repository.

**Where values are configured**

| App | Local development | Cloud / release builds |
|---|---|---|
| API (`apps/api`) | `apps/api/.env` (git-ignored; template: `apps/api/.env.example`) | Secrets manager / container environment. `.env` is not read when `NODE_ENV=production` |
| Mobile (`apps/mobile`) | `apps/mobile/.env` (template: `apps/mobile/.env.example`) | EAS environment variables, or the shell that runs the build |
| Admin dashboard (`apps/admin`) | `apps/admin/.env` (template: `apps/admin/.env.example`) | Build environment of the dashboard |

The API validates all of its variables at startup (`apps/api/src/config/env.ts`) and refuses to start with a readable message if a required one is missing or malformed.

**What you need right now (development and testing on this PC):** only the three required API variables, which are already set in `apps/api/.env`, plus the local storage block. Everything marked optional can stay empty.

---

## 1. API

### Core

| Name | Purpose | Required | Default | Where it comes from | Secret |
|---|---|---|---|---|---|
| `NODE_ENV` | `development`, `test`, `staging` or `production`. Production turns off `/docs` and the `.env` file | Optional | `development` | You choose | No |
| `PORT` | Port the API listens on | Optional | `3000` | You choose | No |
| `APP_PUBLIC_URL` | Public address of the API, used in emailed links | Optional locally; needed once emails go to real users | `http://localhost:3000` | Your domain, later | No |
| `SUPPORT_EMAIL` | Contact address shown on the public `/privacy`, `/terms` and `/delete-account` pages. Without it the pages point people to Settings → Help in the app | Optional; needed for store listings | unset | An address on your domain, later | No |
| `CORS_ORIGINS` | Comma-separated browser origins allowed to call the API (the admin dashboard) | Optional | `http://localhost:5173` | Address of the dashboard | No |
| `TRUST_PROXY` | Number of proxies in front of the API (1 behind a load balancer) so rate limits see the real client address | Optional | `0` | Deployment setup | No |
| `DATABASE_URL` | PostgreSQL connection string (database needs PostGIS and pg_trgm) | **Required** | — | Local Docker: `postgresql://waylo:waylo_dev_password@localhost:54329/waylo`. Cloud: your managed database | **Yes** |
| `REDIS_URL` | Redis connection string (rate limits, queues, live locations, socket fan-out, Google cache) | Optional | `redis://localhost:6379` | Local Docker: `redis://localhost:6380`. Cloud: your managed Redis | Yes if it contains a password |
| `WAYLO_SKIP_ENV_FILE` | Set to any value to stop the API reading `.env` (used by tests and containers) | Optional | unset | — | No |

### Sign-in

| Name | Purpose | Required | Default | Where it comes from | Secret |
|---|---|---|---|---|---|
| `JWT_ACCESS_SECRET` | Signs access tokens. At least 32 characters | **Required** | — | Generate: `openssl rand -base64 48`. Use a different value per environment | **Yes** |
| `JWT_ACCESS_TTL` | Lifetime of an access token | Optional | `15m` | You choose | No |
| `REFRESH_TOKEN_TTL` | Idle lifetime of a refresh token | Optional | `30d` | You choose | No |
| `REFRESH_TOKEN_ABSOLUTE_TTL` | Longest a session can live however often it is refreshed | Optional | `180d` | You choose | No |
| `REQUIRE_VERIFIED_EMAIL` | `true` refuses sign-in until the email address is verified. Keep `false` until a real email provider is set up | Optional | `false` | You choose | No |
| `ADMIN_BOOTSTRAP_EMAIL` | The account with this email becomes an administrator when it verifies its address | Optional | unset | Your own email | No |

### Email

| Name | Purpose | Required | Default | Where it comes from | Secret |
|---|---|---|---|---|---|
| `MAIL_PROVIDER` | `console` (emails are only logged locally, nothing is sent) or `smtp` | Optional | `console` | You choose | No |
| `MAIL_FROM` | Sender shown on emails | Optional | `Waylo <no-reply@waylo.local>` | Your domain, later | No |
| `SMTP_HOST` | SMTP server | Only with `MAIL_PROVIDER=smtp` | unset | Email provider. Local test inbox (Mailpit): `localhost` | No |
| `SMTP_PORT` | SMTP port | Optional | `587` | Email provider. Mailpit: `1025` | No |
| `SMTP_SECURE` | `true` for implicit TLS (port 465) | Optional | `false` | Email provider | No |
| `SMTP_USER` | SMTP username | Optional | unset | Email provider | Yes |
| `SMTP_PASS` | SMTP password | Optional | unset | Email provider | **Yes** |

### SMS / OTP — reserved, not used

These are accepted by the configuration but **no code sends SMS yet**. Sign-in is by email and password. Leave them unset.

| Name | Purpose | Required | Default | Secret |
|---|---|---|---|---|
| `SMS_PROVIDER` | `none`, `console` or `twilio` | Optional | `none` | No |
| `TWILIO_ACCOUNT_SID` | Reserved | Optional | unset | Yes |
| `TWILIO_AUTH_TOKEN` | Reserved | Optional | unset | **Yes** |
| `TWILIO_FROM_NUMBER` | Reserved | Optional | unset | No |

### Media storage (S3 or S3-compatible)

| Name | Purpose | Required | Default | Where it comes from | Secret |
|---|---|---|---|---|---|
| `S3_BUCKET` | Bucket for photos and videos | Optional | `waylo-media` | Local Docker store creates `waylo-media`. Cloud: your bucket | No |
| `S3_REGION` | Bucket region | Optional | `ap-south-1` | Cloud provider | No |
| `S3_ENDPOINT` | Address of an S3-compatible store. Leave empty for real AWS S3. For a phone on your Wi-Fi it must be this PC's network address, for example `http://192.168.x.x:9100`, not `localhost` | Needed locally | unset | Local Docker store on port 9100 | No |
| `S3_FORCE_PATH_STYLE` | `true` for local and most S3-compatible stores | Needed locally | `false` | — | No |
| `S3_ACCESS_KEY_ID` | Storage access key. Leave both empty on AWS to use the server's role | Needed locally (any placeholder, e.g. `local`) | unset | Cloud provider | Yes |
| `S3_SECRET_ACCESS_KEY` | Storage secret key | Needed locally (any placeholder) | unset | Cloud provider | **Yes** |
| `MEDIA_CDN_URL` | CDN address that serves the bucket. Without it media is served through signed links | Optional | unset | CDN, later | No |
| `MEDIA_MAX_IMAGE_BYTES` | Largest image accepted | Optional | 15 MB | You choose | No |
| `MEDIA_MAX_VIDEO_BYTES` | Largest video accepted | Optional | 250 MB | You choose | No |
| `MEDIA_MAX_VIDEO_SECONDS` | Longest video accepted, in seconds; longer uploads fail processing | Optional | 60 | You choose | No |
| `BUNNY_STREAM_LIBRARY_ID` | Bunny Stream video library id. With all three Bunny values set, public videos are encoded and delivered by Bunny (adaptive HLS); without them, or if Bunny fails, the server encodes them itself | Optional | unset | Bunny dashboard → Stream → your library → API | No |
| `BUNNY_STREAM_API_KEY` | That library's API key (not the account API key) | Optional | unset | Same page | **Yes** |
| `BUNNY_STREAM_CDN_HOST` | That library's CDN hostname, without `https://` (e.g. `vz-1234abcd-567.b-cdn.net`) | Optional | unset | Same page ("CDN hostname") | No |
| `BUNNY_BILLING_API_KEY` | Read-only Bunny key used only by the admin Costs page to show Bunny's actual bill for the month. Without it the page estimates. Create it as a scoped key with only `Billing.Read` and `VideoLibrary.Read` | Optional | unset | Bunny → Account → Scoped API keys | **Yes** |
| `COSTS_MONTHLY_BUDGET_USD` | Monthly budget for media hosting (Cloudflare R2 + Bunny) in US dollars. Admins get a notification when spending reaches 50, 75, 90 and 100 % of it (once each per month). `0` turns the alerts off | Optional | 5 | You choose | No |
| `FFMPEG_PATH` | Location of the `ffmpeg` program if it is not on the system path. Read directly by the media processor, not through `env.ts` | Optional | `ffmpeg` | Install ffmpeg | No |

If the `S3_*` block is empty locally, the API tries to reach real AWS and uploads fail.

### Google Maps Platform (server side)

| Name | Purpose | Required | Default | Where it comes from | Secret |
|---|---|---|---|---|---|
| `GOOGLE_MAPS_SERVER_KEY` | Server key for Geocoding, Routes, Roads and Elevation. Without it place names are empty, planned routes are straight lines and no Google request is made | Optional | unset | Google Cloud Console → APIs & Services → Credentials. Restrict it to those four APIs. Never put this key in the mobile app | **Yes** |
| `GOOGLE_MAPS_DAILY_REQUEST_CAP` | Hard daily limit on billable Google requests made by the API. `0` blocks all requests | Optional | `2000` | You choose | No |

### Push notifications

| Name | Purpose | Required | Default | Where it comes from | Secret |
|---|---|---|---|---|---|
| `FCM_SERVICE_ACCOUNT_BASE64` | Firebase service-account JSON, base64-encoded. Enables push to devices registered with `fcm` | Optional | unset | Firebase Console → Project settings → Service accounts → Generate new private key | **Yes** |
| `APNS_KEY_ID` | Apple push key id | Optional | unset | Apple Developer → Keys | No |
| `APNS_TEAM_ID` | Apple team id | Optional | unset | Apple Developer → Membership | No |
| `APNS_KEY_BASE64` | The `.p8` push key, base64-encoded | Optional | unset | Apple Developer → Keys (downloadable once) | **Yes** |
| `APNS_BUNDLE_ID` | iOS bundle identifier pushes are addressed to | Optional | unset | Same as `IOS_BUNDLE_ID` of the mobile app | No |
| `APNS_PRODUCTION` | `true` for App Store / TestFlight builds, `false` for development builds | Optional | `false` | — | No |
| `EXPO_ACCESS_TOKEN` | Optional token for Expo's push service (Expo Go and Expo push tokens work without it) | Optional | unset | expo.dev → Access tokens | Yes |

All four APNs values are needed together. With nothing set, in-app notifications and live socket events still work; only push to a locked phone is missing.

### Payments and payouts (creator monetisation, added 2026-12-09)

| Name | Purpose | Required | Default | Where it comes from | Secret |
|---|---|---|---|---|---|
| `PAYMENTS_PROVIDER` | `none`: paid features answer 503. `mock`: development and tests only, **no money moves**. `razorpay`: Razorpay orders, subscriptions and webhooks | Optional | `none` | You choose. `apps/api/.env` on this PC sets `mock` | No |
| `PAYMENTS_MOCK_WEBHOOK_SECRET` | Signs the test provider's webhooks. Only used with `mock` | Optional | a built-in development value | — | No (development only) |
| `RAZORPAY_KEY_ID` | Razorpay API key id | Needed for `razorpay` | unset | Razorpay dashboard → API keys | No (it is sent to the app for checkout) |
| `RAZORPAY_KEY_SECRET` | Razorpay API key secret | Needed for `razorpay` | unset | Razorpay dashboard → API keys | **Yes** |
| `RAZORPAY_WEBHOOK_SECRET` | Verifies Razorpay webhook signatures | Needed for `razorpay` | unset | You choose it when registering the webhook in the Razorpay dashboard | **Yes** |
| `PAYOUT_PROVIDER` | `none`: withdrawals can be requested and approved but not sent. `mock`: development and tests. `razorpayx`: RazorpayX bank transfers | Optional | `none` | You choose. `apps/api/.env` on this PC sets `mock` | No |
| `RAZORPAYX_ACCOUNT_NUMBER` | RazorpayX account that payouts are debited from | Needed for `razorpayx` | unset | RazorpayX dashboard | Treat as confidential |
| `PII_ENCRYPTION_KEY` | 32-byte key, base64. Encrypts PAN, bank account numbers and GSTIN at rest | **Required in production before KYC can be submitted** (the KYC route answers 503 without it). Outside production a fixed development key is used, with a warning in the log | unset | Generate: `openssl rand -base64 32`. Keep a secure backup: losing it makes stored KYC details unreadable | **Yes** |

Startup checks (the API refuses to start otherwise):

- `mock` for either provider is rejected when `NODE_ENV=production`.
- `PAYMENTS_PROVIDER=razorpay` needs all three `RAZORPAY_*` values.
- `PAYOUT_PROVIDER=razorpayx` needs the three `RAZORPAY_*` values and `RAZORPAYX_ACCOUNT_NUMBER`. Payout webhooks arrive on the payments webhook, so payouts also need `PAYMENTS_PROVIDER=razorpay`.
- `PII_ENCRYPTION_KEY`, when set, must decode to exactly 32 bytes.

The Razorpay and RazorpayX integrations have never been run against Razorpay. See `docs/MONETISATION.md` for the sandbox checklist.

### Live streaming

| Name | Purpose | Required | Default | Where it comes from | Secret |
|---|---|---|---|---|---|
| `STREAMING_PROVIDER` | `none`: live sessions work without video (chat and viewers). `livekit`: video through LiveKit | Optional | `none` | You choose | No |
| `LIVEKIT_URL` | `wss://` address of the LiveKit server | Needed for `livekit` | unset | LiveKit Cloud project, or your own server | No |
| `LIVEKIT_API_KEY` | LiveKit API key | Needed for `livekit` | unset | LiveKit | No |
| `LIVEKIT_API_SECRET` | Signs the access tokens given to hosts and viewers | Needed for `livekit` | unset | LiveKit | **Yes** |

`STREAMING_PROVIDER=livekit` without all three `LIVEKIT_*` values stops the API at startup. Not exercised against a real LiveKit server; the mobile app has no video SDK installed.

### Rate limiting

| Name | Purpose | Required | Default | Secret |
|---|---|---|---|---|
| `THROTTLE_TTL_MS` | Length of the rate-limit window | Optional | `60000` | No |
| `THROTTLE_LIMIT` | Requests allowed per window, per account or IP address | Optional | `300` | No |
| `AUTH_THROTTLE_LIMIT` | Requests allowed per window on sign-in routes | Optional | `10` | No |

### Monitoring (optional)

| Name | Purpose | Required | Default | Where it comes from | Secret |
|---|---|---|---|---|---|
| `OBSERVE_APP_KEY` | NestJS Observe key. Until it is set the API sends no telemetry anywhere | Optional | unset | Written by `npx @nestjs/observe link` (run it yourself; approve in the browser) | Yes |
| `OBSERVE_APP_SECRET` | NestJS Observe secret | Optional | unset | Same command | **Yes** |

### Demo data script

| Name | Purpose | Required | Default | Secret |
|---|---|---|---|---|
| `SEED_PASSWORD` | Password given to the demo accounts created by `npm run db:seed`. Read directly by `prisma/seed.ts`. The script refuses to run when `NODE_ENV=production` | Optional | a built-in demo password, printed by the script | Treat as one if the database is reachable by others |

The seed script also reads `DATABASE_URL` and the `S3_*` block from the same `.env`.

---

## 2. Mobile app

`EXPO_PUBLIC_*` values are compiled into the app and can be read by anyone who has it: never put a secret in one. The other three are read only at build time by `apps/mobile/app.config.ts`.

| Name | Purpose | Required | Default | Where it comes from | Secret |
|---|---|---|---|---|---|
| `EXPO_PUBLIC_API_URL` | Address of the API without `/api/v1`. **Setting it switches the app to live mode** (real accounts, real GPS). Unset = demo mode with sample data | Optional | unset | Phone on the same Wi-Fi as this PC: `http://<PC network address>:3000`. Android emulator: `http://10.0.2.2:3000` | No |
| `EXPO_PUBLIC_APP_NAME` | Product name on the launcher and in the app | Optional | `Waylo` | You choose | No |
| `ANDROID_PACKAGE` | Android application id | Optional | `com.waylo.app` | You choose; fix it before the first store build | No |
| `IOS_BUNDLE_ID` | iOS bundle identifier | Optional | `com.waylo.app` | You choose; must match the Apple Developer app id | No |
| `GOOGLE_MAPS_ANDROID_API_KEY` | Maps SDK for Android key. Written into the native Android project at build time; not bundled into JavaScript. Without it the app draws its built-in map | Optional | unset | Google Cloud Console. Restrict to "Android apps" (package name + SHA-1 of the signing certificate) and to Maps SDK for Android | Restricted key; keep out of the repository |
| `GOOGLE_MAPS_IOS_API_KEY` | Maps SDK for iOS key | Optional | unset | Google Cloud Console. Restrict to "iOS apps" (bundle id) and to Maps SDK for iOS | Restricted key; keep out of the repository |
| `GOOGLE_SERVICES_JSON` | Path to the Firebase `google-services.json` for Android push. Present = the build can receive pushes and asks for notification permission after sign-in; absent = no push, no prompt | Optional | `./google-services.json` (in `apps/mobile`) | Firebase console → Project settings → Your apps → Android app `com.waylo.app` → download | No (it identifies the app; the server's service-account key is the secret) |


### Android release signing (build machine, not the repo)

Set in the build machine's user-level `~/.gradle/gradle.properties`. Without them release builds are signed with the public debug key, which is fine for local testing and never for Google Play.

| Name | Purpose |
|---|---|
| `WAYLO_UPLOAD_STORE_FILE` | Path to the upload keystore (`.jks`) |
| `WAYLO_UPLOAD_PASSWORD_FILE` | Path to a file holding the keystore / key password |
| `WAYLO_UPLOAD_KEY_ALIAS` | Key alias (`waylo-upload`) |

The current upload key (created 2026-12-21) has SHA-1 `FF:CF:E0:30:57:A5:CD:59:E4:DF:2F:07:09:5D:A6:AD:2F:B1:E9:D2`. Add it to the Maps Android key's app restrictions if you restrict by certificate. After the first Play upload, also add the Play App Signing SHA-1 shown in Play Console → App integrity.

Google map tiles appear only in an installed build (APK, development build, TestFlight), not in Expo Go. GPS recording works the same with or without a key.

---

## 3. Admin dashboard

| Name | Purpose | Required | Default | Where it comes from | Secret |
|---|---|---|---|---|---|
| `VITE_API_URL` | Address of the API without `/api/v1` and without a trailing slash. Read when the dashboard is built | Optional | `http://localhost:3000` | Address of the API | No |

The dashboard's own address must be listed in the API's `CORS_ORIGINS`.

---

## 4. Rules

- Never commit `.env` files or paste real keys into documents, issues or chat.
- Use separate Google keys for Android, iOS and the server, each restricted to its own platform and APIs.
- Use different `JWT_ACCESS_SECRET`, database and storage credentials per environment.
- A new API variable is added in `apps/api/src/config/env.ts`, in `apps/api/.env.example` and in this file.
