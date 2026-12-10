# Waylo deployment guide

Written 9 December 2026. This guide is for the owner. It assumes a Windows PC, an
iPhone 16 Pro and no Mac.

## 0. What is real today, and what is not

**Executed and verified on this PC**

| Check | Result |
| --- | --- |
| `docker build` of `apps/api/Dockerfile` (runtime image) | Built. Image is about 1.7 GB (ffmpeg and dependencies). |
| Running that image with `NODE_ENV=production` against local PostGIS, Redis and S3 mock | `/health` ok, `/ready` reported database and Redis up, protected route returned 401, runs as non-root user, container health check `healthy`. |
| Migration image (`--target migrate`) against an empty database | "All migrations have been successfully applied." |
| `infra/docker-compose.staging-like.yml` | Started end to end with those images; `/ready` ok. |
| `terraform fmt -check` and `terraform validate` (no backend, no AWS login) for `bootstrap`, `envs/staging`, `envs/production` | All passed. |
| `actionlint` (with shellcheck) on the three GitHub workflows | No findings. |

One caveat: a later rebuild of the image failed on a TypeScript error in
`apps/api/src/modules/admin/admin-reports.service.ts`, a file that was still being written
at the time. The image must be rebuilt once the API source compiles cleanly.

**Not executed, therefore unproven**

- Nothing has been deployed. No AWS account was used, no resource exists, nothing was spent.
- `terraform plan` / `apply` have never run. Validation checks syntax and types, not whether
  AWS accepts every setting.
- The GitHub workflows have never run on GitHub (the project is not yet a git repository).
- No iOS build has been produced, signed or installed. No Android build was made as part of
  this work. Nothing has been uploaded to TestFlight or Google Play.
- Google Maps has not been tested live: no key has been provided.
- Email, SMS and push delivery through real providers have not been tested.
- Creator monetisation (added 9 December 2026) has only run with the built-in test payment
  provider. Razorpay, RazorpayX, LiveKit and store billing have never been used. The Docker
  image has not been rebuilt since these features were added. See section 16.

**Waylo is not production-ready until the items above have been done and checked.**

## 1. Environments

| Environment | Where | Purpose | Data |
| --- | --- | --- | --- |
| Local development | this PC, `infra/docker-compose.dev.yml` | Daily work, tests | Throw-away |
| Staging-like | this PC, `infra/docker-compose.staging-like.yml` | The production image, locally | Throw-away |
| Staging | AWS `ap-south-1`, `infra/terraform/envs/staging` | Beta testers, release rehearsal | Test accounts |
| Production | AWS `ap-south-1`, `infra/terraform/envs/production` | Real users | Real, backed up |

Each AWS environment has its own network, database, cache, bucket, secrets and deploy role.
Hostnames: `api-staging.<domain>` / `cdn-staging.<domain>` and `api.<domain>` / `cdn.<domain>`.

Local staging-like stack:

```powershell
docker compose -f infra/docker-compose.staging-like.yml up -d --build
curl.exe http://localhost:3100/ready
docker compose -f infra/docker-compose.staging-like.yml down -v
```

## 2. Before anything else: put the project in git

The project root is **not a git repository**, and `apps/mobile` contains its own nested
`.git` folder (created by the Expo template). Until this is fixed, CI and the deploy
workflow cannot run, and there is no history to roll back to.

Recommended (not done for you, because it changes history):

1. Back up `apps/mobile/.git` somewhere outside the project, then delete that folder.
2. In the project root: `git init`, check `git status` shows no `.env`, keys or `.apk`
   files (the root `.gitignore` excludes them), then commit.
3. Create a **private** GitHub repository and push.
4. Note: `Waylo-preview.apk` in the root is ignored by `.gitignore` on purpose.

## 3. First-time AWS setup (in this order)

Every step marked **$** starts billing and needs your approval. See `COST_ESTIMATE.md`.

1. **Create an AWS account** (payment card required). Turn on MFA for the root user. Create
   an IAM Identity Center user or IAM admin user for yourself; do not use root day to day.
2. **Install tools** on the PC: AWS CLI v2 and Terraform 1.10 or newer. Sign in with
   `aws configure sso` (or `aws configure`).
3. **Register the domain $** and create a Route 53 public hosted zone **$** for it. If the
   domain is at another registrar, set its name servers to the four the zone shows. Note the
   hosted zone ID.
4. **Create Terraform state storage $** (a few cents):
   ```powershell
   cd infra\terraform\bootstrap
   terraform init
   terraform apply -var state_bucket_name=<a-globally-unique-name>
   ```
5. **Create staging $**:
   ```powershell
   cd ..\envs\staging
   copy terraform.tfvars.example terraform.tfvars   # then edit it
   terraform init -backend-config="bucket=<the state bucket name>"
   terraform plan      # read what will be created
   terraform apply
   terraform output stack
   ```
   Certificate validation waits for DNS; if the name servers are not yet pointing at
   Route 53, `apply` will sit at the certificate step until they are.
6. **Confirm the alarm email**: AWS sends a subscription email to `alarm_email`; click the
   link or no alarm will reach you.
7. **Fill in the secrets** (section 4).
8. **Configure GitHub** (section 6), then run the **Deploy API** workflow once. Until that
   first deploy the service shows 0 running tasks, because no image has been pushed yet.
9. **Production $**: repeat steps 5–8 in `envs\production`, with
   `create_github_oidc_provider = false` (staging already created it in the same account).

## 4. Secrets

Rules: no secret is ever written in the repository, in `terraform.tfvars`, in a GitHub
variable or in the mobile app. `.env` files are git-ignored; `apps/api/.env.example` holds
placeholders only.

In AWS, the API reads secrets from **Secrets Manager** at start-up.

| Secret | Who sets it | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Terraform (generated) | Includes the generated database password. |
| `JWT_ACCESS_SECRET` | Terraform (generated) | Changing it signs every user out. |
| `SMTP_USER`, `SMTP_PASS` | You | Amazon SES SMTP credentials (or another provider). |
| `GOOGLE_MAPS_SERVER_KEY` | You | Server key restricted to Geocoding, Routes, Roads, Elevation. |
| `FCM_SERVICE_ACCOUNT_BASE64` | You | Base64 of the Firebase service-account JSON. |
| `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_KEY_BASE64` | You | From the Apple Developer account (Keys > APNs). |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | You, optional | Only if SMS sign-in is enabled. |
| `EXPO_ACCESS_TOKEN` | You, optional | Only for Expo push tokens. |
| `OBSERVE_APP_KEY`, `OBSERVE_APP_SECRET` | You, optional | NestJS Observe (section 10). |
| `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | You | Only with `PAYMENTS_PROVIDER=razorpay` (section 16). `RAZORPAY_KEY_ID` is not secret. |
| `PII_ENCRYPTION_KEY` | You | 32 bytes, base64. Encrypts PAN and bank details. Back it up securely; never rotate it without re-encrypting the stored data. |
| `LIVEKIT_API_SECRET` | You, optional | Only with `STREAMING_PROVIDER=livekit`. |

To set one: AWS console > Secrets Manager > `waylo-<environment>/<NAME>` > Retrieve secret
value > Edit > paste > Save. Terraform created each of these holding a single space, which
the API treats as "not configured", and it never overwrites what you save. To produce a
Base64 value in PowerShell:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\path\to\file.json"))
```

Running tasks read secrets only when they start. After changing a secret, run the
**Deploy API** workflow again (or ECS console > service > Update > Force new deployment).

Non-secret settings (mail host, bundle ID, feature switches) go in `extra_environment` in
`terraform.tfvars`; apply, then deploy.

The Terraform state file contains the generated database password and JWT secret. That is
why the state bucket is private, encrypted and versioned. Do not copy state files around.

## 5. Domain, DNS and HTTPS

- Terraform requests free ACM certificates for the API and CDN hostnames and creates the
  DNS records that validate them and that point the hostnames at the load balancer and
  CloudFront. Certificates renew automatically.
- HTTP on port 80 redirects to HTTPS. The API container itself speaks plain HTTP inside the
  private network; TLS ends at the load balancer.
- Email: verify the domain in Amazon SES and add the SPF, DKIM and DMARC records SES shows,
  or mail will land in spam. New SES accounts are in a sandbox until you request production
  access.
- The mobile app's API base URL must be the HTTPS hostname. iOS refuses plain HTTP.

## 6. Deploying the API

One-time GitHub setup:

1. Repository > Settings > Environments: create `staging` and `production`.
2. On each, add **Required reviewers** (yourself). A deploy then waits for your approval.
3. On each, add the environment **variables** listed at the top of
   `.github/workflows/deploy.yml`, copying the values from `terraform output stack`.
   `TASK_SUBNETS` is the subnet IDs joined with commas.

No AWS keys are stored in GitHub. The workflow assumes a role through OIDC that only this
repository's matching environment may use.

To deploy: GitHub > Actions > **Deploy API** > Run workflow > choose the branch and the
environment > approve. It builds and pushes the image, runs migrations as a one-off task,
rolls the service with no downtime, waits until it is stable and calls `/ready`.

Order for a release: merge to `main` (CI green) > deploy to staging > test on a phone >
deploy the same commit to production.

Infrastructure changes (sizes, new variables) go through `terraform plan` / `apply`,
followed by a deploy so that tasks pick up the new settings.

## 7. Database migrations

- Migrations are hand-written SQL in `apps/api/prisma/migrations` and applied with
  `prisma migrate deploy`. Never use `migrate dev` or `migrate reset` against a shared
  database.
- The deploy workflow runs them in a separate short-lived task **before** new code starts.
  If the migration fails, the service is not touched.
- CI applies every migration to an empty database on each pull request.
- **Expand, then contract.** A migration must not break the release that is currently
  running, because that release keeps serving during the rollout and is what a rollback
  returns to:
  1. Expand: add tables, nullable columns, indexes. Do not drop or rename.
  2. Ship code that works with both shapes; backfill.
  3. Contract in a later release: drop what is no longer used.
- Before a contract step in production, take a manual snapshot: RDS console > database >
  Actions > Take snapshot.
- PostGIS is enabled by the first migration; no manual database step is needed.

## 8. Seeding staging

At the time of writing there is no seed script in `apps/api`. To get a usable staging:

1. Set `ADMIN_BOOTSTRAP_EMAIL` in `extra_environment` to your email, apply and deploy.
2. Register in the app with that email; the account becomes an administrator.
3. Create test content through the app or the admin dashboard.

If a seed script is added later, run it the same way as migrations (a one-off ECS task
using the migration image with a different command), on staging only. Never seed production.

## 9. Scaling

| Lever | Where | Notes |
| --- | --- | --- |
| Number of API tasks | `api_desired_count`, `api_max_count` | Autoscaling adds tasks above 60% average CPU. |
| Task size | `api_cpu`, `api_memory` | Video processing (ffmpeg) is the heavy job; raise memory first. |
| Database | `db_instance_class`, `db_multi_az` | Changing class causes a short restart (failover on Multi-AZ). Storage grows automatically to 100 GB. |
| Cache | `cache_node_type`, `cache_replicas` | Holds queues and rate-limit counters; eviction is disabled, so watch the memory alarm. |
| Media | CloudFront | Scales by itself; cost follows usage. |

With more than one API task, real-time connections (Socket.IO) must use the **WebSocket
transport only**, because the load balancer has no sticky sessions. If the mobile client is
ever configured with HTTP long-polling, enable stickiness on the target group first.

Background jobs (BullMQ) run inside the API tasks. If video processing starts to slow the
API, the next step is a separate worker service from the same image; that is not built yet.

## 10. Monitoring, logging and error tracking

- **Logs**: CloudWatch log group `/waylo/<environment>/api`, JSON lines. Stream prefix `api`
  for the service and `migrate` for migration tasks. Retention 14 days (staging) or 30 days
  (production). Logs must never contain secrets, tokens, message text or coordinates.
- **Alarms** (email through SNS to `alarm_email`): load-balancer 5xx errors, unhealthy
  targets, API CPU and memory above 85%, database CPU above 80%, database free storage
  below 4 GB, database connections, cache memory above 80%.
- **Budget**: email at 80% of the monthly budget (actual) and 100% (forecast). It alerts; it
  does not stop anything.
- **Health**: `GET /health` (process is up) and `GET /ready` (database and Redis reachable).
  The load balancer uses `/ready`.
- **Error tracking and traces (optional)**: the API has NestJS Observe built in and sends
  nothing until it is linked. To link: run `npx @nestjs/observe link` in `apps/api`, approve
  in the browser, then copy the two values it writes to `.env` into the `OBSERVE_APP_KEY`
  and `OBSERVE_APP_SECRET` secrets of the environment and redeploy. It has a free tier;
  check its pricing before choosing a paid plan.
- **Uptime check (recommended, not configured)**: an external monitor on
  `https://api.<domain>/ready` every minute.

## 11. Backups and restore

- RDS takes automated daily backups and keeps transaction logs, giving **point-in-time
  recovery** to any second within the retention window: 3 days on staging, 14 days on
  production. A final snapshot is taken if the database is ever deleted, and production has
  deletion protection.
- The media bucket is private and S3 versioning is deliberately off, so that deleting an
  account or a post really removes the media. The consequence: media deleted by mistake
  cannot be recovered. Media is not otherwise backed up.
- Terraform state is versioned.

**Restore drill: do this on staging once before launch, and write down how long it took.**

1. RDS console > Automated backups > select the database > Actions > Restore to point in
   time. Choose a time, a **new** identifier (for example `waylo-staging-restore`), and the
   same subnet group and security group as the original.
2. Wait until the new instance is available. Connect and check row counts in a few tables.
3. To switch the API to it: update the `DATABASE_URL` secret with the new host name, then
   force a new deployment. (Bringing the restored instance under Terraform needs
   `terraform import`; get help before doing that on production.)
4. After the drill, delete the restored instance so it stops billing.

A restore creates a new database instance; it never overwrites the existing one. An
untested backup should not be counted on.

## 12. Rollback

| Situation | Action |
| --- | --- |
| New release fails its health checks during rollout | Automatic. ECS returns to the previous version and the workflow fails visibly. |
| New release is live but misbehaving | Run **Deploy API** with `rollback_image_tag` set to the git commit of the last good deploy (shown in that run's summary). No build, no migrations. Takes a few minutes. |
| A migration caused the problem | Roll the code back as above. Because of the expand-then-contract rule the old code still works with the new schema. Fix forward with a new migration. Do not hand-edit the production schema. |
| Data was damaged | Point-in-time restore (section 11) to just before the damage. |
| Bad infrastructure change | Revert the Terraform change in git, `plan`, `apply`. |

ECR keeps the 30 most recent images, so that is how far back a rollback can reach.

## 13. Incident basics

1. **Look**: is `/ready` answering? Which alarm fired? Check the ECS service events and the
   last 15 minutes of the log group.
2. **Stop the harm**: if it began right after a deploy, roll back first and investigate
   second.
3. **Common causes**: a secret left as a blank placeholder (the feature silently falls back,
   or the provider rejects the call); database connections exhausted (too many tasks for
   the instance size); cache memory full; an expired Apple push key; the Google daily cap
   reached (map lookups stop until midnight; this is the cap working).
4. **Suspected leak of a secret**: rotate it at the provider, update Secrets Manager,
   redeploy. For `JWT_ACCESS_SECRET`, changing it signs everyone out, which is what you want.
5. **Afterwards**: write down what happened, when, and what changes so it does not recur.

## 14. Mobile builds

The app is an Expo project in `apps/mobile` (bundle ID and Android package default to
`com.waylo.app`; the name can still be changed through configuration).

**API keys in the app**: only the two *mobile* Google Maps keys
(`GOOGLE_MAPS_ANDROID_API_KEY`, `GOOGLE_MAPS_IOS_API_KEY`) are built into the app, each
restricted in Google Cloud Console to the Maps SDK and to the app's identity (Android:
package name + SHA-1 signing fingerprint; iOS: bundle ID). The server key never goes in the
app. Provide them as EAS environment variables or local environment variables at build
time, not in committed files.

### 14.1 Android, built locally with Gradle

The project folder is inside OneDrive and has a space in its path, which breaks native
builds, so earlier preview builds were made from a short-path copy at `C:\wb\waylo`.

```powershell
robocopy "C:\Users\<you>\OneDrive\Desktop\Project x\apps\mobile" C:\wb\waylo /MIR /XD node_modules android ios .expo .git
cd C:\wb\waylo
npx -y npm@11 ci
npx expo prebuild --platform android
cd android
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:NODE_ENV = "production"
.\gradlew.bat assembleRelease
# result: android\app\build\outputs\apk\release\app-release.apk
```

Notes: `/MIR` makes `C:\wb\waylo` an exact copy and removes files there that are not in the
source. A release build for a real phone needs the `arm64-v8a` architecture (the default
builds all of them). A locally built APK is signed with a debug key unless you configure
your own keystore; that is fine for side-loading, not for Google Play.

### 14.2 Android with EAS (needed for Google Play)

```powershell
cd apps\mobile
npx eas-cli@latest login
npx eas-cli@latest init                 # once
npx eas-cli@latest build:configure      # once, creates eas.json
npx eas-cli@latest build --platform android --profile preview      # .apk to side-load
npx eas-cli@latest build --platform android --profile production   # .aab for Google Play
```

EAS creates and stores the upload keystore on the first build. Download a backup of it
from expo.dev (Credentials) and keep it somewhere safe.

### 14.3 iOS from Windows (no Mac)

Expo Go (used so far) cannot run the full app: background GPS, push notifications and
Google Maps on iOS need a real build. From Windows the only route is EAS cloud builds.

1. **Join the Apple Developer Program** ($99 per year) at developer.apple.com with your
   Apple ID. Approval can take from a few hours to a couple of days. **Nothing below works
   without it.**
2. **Development build** (installs straight onto your iPhone, connects to the dev server
   on the PC):
   ```powershell
   npx eas-cli@latest device:create      # open the link on the iPhone 16 Pro to register it
   npx eas-cli@latest build --platform ios --profile development
   ```
   Sign in with your Apple ID when asked; EAS creates the certificate and provisioning
   profile for you. When the build finishes, open the install link on the iPhone. Then on
   the phone: Settings > Privacy & Security > Developer Mode > On (restart required).
   Start the dev server with `npx expo start --dev-client`.
3. **Release build for TestFlight**:
   ```powershell
   npx eas-cli@latest build --platform ios --profile production
   npx eas-cli@latest submit --platform ios
   ```
   Before the first submit, create the app record in App Store Connect (My Apps > +) with
   the same bundle ID.
4. **TestFlight**: after processing (typically 10–30 minutes) the build appears under
   TestFlight in App Store Connect. Internal testers (up to 100 members of your team) can
   install immediately through the TestFlight app. External testers (up to 10,000, by email
   or public link) need a one-time Beta App Review. Builds expire after 90 days.
5. **Push notifications on iOS**: create an APNs key (Developer account > Keys), then store
   its key ID, team ID and Base64 contents in the secrets (section 4). Use
   `APNS_PRODUCTION=false` for development builds and `true` for TestFlight and App Store
   builds.
6. **App Store requirements to prepare**: a privacy policy URL, the App Privacy
   questionnaire (location, contacts, photos, identifiers), and clear location permission
   texts explaining why "Always" access is needed. Apple reviews background location
   closely. Because the app has account creation, it must also offer in-app account
   deletion.

No iOS build has been made, signed or installed as part of this work.

### 14.4 Google Play internal testing

1. Register a Google Play Console account ($25 once) and complete identity verification.
2. Create the app, then Testing > Internal testing > Create release > upload the `.aab`
   from the EAS production build. Add testers by email and share the opt-in link.
3. Fill in the Data safety form and the location permission declaration. Background
   location needs a short video showing the feature and a prominent in-app disclosure.
4. New personal accounts must run a closed test with at least 12 testers for 14 days before
   Google grants production access.

### 14.5 GitHub-triggered builds

`.github/workflows/mobile-build.yml` queues an EAS build from GitHub. It needs the
repository secret `EXPO_TOKEN` and an existing `apps/mobile/eas.json` (there is none in the
repository yet). iOS needs one interactive build first so that signing is set up.

### 14.6 Background GPS: real-device checklist

Emulators and Expo Go do not prove any of this. Test on the iPhone 16 Pro and at least one
Android phone, with a development or release build, outdoors.

Permissions
- [ ] First run asks for "While Using" location with a clear explanation.
- [ ] The upgrade to "Always" is requested only when starting a tracked activity, and the
      app still works (foreground only) if it is refused.
- [ ] With "Precise Location" off (iOS) or approximate only (Android), the app explains
      that tracking will be inaccurate rather than failing silently.
- [ ] Android 13+: the notification permission is requested; the tracking notification
      shows while recording.
- [ ] Motion / activity permission, if requested, can be refused without breaking tracking.

Recording
- [ ] Start an activity, lock the screen, keep the phone in a pocket for 30+ minutes while
      walking or riding. The route is continuous, with no straight-line jumps.
- [ ] iOS shows the blue location indicator while recording in the background.
- [ ] Switch to other apps (camera, music, maps) during recording; recording continues.
- [ ] Pause, resume and auto-pause behave correctly at traffic stops.
- [ ] Distance, duration, pace and elevation are plausible against a known route.
- [ ] A 2-hour recording does not crash, and battery use is acceptable (note the percentage
      used).

Interruptions
- [ ] Phone call during recording.
- [ ] Airplane mode / no signal for 10 minutes: points are stored on the phone and upload
      when the connection returns, with no duplicates.
- [ ] Tunnel or indoor section: no wild spikes; bad-accuracy points are discarded.
- [ ] Force-quit the app during recording: on reopening, the activity is recovered or the
      user is clearly told what was saved.
- [ ] Phone restart during recording: same.
- [ ] Low Power Mode (iOS) and Battery Saver (Android) on.
- [ ] Android: with battery optimisation left at the default on a Samsung, Xiaomi, OnePlus
      or similar phone, tracking survives 30+ minutes with the screen off; if not, the app
      guides the user to the right setting.

Privacy
- [ ] The saved public route hides the start and end near home (privacy zones) and other
      users never receive the raw track.
- [ ] Live location sharing stops when the activity ends and when the user turns it off.
- [ ] Revoking location permission in system settings mid-recording is handled without a
      crash.

After each test, check the activity on the server (admin dashboard or API) matches what the
phone showed.

## 15. Launch readiness: evidence to collect

Do not call the app production-ready until each of these has been done and recorded:

- [ ] API source compiles; CI is green on GitHub (typecheck, lint, unit, e2e, image build).
- [ ] `terraform plan` reviewed and `apply` succeeded for staging.
- [ ] Deploy workflow has run successfully on staging, and a rollback has been rehearsed.
- [ ] Database restore drill completed on staging.
- [ ] Alarm and budget emails confirmed as received.
- [ ] Every required secret is filled in; email, push and Google Maps verified with real
      credentials on staging.
- [ ] Signed iOS build installed on the iPhone 16 Pro through TestFlight; Android build
      installed through Play internal testing.
- [ ] Background GPS checklist passed on both platforms.
- [ ] Privacy policy, account deletion and store declarations complete.

## 16. Creator monetisation: what a deployment needs before real money

Added 9 December 2026. Background and checklists: `docs/MONETISATION.md`. Nothing in this
section has been done; the Terraform in `infra/` has **not** been updated for it (the new
secrets and the storage rule below must be added there before a cloud deployment).

**Never in production**

- `PAYMENTS_PROVIDER=mock` or `PAYOUT_PROVIDER=mock`. The API refuses to start with either
  when `NODE_ENV=production`. They exist so development and tests can run without money.
- The mock completion route (`POST /api/v1/payments/:id/mock-complete`) answers 404 unless
  the mock provider is active.

**Settings to add**

| Setting | Value |
| --- | --- |
| `PAYMENTS_PROVIDER` | `razorpay` once the account is live; `none` until then (paid features answer 503). |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | From the Razorpay dashboard. Secrets go in Secrets Manager. |
| `PAYOUT_PROVIDER`, `RAZORPAYX_ACCOUNT_NUMBER` | `razorpayx` and the RazorpayX account, when payouts are to be sent. |
| `PII_ENCRYPTION_KEY` | Generate once per environment and store as a secret. |
| `STREAMING_PROVIDER`, `LIVEKIT_*` | Only when live video is wanted. |

Generate the PII key (PowerShell):

```powershell
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
```

or `openssl rand -base64 32`. Without this key the KYC route answers 503 in production, so
creators cannot be paid. If the key is lost, stored PAN and bank details cannot be read and
every creator must submit KYC again.

**Webhook**

- Register `https://<api-domain>/api/v1/payments/webhooks/razorpay` in the Razorpay
  dashboard, with a secret equal to `RAZORPAY_WEBHOOK_SECRET`, and the events listed in
  `docs/MONETISATION.md` section 7. RazorpayX payout events use the same URL.
- The route is public on purpose: the signature is the credential. Do not put it behind
  authentication, and do not let a proxy, WAF rule or API gateway rewrite, re-encode or
  decompress-and-recompress the body: the signature is checked against the exact bytes
  received (the API is started with raw-body capture for this).
- It must be reachable over HTTPS from the internet. It cannot be tested from this PC's
  home network without a tunnel.
- A failed delivery is answered with a 5xx so the provider retries; duplicates are ignored.

**Private media for exclusive posts**

Exclusive (subscribers-only) media is stored under the `x/` prefix of the media bucket and
served only as 30-minute signed links. Public media is under `u/`. The code alone does not
stop someone who guesses an object address; the storage configuration must:

1. Bucket policy: allow public (or CloudFront origin) `s3:GetObject` on
   `arn:aws:s3:::<bucket>/u/*` **only**, never on the whole bucket.
2. CloudFront: serve the `u/*` path pattern only; no behaviour for `x/*`.
3. Keep "Block public access" for ACLs on. The API's role needs `s3:GetObject`,
   `s3:PutObject`, `s3:DeleteObject` on both prefixes, and `s3:ListBucket`.

After applying it, verify by hand: an `x/…` object address without a signature must return
403. This could not be tested locally (the local storage stand-in has no access rules).

**Database**

- The two monetisation migrations are additive and run with the normal migration task.
- Back up before the first deployment that includes them, as for any release.
- The ledger is protected by a database trigger. Maintenance scripts
  that try to update or delete those rows will fail by design.

**First-day administration**

1. Sign in to the admin dashboard as an admin.
2. Monetisation → Programmes: set the founding programme's opening and closing dates.
3. Monetisation → Settings: review the withdrawal minimum, hold days, price limits and, on
   your accountant's advice, `tax.gstBps` and `payout.tdsBps` (both 0 by default).
4. Approve creators as they apply.

**Evidence to collect before accepting real money**

- [ ] Razorpay sandbox checklist (`docs/MONETISATION.md` section 7) passed, including
      RazorpayX payouts.
- [ ] Webhook reachable over HTTPS; signature rejection confirmed.
- [ ] `x/` objects confirmed private in the real bucket and CDN.
- [ ] `PII_ENCRYPTION_KEY` set and backed up; KYC submit and review tried end to end.
- [ ] Tax settings decided with a chartered accountant.
- [ ] App-store billing position decided (`docs/MONETISATION.md` section 9).
- [ ] Legal terms for creators and subscribers written and reviewed.
