# Live streaming

All routes are under `/api/v1` and need sign-in.

Live sessions carry no payments. Super Chat and virtual gifts were removed on 2026-12-09 at the owner's request.
Code: `apps/api/src/modules/live`. Tests: `apps/api/test/live.e2e-spec.ts`.

## What carries the video

The API never transports video. A **streaming provider** does, and the API hands each participant a short-lived credential for it.

| `STREAMING_PROVIDER` | Behaviour |
|---|---|
| `none` (default) | Sessions, viewers, comments and reactions all work. **No picture or sound.** Every session says `video.available: false`. |
| `livekit` | Needs `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`. Host and viewers connect to LiveKit over WebRTC with the token from `GET /live/sessions/:id/access`. **Not yet exercised against a real LiveKit server**; only the token format is unit-tested. |

Recording: the host's consent is stored (`recordingConsent`), but no provider records today, so `recording.active` is always `false` and nothing is recorded.

## Who can go live

Approved creators (`creator_profiles.eligibility = APPROVED`), while the admin setting `monetisation.liveEnabled` is on. One open session per host.

## Session lifecycle

`created` → `live` ⇄ `interrupted` → `ended` | `terminated`

- The host's app sends a heartbeat every ~10 s (`live:heartbeat` socket event or `POST …/heartbeat`).
- 30 s of silence → `interrupted` (viewers get `live:status`). A heartbeat brings it back to `live`.
- 3 min of silence → `ended`, `endReason: host_disconnected`.
- Created but never started for 1 h → `ended`, `never_started`.
- Host suspended / deactivated / deleted → `ended`, `host_unavailable`.
- Staff termination → `terminated`, `endReason` = the reason given.

## REST

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/live/eligibility` | any | `{ canGoLive, reason?, video: { available, provider } }` |
| POST | `/live/sessions` | approved creator | `{ title, description?, category?, subscribersOnly?, commentsEnabled?, recordingConsent? }` → session (`created`). 409 if one is already open |
| GET | `/live/sessions?category=&limit=&cursor=` | any | Sessions on air. Blocked / non-active hosts and sessions you were removed from are left out. Each item has `locked` (subscriber-only and you are not subscribed) |
| GET | `/live/sessions/mine` | any | Your own sessions, newest first |
| GET | `/live/users/:userId/active` | any | `{ session \| null }`: what that user is broadcasting now (for the profile LIVE indicator) |
| GET | `/live/sessions/:id` | may view | Session + `viewer: { isHost, muted }` |
| PATCH | `/live/sessions/:id` | host | `{ title?, description?, commentsEnabled? }` |
| POST | `/live/sessions/:id/start` | host | Go on air |
| POST | `/live/sessions/:id/heartbeat` | host | `{ status }` |
| POST | `/live/sessions/:id/end` | host | Idempotent |
| GET | `/live/sessions/:id/access` | may view | `{ available, provider, role, connection?: { url, token, expiresAt }, reason? }` |
| GET | `/live/sessions/:id/comments` | may view | Newest first, hidden ones left out |
| GET | `/live/sessions/:id/viewers` | host | People watching now |
| POST | `/live/sessions/:id/comments/:commentId/hide` | host | 204 |
| POST | `/live/sessions/:id/viewers/:userId/mute` \| `unmute` | host | 204 |
| POST | `/live/sessions/:id/viewers/:userId/remove` | host | 204. Cannot rejoin this session |

"May view" = signed in, not blocked either way, host active, not removed from the session, and a subscriber if the session is subscriber-only. Failing it gives 404 (blocked / not started), or 403 (removed, subscribers only).

## Realtime (Socket.IO namespace `/rt`)

Client → server (all acknowledged with `{ ok: true, … }` or `{ ok: false, error }`):

| Event | Payload | Ack | Errors |
|---|---|---|---|
| `live:join` | `{ sessionId }` | `{ session, role: 'host' \| 'viewer', muted }` | `not_found`, `removed`, `subscribers_only`, `not_live` |
| `live:leave` | `{ sessionId }` | `{}` | |
| `live:heartbeat` | `{ sessionId }` (host) | `{ status }` | `not_found` |
| `live:comment` | `{ sessionId, text (1–300), replyToId? }` | `{ comment }` | `not_joined`, `muted`, `removed`, `comments_disabled`, `rate_limited` (1 per second), `not_live`, `subscribers_only` |
| `live:like` | `{ sessionId, reaction?: heart \| fire \| clap \| wow \| laugh }` | `{ likeCount }` | `not_joined`, `rate_limited` (5 per second), `not_live` |

Server → client (to everyone joined to the session unless noted):

| Event | Payload |
|---|---|
| `live:viewers` | `{ sessionId, viewerCount }` |
| `live:comment` | Comment: `{ id, sessionId, kind: comment \| system, text, user, isHost, replyToId?, createdAt }` |
| `live:comment:hidden` | `{ sessionId, commentId }` |
| `live:like` | `{ sessionId, likeCount, reaction, userId }` |
| `live:settings` | `{ sessionId, title, description, commentsEnabled }` |
| `live:status` | `{ sessionId, status: live \| interrupted }` |
| `live:ended` | `{ sessionId, status: ended \| terminated, reason }` |
| `live:muted` | `{ sessionId, muted }` — to the muted user only |
| `live:removed` | `{ sessionId }` — to the removed user only |

The host is not counted as a viewer. One person on two devices counts once.

## Staff

| Method | Path | Role | Notes |
|---|---|---|---|
| GET | `/admin/live/sessions?status=&hostId=&reported=true` | ADMIN, MODERATOR | Each with `openReports` |
| GET | `/admin/live/sessions/:id` | ADMIN, MODERATOR | Plus comment count |
| POST | `/admin/live/sessions/:id/terminate` | ADMIN, MODERATOR | `{ reason }`. Audited `live.session.terminate` |
| POST | `/admin/live/sessions/:id/comments/:commentId/hide` | ADMIN, MODERATOR | Audited `live.comment.hide` |

Users report sessions and comments through `POST /reports` with `targetType: liveSession` or `liveComment`.

## Not built

- Followers are not notified when someone goes live.
- No recording.
