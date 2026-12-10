# Waylo — Launch Readiness

Date: 2026-12-09.

**Verdict: ready for the owner's own testing on an Android phone over home Wi-Fi. Not ready for a closed beta, and not ready for public launch.** The reasons are listed below; none of them is hidden behind a "done".

**Creator monetisation (added 2026-12-09) is not ready to take real money.** It runs only against a test payment provider that moves no money. See the section "Creator monetisation" below.

## What exists today

| Piece | Where | State |
|---|---|---|
| Android test build, live mode | `Waylo-live.apk` in the project root | Rebuilt 2026-12-09 late evening after Super Chat, gifts and brand collaborations were removed (owner's request). Contains subscriptions, live (no video), the creator wallet and the Explore cleanup. The earlier build, which still has the removed features, is kept as `Waylo-live-previous.apk`. Talks to the backend at `http://192.168.29.3:3000` (this PC). Signed with the Android debug key (sideloading only). Contains arm64 (phones) and x86_64 (emulator). No Google Maps key inside. |
| Android demo build | `Waylo-preview.apk` | The earlier prototype with bundled demo data. Unchanged. |
| iPhone | Expo Go, `exp://192.168.29.3:8081` | Demo mode only (no server address). The demonstration is over; the monetisation screens show "connect to a server" empty states in demo mode. |
| Backend | `apps/api`, running on this PC (port 3000) with Docker services | Rebuilt and restarted with the monetisation features on 2026-12-09. 74 unit + 349 end-to-end tests passed in a full run. Payments and payouts use the test provider (`mock`). |
| Admin dashboard | `apps/admin` | Builds; not deployed anywhere. Run locally with `npm run dev`. |

## What was observed on a device

All of this is the Android **emulator** (Pixel 6 image), with `Waylo-live.apk`, against the backend on this PC:

- The app starts and shows onboarding.
- Sign-up from the app created a real account on the backend (confirmed on the server side).
- The home feed loaded seeded posts, suggested users and images from the local media store.
- The Activity, Live Map, Messages and Profile tabs open and show real empty states for the new account. The Live Map shows the built-in canvas with the label "Demo basemap · not a real map", as intended without a Google key.

Not observed on any device: recording a trip, location permission prompts, background tracking, creating a post with a photo, group rides with two phones, chat between two accounts, SOS. These paths were exercised only by automated tests and scripts against the backend, not by hand on a device.

**Nothing has been run on a physical Android phone yet.** Whether the phone can reach this PC depends on Windows Firewall, which I have not changed.

## How to test on your Android phone

1. Keep this PC on, with Docker running and the backend started. Phone on the same Wi-Fi.
2. Copy `Waylo-live.apk` to the phone and install it (allow "install unknown apps" when asked). If the older Waylo app is installed, the new one replaces it.
3. Create an account in the app. Any email works; nothing is sent.
4. If sign-up says it cannot connect: on the PC, allow Node.js through Windows Firewall for **private** networks (ports 3000 for the API and 9100 for photos), then try again.
5. Seeded demo accounts exist on the backend (`@waylo.local`); the seed script prints their password when run.

If the PC's Wi-Fi address changes from `192.168.29.3`, the APK must be rebuilt and `S3_ENDPOINT` in `apps/api/.env` updated. A fixed address for the PC in the router settings avoids this.

## Known issues in this build

| Issue | Effect | Fix |
|---|---|---|
| The onboarding, Settings and About screens of `Waylo-live.apk` (the build described above) show the line "Frontend prototype · local demo data" | Wrong in live mode; cosmetic | Fixed in the source on 2026-12-09; it disappears in the next APK build |
| Code shrinking is off in this APK | Larger file (about 68 MB). With shrinking on, the app crashed at start because a background-work class was stripped | Add a keep rule and re-enable before a store build |
| Building on this PC needs a short native build directory (`C:\b`) because Windows long paths are disabled | Build-machine detail only | Enable Windows long paths (administrator), or keep the workaround |
| One seeded post has no image and shows an empty frame | Seed data only | Re-run the seed now that storage is configured |
| Signed with the public Android debug key | Fine for sideloading; cannot go to Play; a Google Maps key restricted to this fingerprint is weakly protected | Create a private upload keystore before any wider distribution |
| Lint fails (about 130 errors) in the approved prototype screens | No runtime effect seen | Needs a decision, since fixing means touching frozen UI code |

For the Google Android key form (checklist A2): package `com.waylo.app`, SHA-1 of this build's signing certificate `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` (the standard public Android debug certificate).

## Creator monetisation (added 2026-12-09)

The owner's feature-expansion brief of 2026-12-09 added creator subscriptions and exclusive content, live sessions, a founding-creator programme, and a creator wallet with KYC and payouts. This reversed the earlier rule of no payments. The same brief's Super Chat, live gifts and brand collaborations (contracts and partnership badges) were built and then removed later on 2026-12-09 at the owner's request. How it works: `docs/MONETISATION.md`.

**What is verified**

- Backend: automated tests (part of the 349 / 74 totals above) cover payment confirmation only by signed webhook, duplicate webhooks, amount mismatch, the 70 % / 80 % creator shares, refunds and chargebacks, the append-only ledger, subscription lifecycle and locked posts, live sessions over real socket connections, KYC encryption, and the payout lifecycle.
- One live check against the backend running on this PC: a demo creator enabled a ₹99 plan, another user subscribed and completed a **test** payment, the subscription became active, and the creator's wallet showed ₹69.30 pending (70 %, the regular rate).

**What is not verified or not built**

| Item | State |
|---|---|
| Real payments (Razorpay) | Adapter written; never run against Razorpay. No account or keys |
| Real payouts (RazorpayX) | Adapter written; never run |
| Live video | No streaming service configured; no video SDK in the app. Sessions run with chat and viewers but no video, and say so |
| Recording of live sessions | Not built |
| App-store billing (Google Play Billing, Apple In-App Purchase) | Not built. The stores generally require it for subscriptions to exclusive content; verify on the official policy pages. **This feature must not be submitted to the stores as they are** |
| Automatic PAN / bank verification | Not built; manual admin review |
| Private storage rule for exclusive media | Not applied or tested (needs the real bucket) |
| Exclusive video | Not tested (no ffmpeg on this PC) |
| GST and TDS | Rates are 0 until an accountant decides |
| Legal terms for creators and subscribers | Not written |
| Any of this on a physical phone | Not run |
| Mobile screens and admin dashboard pages for these features | See `TESTING_REPORT.md` for their current state |

Assumption to confirm: subscriptions use 20 % founding, 30 % regular commission, because the brief did not give a rate.

## Gaps by launch stage

**Before a closed beta**
- A hosted backend with HTTPS (nothing is deployed; plain HTTP is allowed in this build only because the address is `http://`).
- Real-phone GPS testing, including background recording and battery behaviour.
- Google Maps keys supplied and the map and lookups actually exercised.
- Push notifications: credentials, device-token registration in the app, and a delivery test.
- Email delivery through a real provider.
- A private signing key; shrinking re-enabled; the stale "prototype" label removed.
- Two-device tests of group rides, live location, SOS and chat.

**Before public launch**
- Privacy policy, terms, store listings, data-safety answers.
- iOS build, signing and TestFlight (needs an Apple Developer account; nothing has been built for iOS).
- Security review, load test, backup-restore drill, monitoring and alarms in the hosted environment.
- Decisions on the features that have a backend but no screen (communities, sponsored events, story creation, video upload).

**Before any real money moves (creator monetisation)**
- Razorpay and RazorpayX accounts, and the sandbox checklist in `docs/MONETISATION.md` passed.
- Tax treatment decided with a chartered accountant; legal terms written.
- Encryption key for KYC set; exclusive-media storage rule applied and checked on the hosted backend.
- App-store billing position decided; store builds must not include the paid digital features until it is.
- A streaming service and a video SDK build, if live video is wanted.
- The Docker image rebuilt and the Terraform updated for the new settings (neither has been done since the expansion).

See `OWNER_ACTION_CHECKLIST.md` for what each of these needs from the owner, and `TESTING_REPORT.md` for exactly what was run.
