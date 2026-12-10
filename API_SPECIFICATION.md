# Waylo — API Specification

This is the index of every route the Waylo API serves, checked against the controllers in `apps/api/src/modules/**`. Request and response details for each area live in the per-area documents:

| Area | Detailed document |
|---|---|
| Users, follows, blocks, posts, comments, feeds, stories, search, hashtags, communities | [docs/api/social.md](docs/api/social.md) |
| Activities, GPS sample upload, stops, analytics, records | [docs/api/activities.md](docs/api/activities.md) |
| Group rides, live map (Socket.IO), emergencies, messages, notifications, devices | [docs/api/groups-realtime.md](docs/api/groups-realtime.md) |
| Media upload, ads, sponsored events, reports, admin | [docs/api/media-ads-admin.md](docs/api/media-ads-admin.md) |
| Creator subscriptions, exclusive posts, protected media | [docs/api/subscriptions.md](docs/api/subscriptions.md) |
| Live sessions (REST and socket events) | [docs/api/live.md](docs/api/live.md) |
| Creator hub, wallet, KYC, payouts, monetisation admin | [docs/api/wallet.md](docs/api/wallet.md) |
| How money flows, commission, settings, provider checklists | [docs/MONETISATION.md](docs/MONETISATION.md) |

Sections 15–20 (added 2026-12-09) cover creator monetisation. They are summaries; the per-area documents list every route.

An interactive OpenAPI page (Swagger) is served at `/docs` whenever `NODE_ENV` is not `production`.

---

## 1. Conventions

- **Base path:** `/api/v1`. Exceptions served at the root: `/health`, `/ready`, `/verify-email`, `/reset-password`, `/docs`.
- **Authentication:** `Authorization: Bearer <accessToken>`. Every route needs it unless marked **Public** or **Optional** below. Access tokens are short-lived JWTs (`JWT_ACCESS_TTL`, default 15 minutes); refresh tokens rotate on every use.
- **Bodies:** JSON, at most 2 MB. Ids are UUIDs. Dates are ISO-8601 strings.
- **Enums:** camelCase in the API (`groupUpdate`, `homeFeed`), whatever their database spelling.
- **Pagination:** lists accept `?limit=` (1–50, default 20) and `?cursor=`, and return `{ "items": [...], "nextCursor": "..." | null }`. Pass `nextCursor` back unchanged.
- **Errors:** `{ "statusCode", "message", "error", "code"? }`. `code` is a stable machine-readable string where a per-area document lists one. `400` validation, `401` not signed in, `403` not allowed, `404` not found or not visible to you, `409` conflict, `429` rate limited.
- **Rate limits:** `THROTTLE_LIMIT` requests per `THROTTLE_TTL_MS` (default 300 per minute), per account when signed in, otherwise per IP address. Sign-in routes use `AUTH_THROTTLE_LIMIT` (default 10 per minute). Routes with their own limit are marked.
- **Privacy:** blocked users, inactive accounts, private accounts you do not follow and restricted content are left out of lists and answer `404` directly. Other people only ever receive the privacy-trimmed route of an activity, never raw GPS points.
- **Roles:** admin routes need the `admin` or `moderator` role (marked **A** = admin only, **M** = admin or moderator).

---

## 2. Health (root, Public)

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Liveness: `{ status: "ok", uptimeSec }` |
| GET | `/ready` | Readiness: `{ status: "ready", checks: { database, redis } }` |

## 3. Authentication — `/api/v1/auth`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/register` | Public | Create an account. Returns `Session` (201) |
| POST | `/auth/login` | Public | Sign in. Returns `Session` |
| POST | `/auth/refresh` | Public | Exchange a refresh token for a new pair. Returns `Tokens` |
| POST | `/auth/logout` | Public | End the session of the given refresh token (204) |
| POST | `/auth/logout-all` | Bearer | End every session of the account (204) |
| GET | `/auth/me` | Bearer | Own profile with email, role and settings (`Me`) |
| GET | `/auth/username-available?username=` | Public | Whether a username is free |
| POST | `/auth/verify-email` | Public | Confirm an email address with the emailed token |
| POST | `/auth/resend-verification` | Bearer | Send the verification email again (202; 3 per minute) |
| POST | `/auth/forgot-password` | Public | Email a reset link (202 whether or not the address exists; 5 per minute) |
| POST | `/auth/reset-password` | Public | Set a new password with the emailed token |
| POST | `/auth/change-password` | Bearer | Change password; ends other sessions and returns new `Tokens` |
| POST | `/auth/deactivate` | Bearer | Deactivate the account (password required, 204) |
| DELETE | `/auth/account` | Bearer | Request deletion (password required). Returns `{ purgeAfter }`; data is erased after 30 days |

Two HTML pages at the root handle emailed links: `GET /verify-email?token=` and `GET /reset-password?token=` (Public).

**Request bodies**

```ts
register        { name (1–60), username (3–30, a-z 0-9 . _), email, password (≥ 8, a letter and a number) }
login           { email, password }
refresh, logout { refreshToken }
verify-email    { token }
forgot-password { email }
reset-password  { token, password }
change-password { currentPassword, newPassword }
deactivate, DELETE account { password }
```

**Responses**

```ts
Tokens  { accessToken, refreshToken, expiresIn /* seconds */ }
Session { user: Me, tokens: Tokens }
Me      extends User { email, emailVerified, phone?, role,
          settings: { defaultActivityVisibility, hideRouteEndsM, showActivityTotals,
                      allowMessagesFrom, notificationPrefs, pushPaused } }
```

When `REQUIRE_VERIFIED_EMAIL=true`, sign-in is refused until the address is verified.

## 4. Users, follows and blocks — `/api/v1/users`

Detail: [docs/api/social.md](docs/api/social.md).

| Method | Path | Purpose |
|---|---|---|
| GET | `/users/suggested` | People you do not follow yet |
| GET | `/users/search?q=` | Search by username or name |
| GET | `/users/by-username/:username` | Profile by username |
| GET | `/users/:id` | Profile by id |
| PATCH | `/users/me` | Edit own profile |
| PATCH | `/users/me/settings` | Edit privacy, messaging and notification settings |
| GET | `/users/me/privacy-zones` | List own privacy zones |
| POST | `/users/me/privacy-zones` | Add a privacy zone |
| PATCH | `/users/me/privacy-zones/:zoneId` | Edit a privacy zone |
| DELETE | `/users/me/privacy-zones/:zoneId` | Delete a privacy zone (204) |
| GET | `/users/me/follow-requests` | People waiting for approval |
| POST | `/users/me/follow-requests/:userId/accept` | Accept a follow request (204) |
| POST | `/users/me/follow-requests/:userId/decline` | Decline a follow request (204) |
| DELETE | `/users/me/followers/:userId` | Remove a follower (204) |
| GET | `/users/me/blocks` | People you have blocked |
| GET | `/users/:id/followers` | Followers |
| GET | `/users/:id/following` | Following |
| POST | `/users/:id/follow` | Follow, or request to follow a private account |
| DELETE | `/users/:id/follow` | Unfollow or cancel a request |
| POST | `/users/:id/block` | Block |
| DELETE | `/users/:id/block` | Unblock |
| GET | `/users/:id/posts` | A user's posts |
| GET | `/users/:id/stories` | A user's active stories |
| GET | `/users/:id/activities` | A user's activities |
| GET | `/users/:id/records` | A user's personal records |

Changing `hideRouteEndsM` or any privacy zone rebuilds the public routes of the owner's activities before the request returns.

## 5. Feed, posts, comments, stories, search

Detail: [docs/api/social.md](docs/api/social.md).

| Method | Path | Purpose |
|---|---|---|
| GET | `/feed/home` | Followed accounts plus recommended posts |
| GET | `/feed/following` | Followed accounts only |
| GET | `/feed/explore?category=` | Public posts |
| GET | `/feed/reels` | Reels only |
| POST | `/posts` | Create a post (201) |
| GET | `/posts/saved` | Saved posts |
| GET | `/posts/search?q=` | Search posts (`#tag` searches by hashtag) |
| GET | `/posts/:id` | One post |
| PATCH | `/posts/:id` | Edit own post |
| DELETE | `/posts/:id` | Delete own post (204) |
| POST / DELETE | `/posts/:id/like` | Like / unlike |
| POST / DELETE | `/posts/:id/save` | Save / unsave |
| POST | `/posts/:id/share` | Count a share |
| POST | `/posts/:id/view` | Count a view |
| GET | `/posts/:id/comments` | Comments |
| POST | `/posts/:id/comments` | Add a comment or reply (201) |
| GET | `/comments/:id/replies` | Replies to a comment |
| DELETE | `/comments/:id` | Delete a comment (204) |
| POST / DELETE | `/comments/:id/like` | Like / unlike a comment |
| GET | `/stories` | Story tray |
| POST | `/stories` | Add a story (201) |
| POST | `/stories/:id/view` | Mark a story seen |
| GET | `/stories/:id/viewers` | Who saw your story |
| DELETE | `/stories/:id` | Delete own story (204) |
| GET | `/search?q=` | Users, posts and hashtags in one response |
| GET | `/hashtags?q=` | Hashtag prefix search |
| GET | `/hashtags/trending` | Most used hashtags |
| GET | `/hashtags/:tag` | One hashtag |
| GET | `/hashtags/:tag/posts` | Posts with a hashtag |

## 6. Communities — `/api/v1/communities`

Detail: [docs/api/social.md](docs/api/social.md). `:ref` is an id or a slug.

| Method | Path | Purpose |
|---|---|---|
| POST | `/communities` | Create (201) |
| GET | `/communities` | Browse |
| GET | `/communities/mine` | Communities you belong to |
| GET | `/communities/:ref` | One community |
| PATCH | `/communities/:ref` | Edit (owner, moderators) |
| DELETE | `/communities/:ref` | Delete (owner, 204) |
| POST / DELETE | `/communities/:ref/join` | Join or ask to join / leave or withdraw |
| GET | `/communities/:ref/members` | Members |
| GET | `/communities/:ref/requests` | Pending join requests |
| POST | `/communities/:ref/members/:userId/approve` | Approve a request (204) |
| PATCH | `/communities/:ref/members/:userId` | Change a member's role (owner) |
| DELETE | `/communities/:ref/members/:userId` | Remove a member or decline a request (204) |
| GET | `/communities/:ref/posts` | Community feed |

## 7. Activities and GPS — `/api/v1/activities`

Detail, including the sample upload and retry protocol: [docs/api/activities.md](docs/api/activities.md).

| Method | Path | Purpose |
|---|---|---|
| POST | `/activities` | Create an activity (201) |
| GET | `/activities/feed` | Activities from people you follow |
| GET | `/activities/active` | Your activity in progress, if any |
| GET | `/activities/:id` | One activity (owner: full route; others: privacy-trimmed) |
| GET | `/activities/:id/replay` | Route replay data |
| PATCH | `/activities/:id` | Edit title, visibility and so on |
| DELETE | `/activities/:id` | Delete (204) |
| POST | `/activities/:id/ready` | Mark ready to start |
| POST | `/activities/:id/start` | Start recording |
| POST | `/activities/:id/pause` | Pause |
| POST | `/activities/:id/resume` | Resume |
| POST | `/activities/:id/finish` | Finish and compute statistics |
| POST | `/activities/:id/discard` | Discard |
| POST | `/activities/:id/reprocess` | Recompute statistics (10 per minute) |
| POST | `/activities/:id/points` | Upload a batch of up to 1000 GPS samples (600 per minute) |
| POST | `/activities/:id/stops` | Add a stop (201) |
| POST | `/activities/:id/stops/merge` | Merge stops |
| PATCH | `/activities/:id/stops/:stopId` | Edit a stop |
| POST | `/activities/:id/stops/:stopId/confirm` | Confirm a suggested stop |
| POST | `/activities/:id/stops/:stopId/ignore` | Ignore a suggested stop |
| DELETE | `/activities/:id/stops/:stopId` | Delete a stop (204) |
| POST / DELETE | `/activities/:id/like` | Like / unlike |
| POST | `/activities/:id/media` | Attach uploaded media |
| DELETE | `/activities/:id/media/:mediaId` | Detach media (204) |
| GET | `/analytics/summary?period=&type=&tzOffsetMin=` | Own totals and trends |

**Sample upload** (`POST /activities/:id/points`): body `{ samples: [{ seq, t, lat, lng, alt?, speed?, heading?, acc?, altAcc?, cadence?, power?, hr?, paused? }] }`; response `{ received, inserted, duplicates, lastSeq, status, reprocessed }`. Batches are idempotent by `seq`, so a retry never duplicates points. Late uploads are accepted for 7 days after finishing. Readings the device did not send stay empty; nothing is estimated.

## 8. Group rides, live location and emergencies — `/api/v1/groups`

Detail: [docs/api/groups-realtime.md](docs/api/groups-realtime.md).

| Method | Path | Purpose |
|---|---|---|
| GET | `/groups?scope=mine\|invites\|discover` | List rides |
| POST | `/groups` | Create a ride (201) |
| GET | `/groups/by-code/:code` | Preview a ride by invite code |
| POST | `/groups/join` | Join with an invite code |
| GET | `/groups/:id` | Ride detail |
| PATCH | `/groups/:id` | Edit (organiser) |
| DELETE | `/groups/:id` | Delete a ride that is not live (organiser, 204) |
| POST | `/groups/:id/start` | Start the ride |
| POST | `/groups/:id/finish` | Finish; ends all location sharing |
| POST | `/groups/:id/cancel` | Cancel; ends all location sharing |
| POST | `/groups/:id/invites` | Invite people |
| POST | `/groups/:id/invite/accept` | Accept an invitation |
| POST | `/groups/:id/invite/decline` | Decline an invitation (204) |
| POST | `/groups/:id/requests` | Ask to join |
| DELETE | `/groups/:id/requests/mine` | Withdraw your request (204) |
| POST | `/groups/:id/requests/:requestId/approve` | Approve a request (organiser) |
| POST | `/groups/:id/requests/:requestId/decline` | Decline a request (organiser) |
| POST | `/groups/:id/leave` | Leave (204) |
| DELETE | `/groups/:id/members/:userId` | Remove a participant (organiser, 204) |
| PATCH | `/groups/:id/membership` | Set your own vehicle |
| GET | `/groups/:id/live` | Live map snapshot |
| POST | `/groups/:id/sharing/start` | Turn on location sharing for this ride |
| POST | `/groups/:id/sharing/stop` | Turn it off and erase your live position |
| POST | `/groups/:id/location` | Send a position (fallback when the socket is down) |
| GET | `/groups/:id/emergencies` | Active alerts |
| POST | `/groups/:id/emergencies` | Raise an alert (201) |
| PATCH | `/groups/:id/emergencies/:alertId` | Resolve or cancel an alert |

Location sharing is opt-in per ride and possible only while the ride is live. Emergency alerts reach ride members only: **Waylo does not contact emergency services**, and every response says so in `notice`.

## 9. Messages — `/api/v1/conversations`

Detail: [docs/api/groups-realtime.md](docs/api/groups-realtime.md).

| Method | Path | Purpose |
|---|---|---|
| GET | `/conversations?box=inbox\|requests` | Threads |
| GET | `/conversations/unread-count` | `{ count, requests }` |
| POST | `/conversations/direct` | Open or create the direct thread with a user |
| POST | `/conversations/group` | New group conversation (201) |
| GET | `/conversations/:id` | One thread |
| PATCH | `/conversations/:id` | Rename or mute |
| POST | `/conversations/:id/members` | Add members (creator) |
| DELETE | `/conversations/:id/members/:userId` | Remove a member (creator, 204) |
| POST | `/conversations/:id/leave` | Leave a group conversation (204) |
| POST | `/conversations/:id/accept` | Accept a message request |
| POST | `/conversations/:id/decline` | Decline a message request (204) |
| GET | `/conversations/:id/messages` | History, newest first |
| POST | `/conversations/:id/messages` | Send (201). Reuse `clientId` on retry: the message is stored once |
| DELETE | `/conversations/:id/messages/:messageId` | Delete your own message (204) |
| POST | `/conversations/:id/read` | Mark read (204) |
| POST | `/conversations/:id/delivered` | Mark delivered (204) |

## 10. Notifications and devices

Detail: [docs/api/groups-realtime.md](docs/api/groups-realtime.md).

| Method | Path | Purpose |
|---|---|---|
| GET | `/notifications?unread=` | Notifications, newest first |
| GET | `/notifications/unread-count` | `{ count }` |
| POST | `/notifications/read-all` | Mark all read |
| POST | `/notifications/:id/read` | Mark one read (204) |
| DELETE | `/notifications/:id` | Delete one (204) |
| POST | `/devices` | Register this device's push token |
| GET | `/devices` | Your devices (tokens are never returned) |
| DELETE | `/devices/:token` | Unregister on sign-out (204) |

## 11. Media — `/api/v1/media`

Detail: [docs/api/media-ads-admin.md](docs/api/media-ads-admin.md).

| Method | Path | Purpose |
|---|---|---|
| POST | `/media/uploads` | Reserve an upload and get a presigned address (60 per minute) |
| POST | `/media/:id/complete` | Tell the API the bytes are uploaded; starts processing |
| GET | `/media/:id` | Status: poll until `ready` or `failed` |
| DELETE | `/media/:id` | Delete (204) |

Upload steps: `POST /media/uploads` with `{ type, contentType, sizeBytes, purpose }` → `PUT` the bytes to `upload.url` with exactly `upload.headers` and no `Authorization` header (address valid 15 minutes) → `POST /media/:id/complete` → poll `GET /media/:id`.

## 12. Ads, sponsored events and reports

Detail: [docs/api/media-ads-admin.md](docs/api/media-ads-admin.md).

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/ads/next?placement=homeFeed\|story&count=` | Bearer | Ads to show. An empty list means show nothing |
| POST | `/ads/:id/impression` | Bearer | Record that an ad was seen |
| POST | `/ads/:id/click` | Bearer | Record a tap, before opening the link |
| GET | `/sponsored-events` | Optional | List sponsored events and challenges |
| GET | `/sponsored-events/:id` | Optional | One event |
| GET | `/sponsored-events/:id/leaderboard` | Optional | Leaderboard |
| POST | `/sponsored-events/:id/join` | Bearer | Join |
| DELETE | `/sponsored-events/:id/join` | Bearer | Leave (204) |
| POST | `/reports` | Bearer | Report a user or content (20 per minute) |
| GET | `/reports/mine` | Bearer | Your reports and their outcome |

Only two ad placements exist: `homeFeed` and `story`. The server has no placement for tracking, map, live-ride or emergency screens, so ads cannot be served there. Every ad carries a `label` ("Sponsored") that the app must show.

## 13. Admin — `/api/v1/admin`

Detail: [docs/api/media-ads-admin.md](docs/api/media-ads-admin.md). Every change writes an audit entry.

| Role | Method | Path | Purpose |
|---|---|---|---|
| M | GET | `/admin/me` | The signed-in staff member |
| M | GET | `/admin/users` | Search users |
| M | GET | `/admin/users/:id` | One user |
| M | POST | `/admin/users/:id/suspend` | Suspend |
| M | POST | `/admin/users/:id/unsuspend` | Lift a suspension |
| M | POST | `/admin/users/:id/sign-out` | End all of a user's sessions (204) |
| A | PATCH | `/admin/users/:id/role` | Change role |
| A | PATCH | `/admin/users/:id/verified` | Set the verified badge |
| A | DELETE | `/admin/users/:id?purge=` | Delete an account |
| M | GET | `/admin/content/:kind` | Browse posts, comments, stories, groups or communities |
| M | POST | `/admin/content/:kind/:id/remove` | Remove content (kept for appeals) |
| M | POST | `/admin/content/:kind/:id/restore` | Restore content |
| M | GET | `/admin/reports` | Reports queue |
| M | GET | `/admin/reports/:id` | One report |
| M | POST | `/admin/reports/:id/review` | Mark under review |
| M | POST | `/admin/reports/:id/action` | Act on a report |
| M | POST | `/admin/reports/:id/dismiss` | Dismiss a report |
| M | GET | `/admin/analytics/overview` | Usage overview |
| M | GET | `/admin/system/health` | Database, Redis, queues, integrations |
| A | GET | `/admin/audit-logs` | Audit log |
| A | GET / POST | `/admin/sponsors` | List / create sponsors |
| A | GET / PATCH / DELETE | `/admin/sponsors/:id` | Read / edit / delete a sponsor |
| A | GET / POST | `/admin/campaigns` | List / create campaigns |
| A | GET / PATCH / DELETE | `/admin/campaigns/:id` | Read / edit / delete a campaign |
| A | POST | `/admin/campaigns/:id/status` | Move a campaign between states |
| A | GET / POST | `/admin/ads` | List / create ads |
| A | GET / PATCH / DELETE | `/admin/ads/:id` | Read / edit / delete an ad |
| A | POST | `/admin/ads/:id/approve` · `/pause` · `/reject` | Review an ad |
| A | GET / POST | `/admin/sponsored-events` | List / create sponsored events |
| A | GET / PATCH / DELETE | `/admin/sponsored-events/:id` | Read / edit / delete a sponsored event |
| A | POST | `/admin/sponsored-events/:id/publish` · `/unpublish` | Publish or hide an event |
| A | GET | `/admin/reporting/campaigns/:id` | Campaign results |
| A | GET | `/admin/reporting/ads/:id` | Ad results |
| A | GET | `/admin/reporting/events/:id` | Event results |

---

## 14. Realtime — Socket.IO namespace `/rt`

Full protocol and payloads: [docs/api/groups-realtime.md](docs/api/groups-realtime.md).

```ts
const socket = io(`${API_ORIGIN}/rt`, { auth: { token: accessToken }, transports: ['websocket'] });
```

- A missing or invalid token gives `connect_error` with message `unauthorized`. After connecting the server emits `ready { userId, serverTime }`.
- Every client event is acknowledged with `{ ok: true, ... }` or `{ ok: false, error }`.
- Send `auth:refresh { token }` whenever the access token is renewed; an expired token gets `auth:expired` and the socket is closed shortly after.
- With more than one API instance behind a load balancer without sticky sessions, clients must use the `websocket` transport only.

| Direction | Events |
|---|---|
| Client → server | `auth:refresh`, `group:join`, `group:leave`, `sharing:start`, `sharing:stop`, `location:update`, `conversation:focus`, `conversation:blur`, `typing`, `message:delivered`, `message:read` |
| Server → client | `ready`, `auth:expired`, `group:state`, `participant:update`, `sharing:changed`, `sharing:ended`, `group:alert`, `group:updated`, `emergency:raised`, `emergency:updated`, `message:new`, `message:delivered`, `message:read`, `message:deleted`, `conversation:updated`, `conversation:removed`, `typing`, `notification:new` |

Positions are accepted only from a joined member who turned sharing on, only while the ride is live, at most one per second, and are sent only to joined members who opened the live view. A member's live position is erased when sharing ends for any reason.

---

## 15. Payments — `/api/v1/payments`

Shared by every paid feature. Orders are created by the feature routes (today only subscribe), each of which requires an `Idempotency-Key` header and returns `{ order | payment, checkout }`. In the table, **U** = any signed-in user.

| Auth | Method | Path | Purpose |
|---|---|---|---|
| U | GET | `/payments/config` | `{ provider, enabled, testMode }`. `testMode: true` means no money moves |
| Public | POST | `/payments/webhooks/:provider` | Gateway webhooks. The signature over the raw body is the credential: 401 if wrong, 404 if the provider is not the configured one. Returns `{ received, processed }` |
| U | GET | `/payments/mine?purpose=` | The caller's own completed payments |
| U | GET | `/payments/:id` | One of the caller's own payments (404 for anyone else's) |
| U | POST | `/payments/:id/mock-complete` | Development / tests only: stands in for the gateway checkout. 404 unless `PAYMENTS_PROVIDER=mock` |

An order becomes `paid` only from a verified webhook. With `PAYMENTS_PROVIDER=none`, routes that create orders answer 503.

## 16. Profile fields added to `GET /users/:id`, lists and `/auth/me`

| Field | Meaning |
|---|---|
| `liveSessionId` | Present while the user is broadcasting live |
| `subscription` | `{ priceMinor, currency }` when the creator offers subscriptions. The viewer's own status comes from `GET /users/:id/subscription-plan` |

Posts additionally carry `audience`, `locked` and, when locked, `lockedPreview` (see the subscriptions document).

## 17. Subscriptions and exclusive content

Detail: [docs/api/subscriptions.md](docs/api/subscriptions.md).

| Group | Routes |
|---|---|
| Creator | `GET|PUT /creator/subscription-plan`, `GET /creator/subscribers`, `GET /creator/subscribers/stats`, `POST /creator/subscribers/:subscriptionId/remove`, `GET /creator/subscription-earnings` |
| Subscriber | `GET /users/:id/subscription-plan`, `POST /users/:id/subscribe`, `DELETE /users/:id/subscription`, `POST /subscriptions/:id/cancel`, `GET /subscriptions/mine`, `GET /subscriptions/mine/payments` |
| Admin | `GET /admin/subscriptions/plans`, `GET /admin/subscriptions`, `GET /admin/subscriptions/transactions`, `POST /admin/subscriptions/:id/revoke` |
| Changed | `POST /posts`, `PATCH /posts/:id` accept `audience`; `POST /media/uploads` accepts `purpose: "exclusive"` |

## 18. Live sessions

Detail, including every socket event: [docs/api/live.md](docs/api/live.md).

| Group | Routes |
|---|---|
| Sessions | `GET /live/eligibility`, `POST /live/sessions`, `GET /live/sessions`, `GET /live/sessions/mine`, `GET /live/users/:userId/active`, `GET|PATCH /live/sessions/:id`, `POST /live/sessions/:id/start|heartbeat|end`, `GET /live/sessions/:id/access|comments|viewers` |
| Host moderation | `POST /live/sessions/:id/comments/:commentId/hide`, `POST /live/sessions/:id/viewers/:userId/mute|unmute|remove` |
| Admin | `GET /admin/live/sessions`, `GET /admin/live/sessions/:id`, `POST /admin/live/sessions/:id/terminate`, `POST /admin/live/sessions/:id/comments/:commentId/hide` |

Socket events on `/rt`: client → server `live:join`, `live:leave`, `live:heartbeat`, `live:comment`, `live:like`; server → client `live:viewers`, `live:comment`, `live:comment:hidden`, `live:like`, `live:settings`, `live:status`, `live:ended`, `live:muted`, `live:removed`.

With `STREAMING_PROVIDER=none` everything above works but no video is carried; responses say so.

## 19. Brand collaborations (removed)

Removed on 2026-12-09 at the owner's request, together with Super Chat and live gifts. The section number is kept so later references stay valid.

## 20. Creator hub, wallet, KYC, payouts and monetisation admin

Detail: [docs/api/wallet.md](docs/api/wallet.md).

| Group | Routes |
|---|---|
| Creator | `POST /creator/apply`, `GET /creator/me`, `GET /creator/wallet`, `GET /creator/wallet/ledger`, `GET|PUT /creator/kyc`, `GET|POST /creator/payouts`, `POST /creator/payouts/:id/cancel` |
| Admin, view (admin and moderator) | `GET /admin/monetisation/overview`, `/programmes`, `/settings`, `/creators`, `/creators/:userId`, `/creators/:userId/ledger`, `/payouts`, `/payouts/:id`, `/payments`, `/payments/:id`, `/webhook-events`, `/suspicious` |
| Admin, change (admin only, audited) | `POST /programmes`, `PATCH /programmes/:id`, `PUT /settings/:key`, `POST /creators/:userId/approve|suspend|programme|kyc/verify|kyc/reject|adjustments`, `POST /payouts/:id/approve|send|reject`, `POST /payments/:id/refund`, `GET /reports/payouts` (all under `/admin/monetisation`) |

There is no route that marks a payout paid by hand.
