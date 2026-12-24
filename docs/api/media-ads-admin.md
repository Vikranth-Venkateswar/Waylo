# Media, ads, sponsored events, reports and admin API

All routes are under `/api/v1` and require `Authorization: Bearer <access token>` unless marked **public** or **optional**. Errors are `{ statusCode, message, error, code? }`. Lists are `{ items, nextCursor }` with `?limit=&cursor=`.

Contents: [Media](#media) · [Ads](#ads) · [Sponsored events](#sponsored-events) · [Reports](#reports) · [Admin](#admin-api) · [Seed data](#seed-data)

---

## Media

Files never pass through the API. The app asks for a one-time upload address, sends the bytes straight to storage, then tells the API to check and process the file.

### Upload protocol (what the mobile app does)

**1. Ask for an upload address**

```http
POST /media/uploads
{ "type": "image", "contentType": "image/jpeg", "sizeBytes": 2483921, "purpose": "post" }
```

- `type`: `image` | `video`
- `contentType`: `image/jpeg`, `image/png`, `image/webp`, `image/heic`, `image/heif`, `video/mp4`, `video/quicktime`
- `purpose`: `post` (default) | `story` | `avatar` | `cover` | `activity` | `message` | `ad`
- Size limits: images 15 MB, videos 250 MB (`MEDIA_MAX_IMAGE_BYTES`, `MEDIA_MAX_VIDEO_BYTES`)

`201` response:

```json
{
  "media": { "id": "…", "type": "image", "status": "pending", "uri": "…", "purpose": "post", "contentType": "image/jpeg", "createdAt": "…" },
  "upload": { "method": "PUT", "url": "https://…signed…", "headers": { "Content-Type": "image/jpeg" }, "expiresAt": "…", "maxBytes": 15728640 }
}
```

Errors: `400 unsupported_media_type`, `413 file_too_large` (body includes `maxBytes`).

**2. Send the file to `upload.url`**

`PUT` the raw bytes with exactly the headers in `upload.headers`. No `Authorization` header: the address itself is the permission, and it expires at `upload.expiresAt` (15 minutes). With Expo: `FileSystem.uploadAsync(url, fileUri, { httpMethod: 'PUT', headers, uploadType: BINARY_CONTENT })`.

**3. Tell the API it is there**

```http
POST /media/{id}/complete      → 200 with the media object
```

The API checks that the object exists, its real size, and its first bytes (a `.jpg` that is really something else is rejected). Errors: `409 upload_missing` (step 2 did not finish; retry it), `400 empty_file`, `400 file_too_large`, `400 content_mismatch`. On the three `400`s the stored object is deleted and the media becomes `failed`. Calling `complete` twice is safe.

**4. Wait for `ready`**

```http
GET /media/{id}
```

`status` moves `pending → uploaded → processing → ready` (or `failed`, with a human-readable `note`). Poll about once a second; images are normally ready within a second or two. Attach the media `id` to a post, story, profile, message or activity only when it is `ready`.

```json
{ "id": "…", "type": "image", "status": "ready", "uri": "https://…/lg.jpg", "thumbnailUri": "https://…/thumb.jpg", "aspect": 1.5, "purpose": "post", "contentType": "image/jpeg", "sizeBytes": 412345, "createdAt": "…" }
```

**Delete an unused upload**

```http
DELETE /media/{id}     → 204       (409 media_in_use if it is still attached to something)
```

Other people's media ids answer `404`.

### What processing does

| | Images | Videos |
| --- | --- | --- |
| Orientation | Rotated upright from EXIF | kept |
| Metadata | **All EXIF removed, including GPS position**, from every stored copy, the original included | Removed when ffmpeg is available |
| Renditions | `sm` 320 px, `md` 720 px, `lg` 1440 px, `thumb` 400×400 | poster frame + 720p MP4 (`uri`, capped at 1.5 Mbps) + 480p MP4 (`uriLow`, 0.8 Mbps) when ffmpeg is available; the original upload is then deleted |
| Dimensions | `width`, `height` → `aspect` | `durationSec`, dimensions (with ffmpeg) |

Video transcoding uses the `ffmpeg` program if it is on the server's `PATH` (or at `FFMPEG_PATH`). Without it a video is still accepted and served as uploaded, becomes `ready`, and carries `note: "video_not_transcoded: …"`; in that case no poster is generated and **container metadata is not stripped**. The production container image should include ffmpeg. With ffmpeg, both renditions come from one encode (H.264, AAC, faststart, metadata stripped), the 720p file becomes the stored file and the original is deleted, so a video costs storage for its two small renditions only. Uploads that failed processing have their files removed by the hourly clean-up 24 hours later (unless still attached somewhere). The app plays `uriLow` on mobile data and `uri` on Wi-Fi.

Processing runs on the `media-processing` BullMQ queue (3 attempts, exponential back-off).

### Video hosting on Bunny Stream (optional)

With `BUNNY_STREAM_LIBRARY_ID`, `BUNNY_STREAM_API_KEY` and `BUNNY_STREAM_CDN_HOST` all set, public videos are hosted on Bunny Stream instead of being encoded on our server:

1. The phone uploads to our storage exactly as above (the Bunny key never leaves the server).
2. On `complete`, the server creates a Bunny video and streams the file to it (not held in memory). The media stays `processing`.
3. Every 20 seconds the server asks Bunny about videos it is encoding (`MediaQueue.checkBunny`). When one is finished the media becomes `ready`, `uri` is Bunny's adaptive HLS playlist (`https://<cdn host>/<video id>/playlist.m3u8`), `thumbnailUri` its thumbnail, and our stored original is deleted.
4. If Bunny refuses the upload (wrong key, trial ended, account paused), reports an encoding error, or has not finished after 20 minutes, its copy is deleted and the video is encoded on our server as described above. Nothing is lost.

Subscribers-only videos (purpose `exclusive`) are never sent to Bunny, because its links are public; they stay private objects with expiring links. For the same reason a video already published on Bunny cannot be moved into a subscribers-only post (409 `video_published_publicly`). Deleting media, the failed-upload clean-up and account erasure also delete the Bunny copy. The Bunny video id is kept in the media row's `variants.bunnyVideo`.

Library settings to choose in the Bunny dashboard (they decide the bill):
- Encoding: enable only 360p, 480p and 720p (no 1080p or higher). Keep "Keep original files" off.
- Storage replication: the main region only (each extra region is charged again).
- CDN token authentication: off (public posts; the API never hands out links to private videos).
- Pricing tier of the library's CDN: check that viewers in India are served at the expected price before switching to the cheaper "Volume" network.

### Housekeeping

- Uploads that were started but never completed are removed after 24 hours (hourly job).
- When an account is erased, every object under `u/<userId>/` is deleted from storage.

### Limits and known gaps

- **Single PUT only.** Multipart / resumable upload is not implemented; a failed upload restarts from zero. Acceptable at the 250 MB limit; revisit if longer videos are allowed.
- **HEIC / HEIF** uploads are accepted but the bundled image library cannot decode them on this build, so they end as `failed` with a clear note. The app should convert to JPEG before uploading (`expo-image-picker` does this by default; `expo-image-manipulator` otherwise).
- A browser uploading directly (the admin dashboard) needs the bucket's CORS policy to allow `PUT` from that origin. Native apps do not.

---

## Ads

Advertising and sponsorship (sponsors, campaigns, sponsored events) are separate from creator monetisation (subscriptions, wallet and payouts), which is described in `docs/MONETISATION.md`.

### Placement rules (enforced by the server)

- An ad can appear in exactly two places: the **home feed** (`homeFeed`) and **stories** (`story`). Any other `placement` is a `400`. There is no placement for activity tracking, route maps, live group rides, emergency or other safety screens, so an ad cannot be served there.
- Every ad object carries `sponsored: true` and `label: "Sponsored"`. The app must show that label on the ad.
- An ad is served only when the ad is `ACTIVE` (approved by an administrator), its campaign is `ACTIVE` and inside its start and end dates, its sponsor is `ACTIVE`, and the campaign is under its impression cap.
- Targeting uses only the activity interests a person chose on their profile. Location history, routes and activity data are never used, and ad events are never joined to location data.
- Sponsors receive daily totals only. No report contains a user or a place.

### Get ads to show

```http
GET /ads/next?placement=homeFeed&count=2
```

`placement`: `homeFeed` | `story` (required). `count`: 1–3 (default 1). Returns up to `count` different ads, chosen by weighted rotation. An empty list is normal: show nothing.

```json
{ "items": [ {
  "id": "…", "placement": "homeFeed", "sponsored": true, "label": "Sponsored",
  "sponsor": { "name": "Trailhead Gear", "logoUri": "https://…", "website": "https://…" },
  "headline": "Panniers that survive the monsoon", "body": "Waterproof, lockable…",
  "media": { "id": "…", "type": "image", "uri": "https://…", "thumbnailUri": "https://…", "aspect": 1.33, "status": "ready" },
  "ctaLabel": "See the range", "ctaUrl": "https://…"
} ] }
```

Suggested use: one ad after every 6–8 feed posts; one ad between story groups, not inside a person's own stories.

### Record that an ad was seen or tapped

```http
POST /ads/{id}/impression     → 200 { "counted": true }
POST /ads/{id}/click          → 200 { "counted": true }
```

Send `impression` when at least half of the ad has been on screen for one second; send `click` when the button is tapped, then open `ctaUrl` in the in-app browser. Repeats from the same person are ignored for 60 seconds (impressions) and 10 seconds (clicks) and answer `{ "counted": false }`, so the app does not need its own de-duplication. `404` if the ad is not currently active.

---

## Sponsored events

Brand-sponsored journeys, riding events, activity challenges and events. Visible when published and the campaign is active or scheduled.

| Route | Sign-in | |
| --- | --- | --- |
| `GET /sponsored-events?kind=&activityType=&when=&limit=&cursor=` | optional | Upcoming and running events, soonest first. `kind`: `journey` `challenge` `ride` `event`. `when`: `active` `upcoming` `all`. Ended events are not listed. |
| `GET /sponsored-events/{id}` | optional | One event (still readable after it ends). |
| `GET /sponsored-events/{id}/leaderboard?limit=` | optional | Rank, user summary, progress, completed. Never routes or locations. |
| `POST /sponsored-events/{id}/join` | required | `200` with the event. Idempotent. `409 event_ended`. |
| `DELETE /sponsored-events/{id}/join` | required | `204`. Idempotent. |

```json
{ "id": "…", "kind": "challenge", "sponsored": true, "label": "Sponsored",
  "sponsor": { "name": "…", "logoUri": "…", "website": "…" },
  "title": "Monsoon 100", "description": "…", "activityType": "cycling",
  "startsAt": "…", "endsAt": "…", "state": "active",
  "locationName": "…", "coord": { "latitude": 12.6, "longitude": 80.2 }, "routePreview": [ … ],
  "goal": { "type": "distanceKm", "value": 100, "unit": "km" },
  "cover": { … }, "participantCount": 214,
  "me": { "joined": true, "progress": 42.5, "completed": false } }
```

`me` is present only for signed-in callers. `state`: `upcoming` | `active` | `ended`. Goal types: `distanceKm`, `activityCount`, `movingHours`, `elevationM`.

**Challenge progress** is calculated by the server from the participant's own completed activities that fall inside the event's dates (and match its activity type, if it has one). It updates when an activity finishes (`activity.completed`) and when someone joins. It is recalculated from the activities, not added to, so a repeated event cannot double count. Simulated / demo activities never count, and an activity with no reliable altitude adds nothing to an elevation goal.

---

## Reports

```http
POST /reports
{ "targetType": "post", "targetId": "<uuid>", "reason": "spam", "details": "optional, up to 1000 characters" }
```

- `targetType`: `user` `post` `comment` `message` `group` `activity` `story` `community`
- `reason`: `spam` `harassment` `hate` `nudity` `violence` `dangerousActivity` `impersonation` `privacy` `scam` `other`

`201` for a new report. `200` with `alreadyReported: true` if the caller already has an open report on the same thing (no duplicate is created). `404` if the target does not exist; a message can be reported only by a member of its conversation. `400` when reporting yourself. Limit: 20 per minute.

```http
GET /reports/mine?limit=&cursor=
```

The caller's own reports with `status` (`open` `reviewing` `actioned` `dismissed`) and, once handled, `resolution`. The reported person is never told who reported them.

---

## Admin API

Base path `/admin`. Roles come from the database on every request (not from the token), so a role change or suspension takes effect immediately. **Every route that changes something writes an audit-log entry** (who, what, target, details, IP, time). `M` = moderator or administrator, `A` = administrator only.

### Users

| | Route | |
| --- | --- | --- |
| M | `GET /admin/me` | The signed-in staff member and role |
| M | `GET /admin/users?q=&status=&role=` | Search by name, username, email |
| M | `GET /admin/users/{id}` | Profile, counts, reports, recent staff actions |
| M | `POST /admin/users/{id}/suspend` `{ reason, until? }` | Blocks sign-in and API access at once; revokes sessions, removes push devices, stops live location sharing |
| M | `POST /admin/users/{id}/unsuspend` | |
| M | `POST /admin/users/{id}/sign-out` | Revokes every session (`204`) |
| A | `PATCH /admin/users/{id}/role` `{ role }` | `user` `moderator` `admin` |
| A | `PATCH /admin/users/{id}/verified` `{ isVerified }` | |
| A | `DELETE /admin/users/{id}?purge=true|false` | Default: hidden now, erased after the grace period. `purge=true`: erased immediately, including stored media |

Moderators cannot act on staff accounts; nobody can suspend, demote or delete themselves.

### Content

| | Route | |
| --- | --- | --- |
| M | `GET /admin/content/{kind}?q=&removed=true|false|all&userId=` | `kind`: `posts` `comments` `stories` `groups` `communities` |
| M | `POST /admin/content/{kind}/{id}/remove` `{ reason }` | Sets `removedAt` (the row is kept), adjusts counters, stops location sharing in a removed group |
| M | `POST /admin/content/{kind}/{id}/restore` | |

Private messages are not browsable by staff.

### Reports queue

| | Route | |
| --- | --- | --- |
| M | `GET /admin/reports?status=&targetType=` | |
| M | `GET /admin/reports/{id}` | Report + a preview of the target + how many other reports it has. Message bodies are never included |
| M | `POST /admin/reports/{id}/review` | `open → reviewing` |
| M | `POST /admin/reports/{id}/action` `{ resolution, removeContent? }` | Resolves every open report on the same target; optionally removes the post / comment / story / group / community |
| M | `POST /admin/reports/{id}/dismiss` `{ resolution }` | |

### Sponsors, campaigns, ads, sponsored events (A)

| Route | |
| --- | --- |
| `GET/POST /admin/sponsors`, `GET/PATCH/DELETE /admin/sponsors/{id}` | Delete archives the sponsor if it has campaigns |
| `GET/POST /admin/campaigns`, `GET/PATCH/DELETE /admin/campaigns/{id}` | `type`: `advertising` `sponsoredJourney` `sponsoredChallenge` `sponsoredRide` `sponsoredEvent`. Optional `targeting.activityTypes`, `impressionCap`. Only drafts can be deleted |
| `POST /admin/campaigns/{id}/status` `{ status }` | Allowed moves: draft → scheduled, active · scheduled → active, paused, draft · active → paused, ended · paused → active, ended · ended is final. Otherwise `409 invalid_transition` with `allowed` |
| `GET/POST /admin/ads`, `GET/PATCH/DELETE /admin/ads/{id}` | `placement`: `homeFeed` `story` only. Created as `draft`. An ad that has been shown cannot be deleted |
| `POST /admin/ads/{id}/approve` · `/pause` · `/reject` | |
| `GET/POST /admin/sponsored-events`, `GET/PATCH/DELETE /admin/sponsored-events/{id}` | `kind`, dates, optional place and goal. An event people have joined cannot be deleted |
| `POST /admin/sponsored-events/{id}/publish` · `/unpublish` | |
| `GET /admin/reporting/campaigns/{id}` | Totals, cap usage, per-ad and per-day figures, event participation |
| `GET /admin/reporting/ads/{id}` | Totals and per-day figures |
| `GET /admin/reporting/events/{id}` | Participants, completions, joins per day |

### Insights

| | Route | |
| --- | --- | --- |
| M | `GET /admin/analytics/overview?days=30` | Users, activity, posts, groups, open reports, ad totals, daily sign-ups and activities (1–365 days) |
| M | `GET /admin/system/health` | Database, Redis, storage, media queue, Google Maps usage against the daily cap, which integrations are configured (true / false only, never a credential) |
| A | `GET /admin/costs` | Media hosting cost this month against the budget: one line per service (actual from Bunny's bill when `BUNNY_BILLING_API_KEY` is set, otherwise an estimate from stored bytes), projection to month end, stored files by host and type, Bunny charges / balance / delivered traffic / views, and which budget alerts were sent. Amounts in US dollars. Bunny errors are reported as text without any key |
| A | `GET /admin/audit-logs?actorId=&action=&targetType=&targetId=` | `action` matches by prefix, e.g. `campaign.` |

Audit actions: `user.suspend` `user.unsuspend` `user.sign_out` `user.role` `user.verify` `user.unverify` `user.delete` `user.purge` · `post|comment|story|group|community.remove` / `.restore` · `report.review` `report.action` `report.dismiss` · `sponsor.create|update|archive|delete` · `campaign.create|update|status|delete` · `ad.create|update|approve|pause|reject|delete` · `sponsored_event.create|update|publish|unpublish|delete`.

### Costs and budget alerts

The dashboard's **Costs** page (administrators only) reads `GET /admin/costs`.

- **Budget:** `COSTS_MONTHLY_BUDGET_USD` (default 5; 0 turns alerts off).
- **Estimates:** Cloudflare R2 at $0.015 per GB-month above the 10 GB free allowance, and Bunny storage at $0.02 per GB-month with Bunny's $1 monthly minimum. The rates are in `src/modules/admin/costs.ts`. Bunny delivery is not in the estimate.
- **Actual Bunny bill:** set `BUNNY_BILLING_API_KEY` to a Bunny scoped API key with read-only `Billing.Read` and `VideoLibrary.Read` access. Without it, the page shows estimates only.
- **Alerts:** once an hour (`AdminCostsService.alertCron`, single instance through an advisory lock), when month-to-date cost crosses 50, 75, 90 or 100% of the budget, every active administrator gets a `system` notification. It is sent once per threshold per month, and only for the highest new one. At 90% and above it ignores notification preferences.

### Making the first administrator

Accounts are created as ordinary users. Promote the first administrator in the database (`UPDATE users SET role = 'ADMIN' WHERE email = '…'`), or use the seed accounts locally; after that, roles are managed from the dashboard.

---

## Seed data

```bash
cd apps/api
npm run db:seed
```

Creates an administrator, a moderator, five demo members, follows, six simulated activities with routes, posts, likes, comments, a community, an upcoming group ride, a demo sponsor with two campaigns, three ads (one draft), two sponsored events and one open report. It can be run repeatedly without duplicating anything, **refuses to run when `NODE_ENV=production`**, and marks every activity `SIMULATED`. Sign-in details are printed at the end; set `SEED_PASSWORD` to choose the password. Demo images are uploaded only if media storage is reachable.

---

## Tests

| File | Tests | Covers |
| --- | --- | --- |
| `test/admin-costs.e2e-spec.ts` | 4 | Costs summary admin-only, Bunny bill / usage / views with a fake Bunny API, budget alerts sent once per threshold to administrators only, wrong billing key reported without leaking it |
| `test/media-bunny.e2e-spec.ts` | 6 | Bunny Stream hand-off, finishing, fallback to local encoding (refused upload, encoding error), subscribers-only videos kept private, deletion and account purge (fake Bunny API) |
| `test/media.e2e-spec.ts` | 13 | Real uploads to local S3, EXIF/GPS stripping, orientation, type / size / content checks, corrupt files, video without ffmpeg, ownership, delete / in-use, stale clean-up, failed-upload clean-up, account purge |
| `test/ads.e2e-spec.ts` | 20 | Placement validation, labelling, eligibility by status / dates / sponsor / cap, interest targeting, weighting, impression and click de-duplication and daily roll-up, sponsored events, challenge progress, leaderboard |
| `test/moderation.e2e-spec.ts` | 8 | Filing, de-duplication, every target type, message privacy, validation, own-report listing |
| `test/admin.e2e-spec.ts` | 25 | 401 / 403 on all 50 admin routes, moderator limits, suspension blocking sign-in and API access, roles, deletion and purge, content removal, reports queue, sponsor / campaign / ad / event management, reporting, analytics, health, audit log |

Run one: `npx vitest run --config ./vitest.config.e2e.ts test/admin.e2e-spec.ts`.
