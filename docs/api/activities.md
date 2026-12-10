# Activities and GPS engine API

Recording, uploading, processing and reading activities (rides, drives, runs, walks, hikes).
Code: `apps/api/src/modules/activities`. Tests: `apps/api/test/activities.e2e-spec.ts` and `apps/api/src/modules/activities/engine/engine.spec.ts`.

- Base path: `/api/v1`. Every route needs `Authorization: Bearer <access token>`.
- Errors: `{ statusCode, message, error, code? }`. Where a `code` exists it is listed below.
- Enum values are camelCase strings. Activity types: `motorcycle`, `car`, `cycling`, `running`, `walking`, `hiking`.
- Someone else's activity that the caller may not see answers `404`, the same as one that does not exist.

## 1. Lifecycle

```
DRAFT ──ready──▶ READY ──start──▶ RECORDING ◀──resume── PAUSED
                                   │   └────pause────▶  │
                                   └──────finish────────┴──▶ COMPLETED
DRAFT / READY / RECORDING / PAUSED ──discard──▶ DISCARDED
```

| Call | From | To |
| --- | --- | --- |
| `POST /activities/:id/ready` | draft | ready |
| `POST /activities/:id/start` | ready | recording |
| `POST /activities/:id/pause` | recording | paused |
| `POST /activities/:id/resume` | paused | recording |
| `POST /activities/:id/finish` | recording, paused | completed |
| `POST /activities/:id/discard` | draft, ready, recording, paused | discarded |

- Any other move answers `409` with `code: "invalid_transition"` and `status` (the current state).
- Repeating a call whose result is already in place answers `200` with the current activity. Retrying is always safe.
- One user can have one activity in `recording` / `paused` at a time. Starting a second answers `409`, `code: "activity_in_progress"`, `activityId` (the one in progress).
- All lifecycle calls return the full `Activity` object (section 5).

### Create

`POST /activities` → `201` (created) or `200` (this `clientId` was already created; same body).

```json
{
  "clientId": "7d1a…-uuid",
  "type": "motorcycle",
  "title": "Sunday ECR ride",
  "description": "optional",
  "visibility": "followers",
  "destination": { "name": "Mahabalipuram", "latitude": 12.6208, "longitude": 80.1945 },
  "groupId": "uuid of a group the user has joined",
  "draft": false,
  "source": "device"
}
```

Only `type` is required.

| Field | Notes |
| --- | --- |
| `clientId` | 8 to 64 characters, generated on the device (a UUID). Unique per user. **Always send it**: it is what makes a retried create return the same activity. |
| `title` | Defaults to "Motorcycle ride", "Drive", "Cycle ride", "Run", "Walk" or "Hike". |
| `visibility` | `public`, `followers`, `private`. Defaults to the user's setting. |
| `groupId` | The caller must be a `JOINED` member, otherwise `403`, `code: "not_group_member"`. |
| `draft` | `true` creates a `draft`; otherwise the activity is `ready`. |
| `source` | `device` (default) or `simulated`. Simulated activities are flagged `simulated: true` everywhere and never count in analytics or records. |

### Start, pause, resume, discard

Optional body `{ "at": <timestamp> }`. Timestamps are epoch milliseconds or ISO-8601 with an offset.

### Finish

`POST /activities/:id/finish`, optional body:

```json
{ "at": 1765250000000, "title": "…", "description": "…", "visibility": "public" }
```

- `at` is when the user stopped recording. Without it the server uses the time of the last sample it holds, or the current time when it holds none.
- Finishing processes the samples the server has **at that moment** and returns the finished `Activity`. Samples that arrive later are merged in (section 2).
- After processing, `startedAt` is the time of the first accepted sample, and `endedAt` is never earlier than the last accepted sample.

### Edit, delete, reprocess

| Call | Notes |
| --- | --- |
| `PATCH /activities/:id` | Any of `title`, `description` (null clears), `visibility`, `type`. Changing `type` on a completed activity processes it again with the new type's thresholds. |
| `DELETE /activities/:id` → `204` | Soft delete. The activity disappears from every list, analytics and records. |
| `POST /activities/:id/reprocess` | Completed activities only. Rebuilds everything from the stored samples. Limited to 10 calls a minute. |

## 2. Sample upload and retry protocol

`POST /activities/:id/points` → `200`

```json
{
  "points": [
    { "seq": 0, "t": 1765246400000, "lat": 12.90001, "lng": 80.10002,
      "alt": 14.2, "speed": 8.4, "heading": 181, "acc": 5, "altAcc": 4,
      "cadence": null, "power": null, "hr": null, "paused": false }
  ]
}
```

| Field | Required | Meaning |
| --- | --- | --- |
| `seq` | yes | Integer from 0, increasing by one per sample for this activity. Assigned once on the device and never reused or changed. |
| `t` | yes | When the fix was taken (the location API's timestamp, not the upload time). Epoch ms preferred. |
| `lat`, `lng` | yes | Degrees. |
| `alt` | no | Metres. Leave out when the device has none. |
| `speed` | no | m/s from the location API. Leave out or send `null` when unknown (never 0 as a placeholder). |
| `heading` | no | Degrees. |
| `acc` | no | Horizontal accuracy radius in metres. Send it whenever the platform gives it. |
| `altAcc` | no | Vertical accuracy in metres. |
| `cadence`, `power`, `hr` | no | Real sensor readings only. Never send estimates. |
| `paused` | no | `true` for marker samples recorded while paused (see below). |

Response:

```json
{ "received": 500, "inserted": 500, "duplicates": 0, "lastSeq": 499, "status": "recording", "reprocessed": false }
```

| Field | Meaning |
| --- | --- |
| `received` | Samples in the request. |
| `inserted` | Samples stored by this request. |
| `duplicates` | Samples the server already had (`received − inserted`). |
| `lastSeq` | Highest sequence number the server holds. A hint only: it does not mean every lower number arrived. |
| `status` | The activity's state after the call. |
| `reprocessed` | `true` when the activity was already completed and its results were rebuilt with these samples. |

Limits and errors:

- 1 to 1000 samples per request, otherwise `400`. The production body limit is 2 MB.
- `409 code: "not_recording"`: the activity is draft, ready or discarded.
- `409 code: "upload_window_closed"`: the activity was completed more than 7 days ago.
- `404`: not the caller's activity.
- Rate limit: 600 requests a minute per user.

### What the device must do

1. **Write every fix to local storage first**, with its `seq`, before any network call. The local queue is the source of truth until the server confirms.
2. **Upload in batches** in `seq` order: every 15 to 30 seconds or every 100 to 200 samples while online, and up to 1000 per request when draining a backlog. Do not send one request per fix.
3. **A `200` means the whole batch is stored.** Delete those samples from the local queue only after a `200`. `inserted + duplicates` always equals `received`.
4. **On anything else, keep the batch and send the same batch again**: network error, timeout, `5xx`, `429` (wait for `Retry-After`). Sending a batch twice is harmless: the server keeps one row per `(activity, seq)`.
5. **On `401`**: refresh the session (`POST /auth/refresh`), then send the same batch with the new token. Nothing from the failed request was stored.
6. **Order does not matter.** Batches may arrive out of order, overlap, or be shuffled inside. Results are identical.
7. **Finish does not wait for the queue.** Call `finish` with `at` when the user stops, even with samples still queued or with no connection (queue the call). Keep draining the queue afterwards: the server accepts samples for a completed activity for **7 days** and rebuilds the results each time (`reprocessed: true`). Fetch `GET /activities/:id` again after the last batch.
8. **A fully offline activity** is the same calls sent later, in order: `POST /activities` (with `clientId`), `start` with `at`, all batches, `finish` with `at`.
9. **After an app restart**: `GET /activities/active` returns the activity in progress (or `{ "activity": null }`) with `pointCount` and `lastClientSeq`. Continue numbering from the local queue's own highest `seq`, never from the server's.
10. **On `409 not_recording` or `upload_window_closed`**: stop retrying and drop that queue.

### Pauses

The server knows about pauses from the samples, not from the pause / resume calls, so it works offline:

- When the user pauses, record one sample with `paused: true` (last known position, current time).
- While paused, record nothing, or only `paused: true` samples.
- Just before resuming, record one more `paused: true` sample (current time).

Time between a `paused: true` sample and its neighbours counts as neither moving nor stopped, and any movement across it adds no distance. Still call `pause` / `resume` when online so `status` is right for other screens.

## 3. What processing produces

Run on finish, on every late batch, on `reprocess`, and on a type change. Rejected samples are kept in the database with the reason; nothing is deleted.

| Output | Notes |
| --- | --- |
| Distance, elapsed, moving and stopped time, average, moving-average and max speed | `elapsedSec = movingSec + stoppedSec`; paused time is excluded. Max speed is the highest sustained speed after spike rejection. |
| Elevation gain / loss | Only from device altitude that passes the reliability check. Otherwise `hasElevation: false` and both values are 0 (the database stores null). |
| Cadence, power, heart-rate averages | Present only when real sensor samples were sent. |
| Route | Stored as a PostGIS line, an owner polyline, and a privacy-trimmed public polyline. |
| Replay track | Up to about 600 points with parallel time, speed, distance and elevation arrays. |
| Stops | Detected halts become `suggested` stops. Stops the user confirmed, ignored, edited, merged or added are never replaced. |
| Segments | Legs between start, each non-ignored stop, and finish. |
| Splits | Per kilometre, for cycling, running, walking and hiking. |
| Personal records | Section 8. |
| Events | `activity.completed` once, on finish: `{ activityId, userId, type, distanceM, movingSec, elevationGainM, startedAt, endedAt, groupId }`. Later rebuilds emit `activity.updated` with the same payload. |
| Notification | `ACTIVITY_COMPLETE` to the owner, on finish. |

### Google Maps enrichment (optional)

Runs as a background job on queue `activity-processing` only when `GOOGLE_MAPS_SERVER_KEY` is set. Without a key nothing is queued or called and the activity is complete without it.

| Step | When | Effect |
| --- | --- | --- |
| Reverse geocoding | Always | `startName`, `endName` and names of unnamed stops (at most 12). Without a key these stay empty strings; the app should show its own fallback. |
| Terrain elevation | Only when the device gave no reliable altitude | Fills the elevation array and gain / loss from the Elevation API. This is terrain data, not a device measurement. |
| Road snapping | `car` and `motorcycle` only | Tidies the drawn line (`roadSnapped: true`). Distance, times and the replay track stay as measured. |

A few requests per activity, never per sample. Names appear shortly after finish, so the finish response usually has empty names: refetch the activity.

### Engine thresholds

Per activity type (`engine/profiles.ts`):

| | Motorcycle | Car | Cycling | Running | Walking | Hiking |
| --- | --- | --- | --- | --- | --- | --- |
| Worst accepted accuracy (m) | 50 | 50 | 40 | 30 | 30 | 35 |
| Highest plausible speed (m/s) | 70 | 70 | 28 | 12 | 6 | 6 |
| Starts moving above (m/s) | 2.0 | 2.0 | 1.5 | 0.9 | 0.5 | 0.4 |
| Stops moving below (m/s) | 1.0 | 1.0 | 0.7 | 0.4 | 0.25 | 0.2 |
| Smallest move that adds distance (m) | 8 | 8 | 5 | 3 | 3 | 3 |
| Shortest halt that is a stop (s) | 180 | 180 | 120 | 90 | 120 | 180 |
| Stop radius (m) | 60 | 60 | 40 | 25 | 25 | 30 |
| Per-km splits | no | no | yes | yes | yes | yes |

Shared:

| Rule | Value |
| --- | --- |
| Rejected samples | Invalid coordinates (including 0,0), invalid timestamp, repeated `seq`, repeated or backwards timestamp, negative accuracy, accuracy worse than the limit, implied speed above the limit |
| Spike re-anchor | After 3 consecutive rejected "spikes" that agree with each other, the filter accepts the new position |
| Stationary jitter floor | 2.5 × mean accuracy, at least the type's minimum move, at most 40 m (6 m accuracy assumed when none is sent) |
| Device speed | Used when present, unless the gap to the previous fix is over 30 s |
| Derived speed window | 20 s |
| Max speed | Highest 5-sample rolling median |
| Altitude is reliable when | At least 10 usable samples covering at least 60 % of the track, with `altAcc` ≤ 30 m when sent |
| Elevation noise threshold | 3 m |
| Stops never created | Halts shorter than the minimum, idling before setting off or after arriving, anything spanning a pause |
| Personal records | Activity of at least 500 m; `fastest_avg_speed` needs 1 km |
| Late upload window | 7 days after the later of `endedAt` and creation |

## 4. Reading

| Call | Returns |
| --- | --- |
| `GET /activities/:id` | Full `Activity`. |
| `GET /activities/:id/replay` | `{ id, type, title, user, startedAt, endedAt, durationSec, route, timeOffsetsSec, speedsKmh, elevationsM, distancesM, bounds, stops, media, simulated, roadSnapped }`. |
| `GET /activities/active` | `{ activity: Activity \| null }`: the caller's activity in `recording` / `paused`. |
| `GET /activities/feed?limit&cursor&type&scope` | Page of completed activities the caller may see, newest first. `scope=following` limits it to people the caller follows and the caller. |
| `GET /users/:id/activities?limit&cursor&type&status` | `:id` is a user id or `me`. Others get completed, visible activities. The owner may pass `status` (`draft`, `ready`, `recording`, `paused`, `completed`, `discarded`; default `completed`). |

Lists return `{ items, nextCursor }` with `limit` 1 to 50 (default 20). List items are `Activity` objects with `detailed: false`: a preview route of at most about 60 points and empty `elevation`, `speed`, `timeOffsetsSec`, `distancesM`, `stops`, `segments`, `splits`, `media`.

### Who sees what

| Viewer | Sees |
| --- | --- |
| Owner | Everything, any status, the full route. |
| Follower (accepted) | Completed `public` and `followers` activities, privacy-trimmed. |
| Anyone else | Completed `public` activities of public accounts, privacy-trimmed. |
| Blocked either way, or owner not active | Nothing (`404`). |

Privacy trimming for everyone except the owner:

- The first and last `hideRouteEndsM` metres of the route (user setting, default 500) and every point inside one of the owner's privacy zones are removed from the route and from all parallel arrays. A route shorter than both hidden ends is empty.
- Stops and geotagged media in a hidden stretch are left out. Ignored stops and stop notes are owner-only.
- `pointCount`, `lastClientSeq`, `clientId` and `destination` are owner-only.
- Stats are the real totals for the whole activity.
- Where a privacy zone cuts the middle of a route, the trimmed line joins the last point before the zone to the first point after it.
- The detail and replay apply the owner's current settings on every read. Stored preview polylines are rebuilt when the `privacy.changed` event (`{ userId }`) is emitted.

## 5. The `Activity` object

```json
{
  "id": "uuid", "clientId": "…", "user": { "id": "…", "username": "…", "name": "…", "avatarSeed": 1, "isVerified": false },
  "type": "motorcycle", "status": "completed", "title": "…", "description": "…",
  "startedAt": "2026-12-09T03:00:00.000Z", "endedAt": "2026-12-09T04:05:00.000Z",
  "startName": "", "endName": "", "visibility": "followers",
  "destination": { "name": "…", "latitude": 0, "longitude": 0 },
  "route": [{ "latitude": 12.9, "longitude": 80.1 }],
  "elevation": [14.2], "speed": [30.4], "timeOffsetsSec": [0], "distancesM": [0],
  "stats": {
    "distanceKm": 45.01, "elapsedSec": 3300, "movingSec": 3000, "stoppedSec": 300,
    "avgSpeedKmh": 49.1, "movingAvgSpeedKmh": 54.0, "maxSpeedKmh": 54.0,
    "elevationGainM": 180, "elevationLossM": 90, "hasElevation": true, "stopCount": 1,
    "avgCadenceRpm": 82, "avgPowerW": 190, "avgHeartRateBpm": 141
  },
  "stops": [{
    "id": "uuid", "name": "", "category": "other", "coord": { "latitude": 0, "longitude": 0 },
    "arrivedAt": "…", "departedAt": "…", "durationSec": 300, "distanceFromStartKm": 18,
    "routeIndex": 120, "source": "auto", "status": "suggested", "note": "owner only"
  }],
  "segments": [{
    "id": "uuid", "index": 0, "fromName": "Start", "toName": "Stop 1", "distanceKm": 18,
    "durationSec": 1200, "movingSec": 1200, "avgSpeedKmh": 54, "startAt": "…", "endAt": "…",
    "startRouteIndex": 0, "endRouteIndex": 120
  }],
  "splits": [{ "index": 0, "distanceKm": 1, "durationSec": 333, "movingSec": 333, "paceSecPerKm": 333, "elevationGainM": 4 }],
  "media": [], "groupId": "uuid",
  "likeCount": 0, "commentCount": 0, "liked": false,
  "simulated": false, "roadSnapped": false, "isOwner": true,
  "pointCount": 3300, "lastClientSeq": 3299, "detailed": true
}
```

Differences from the prototype's `Activity` model that the app must handle:

| Field | Note |
| --- | --- |
| `status` | New. |
| `startedAt`, `endedAt` | Null until the activity has started / finished. |
| `stats.hasElevation` | When `false`, show "—" for elevation, not "0 m". `elevation` is then empty. |
| `stats.avgCadenceRpm`, `avgPowerW`, `avgHeartRateBpm` | Absent without sensor data. |
| `startName`, `endName`, `stops[].name` | May be empty strings (no Google key, or not resolved yet). Segments use "Start", "Stop N", "Finish" in that case. |
| `stops[].status` | `suggested`, `confirmed`, `ignored`. Ask the owner to confirm or ignore suggestions. Hide ignored ones by default. |
| `timeOffsetsSec`, `distancesM`, `splits`, `segments[].movingSec` | New parallel data for charts and replay. |
| `liked`, `isOwner`, `roadSnapped`, `detailed`, `pointCount`, `lastClientSeq`, `clientId` | New. |
| `simulated` | `true` only for activities created with `source: "simulated"`. |

## 6. Stops

Owner only. Allowed while the activity is recording, paused or completed. Every call returns the updated `Activity` (segments and `stopCount` recomputed), except delete.

| Call | Body | Effect |
| --- | --- | --- |
| `POST /activities/:id/stops` → `201` | `{ latitude, longitude, arrivedAt, departedAt?, name?, category?, note? }` | Adds a manual, confirmed stop. Must lie within the activity's time span. At most 100 stops. |
| `PATCH /activities/:id/stops/:stopId` | Any of `name`, `category`, `note` (null clears), `arrivedAt`, `departedAt` | Edits a stop. Editing a suggestion confirms it. |
| `POST /activities/:id/stops/:stopId/confirm` | | `confirmed` |
| `POST /activities/:id/stops/:stopId/ignore` | | `ignored`: not counted, not in segments, hidden from others. Confirm restores it. |
| `DELETE /activities/:id/stops/:stopId` → `204` | | Manual stops are deleted. Detected stops become `ignored`, so they are not suggested again. |
| `POST /activities/:id/stops/merge` | `{ stopIds: [2 to 10 ids] }` | Keeps the earliest stop, spanning earliest arrival to latest departure, at the place of the longest stay, with the first name and category given and all notes. The others are removed. |

Categories: `food`, `fuel`, `rest`, `photo`, `mechanical`, `traffic`, `other`.

## 7. Likes and media

| Call | Returns |
| --- | --- |
| `POST /activities/:id/like` | `{ liked: true, likeCount }`. Idempotent. Notifies the owner. |
| `DELETE /activities/:id/like` | `{ liked: false, likeCount }`. Idempotent. |
| `POST /activities/:id/media` | Body `{ mediaId, latitude?, longitude? }`. The media must belong to the caller and not be failed or deleted (`404` otherwise). Returns the `Activity`. At most 30 items. |
| `DELETE /activities/:id/media/:mediaId` → `204` | Detaches; the media itself is kept. |

## 8. Analytics and records

### `GET /analytics/summary?period=&type=&tzOffsetMin=`

The caller's own completed, non-simulated activities.

| Parameter | Values | Default |
| --- | --- | --- |
| `period` | `day` (last 7 days), `week` (last 8 weeks), `month` (last 6 months), `year` (last 12 months) | `week` |
| `type` | An activity type, or `all` | `all` |
| `tzOffsetMin` | Minutes to add to UTC for the user's local time (India: `330`). Buckets follow local days. Send `-new Date().getTimezoneOffset()`. | `0` |

```json
{
  "period": "day", "rangeLabel": "Last 7 days",
  "buckets": [{ "label": "Mon", "from": "…", "to": "…", "distanceKm": 3, "movingSec": 1000, "stoppedSec": 0, "elevationGainM": 0, "activityCount": 1, "avgSpeedKmh": 10.8 }],
  "totals": { "distanceKm": 10, "movingSec": 3000, "stoppedSec": 0, "elevationGainM": 0, "activityCount": 2, "avgSpeedKmh": 12, "activeDays": 2 },
  "distanceDelta": -0.074,
  "byType": [{ "type": "running", "distanceKm": 10, "count": 2 }]
}
```

Same shape as the prototype's `AnalyticsSummary`, plus `from` / `to` on each bucket. An activity belongs to the bucket of its `startedAt`. `distanceDelta` compares with the span of the same length just before (0 when that span is empty).

### `GET /users/:id/records`

`:id` is a user id or `me`. Returns `{ items: PersonalRecord[] }`:

```json
{ "id": "uuid", "type": "running", "key": "fastest_5k", "label": "Fastest 5 km", "value": "24:10", "unit": "", "activityId": "uuid", "achievedAt": "…" }
```

| Key | Types | Unit |
| --- | --- | --- |
| `longest_distance` | all | km |
| `longest_duration` (moving time) | all | formatted time, unit `""` |
| `max_elevation_gain` | all, only with reliable altitude | m |
| `fastest_avg_speed` (moving average) | all | km/h |
| `fastest_1k`, `fastest_5k` | running, walking, hiking | formatted time |
| `fastest_10k` | running, cycling | formatted time |
| `fastest_40k` | cycling | formatted time |

Records are kept per activity type and updated when an activity is finished, reprocessed, retyped or deleted. Other people see only records set in activities they are allowed to see.
