# Groups, live map, messages and notifications API

All REST routes are under `/api/v1` and need `Authorization: Bearer <access token>`.
Lists are cursor-paginated: `?limit=&cursor=` in, `{ items, nextCursor }` out.
Errors are `{ statusCode, message, code? }`; `code` is a stable machine-readable string where one is listed below.

Code: `apps/api/src/modules/{groups,realtime,messages,notifications}`. Tests: `apps/api/test/{groups,realtime,messages,notifications}.e2e-spec.ts`.

## 1. Group rides (REST)

`Group` mirrors the mobile `Group` model, with these additions: `participantCount`, `startedAt`, `endedAt`, `separationThresholdKm`, `invited` (organiser only), `participants[].sharingLocation`, and
`myMembership: { participantId, role, status: 'invited' | 'requested' | 'joined', sharingLocation } | null`.
Differences from the prototype model: `status` can also be `cancelled`; `cover` is `null` when no cover was chosen; `inviteCode` and `conversationId` are empty strings unless the viewer has joined; `joinRequests` is filled only for the organiser. List responses carry a simplified `route` (at most about 60 points) and `checkpoints[].routeIndex = 0`; the detail response carries the full route.

| Method and path | Who | What it does |
| --- | --- | --- |
| `GET /groups?scope=mine\|invites\|discover&status=` | anyone | `mine`: rides you joined or asked to join (newest first). `invites`: rides you are invited to. `discover`: public upcoming/live rides you are not in (soonest first). |
| `POST /groups` | anyone | Creates a ride. Body: `name, description?, activityType, visibility? ('private' default), startName, startCoord, destinationName, destinationCoord, scheduledAt, participantLimit? (2-100, default 20), checkpoints? [{ name, coord, plannedStopMin? }], coverMediaId?, separationThresholdM? (200-20000, default 1500), vehicle?, inviteUserIds?`. Creates the ride's own chat. |
| `GET /groups/:id` | members, invited, requesters; anyone for public rides | Full detail. `404` when not visible. Completed rides include `completion`. |
| `PATCH /groups/:id` | organiser | Any create field. Route fields only while `upcoming` (`409 group_live`). Nothing once over (`409 group_closed`). |
| `DELETE /groups/:id` | organiser | Deletes a ride that is not live (`409 group_live`). |
| `POST /groups/:id/start` | organiser | `upcoming` to `live` (`409 not_upcoming`). |
| `POST /groups/:id/finish` | organiser | `live` to `completed` (`409 not_live`). Ends all location sharing and resolves open emergency alerts. |
| `POST /groups/:id/cancel` | organiser | `upcoming`/`live` to `cancelled`. Ends all location sharing. |
| `GET /groups/by-code/:code` | anyone | Preview of a ride for someone holding its invite code. |
| `POST /groups/join` `{ code, vehicle? }` | anyone | Joins with the invite code (private rides included). `409 group_full`, `403 removed`. |
| `POST /groups/:id/invites` `{ userIds }` | organiser | Invites people (sends a notification). `400` if any of them is blocked or inactive. |
| `POST /groups/:id/invite/accept` `{ vehicle? }` | invitee | Joins. `409 not_invited`, `409 group_full`. |
| `POST /groups/:id/invite/decline` | invitee | `204`. |
| `POST /groups/:id/requests` `{ message?, vehicle? }` | anyone who can see the ride | Asks to join (notifies the organiser). |
| `DELETE /groups/:id/requests/mine` | requester | Withdraws the request. |
| `POST /groups/:id/requests/:requestId/approve` \| `/decline` | organiser | `requestId` is `joinRequests[].id`. |
| `POST /groups/:id/leave` | member | `204`. The organiser cannot leave (`409 organiser_cannot_leave`): cancel instead. |
| `DELETE /groups/:id/members/:userId` | organiser | Removes a participant, or withdraws an invitation / request. A removed person cannot rejoin with the code. |
| `PATCH /groups/:id/membership` `{ vehicle }` | member | Sets your own vehicle. |

Route planning: with `GOOGLE_MAPS_SERVER_KEY` set, the planned route comes from the Google Routes API (one request per create or route edit, cached). Without a key the route is straight lines through the checkpoints; nothing else changes.

Completion summary (`completion`): built when read from what participants actually recorded. `participantSummaries` come from each participant's completed activity for the ride (linked automatically when their activity finishes with this `groupId`). A participant who recorded nothing has no summary; a private activity appears only to its owner; `activityId` is empty when the viewer may not open it. `timeline` comes from ride events (start, alerts, finish). `photos` are from public posts tagged with the ride.

## 2. Realtime: Socket.IO namespace `/rt`

Connect with the access token:

```ts
const socket = io(`${API_ORIGIN}/rt`, { auth: { token: accessToken }, transports: ['websocket'] });
```

- No or invalid token, or an inactive account: `connect_error` with message `unauthorized`.
- After a successful connection the server emits `ready { userId, serverTime }`.
- Every client event takes an acknowledgement: `{ ok: true, ...result }` or `{ ok: false, error }`.
  Common errors: `invalid_payload`, `token_expired`, `unauthorized`, `internal_error`, `not_a_member`.
- The token is checked again on every message. When it expires (90 s grace) the server emits `auth:expired` and refuses messages with `token_expired`. Send `auth:refresh { token }` with each new access token to keep one socket open; sockets with an expired token are closed within about 30 s.
- A deactivated or deleted account is disconnected immediately.
- Multiple API instances share events through the Redis adapter (`REDIS_URL`).

### 2.1 Live group map

Rules the server enforces on every message:

1. Sharing is opt-in per ride and only possible while the ride is `live`.
2. A position is accepted only from a joined member who has sharing on, and is sent only to joined members who opened the live view with `group:join`.
3. Two members with a block between them never receive each other's position or emergency alerts.
4. Sharing ends, and the stored position is erased, when the member stops it, leaves or is removed, when the ride finishes or is cancelled, when the account is deactivated or deleted, and after 30 minutes without a position.
5. Positions are stored and relayed exactly as sent. A reading the device did not send (speed, heading, accuracy, battery) is `null`, never estimated.

Client to server:

| Event | Payload | Ack | Notes |
| --- | --- | --- | --- |
| `group:join` | `{ groupId }` | `{ state }` | Opens the live view on this socket; also emits `group:state`. Call again after every reconnect. |
| `group:leave` | `{ groupId }` | `{}` | Closes the live view on this socket. Does not stop sharing. |
| `sharing:start` | `{ groupId }` | `{ sharing: true }` | Errors: `group_not_live`. |
| `sharing:stop` | `{ groupId }` | `{ sharing: false }` | Erases your live position. |
| `location:update` | `{ groupId, latitude, longitude, speedMps?, headingDeg?, accuracyM?, batteryPct?, recordedAt? }` | `{ participant }` | Errors: `not_sharing`, `group_not_live`, `rate_limited` (more than one per second), `stale_location` (older than 2 minutes, or older than the last one). Send one every 3-5 s while moving. |

Server to client:

| Event | Payload | Sent to |
| --- | --- | --- |
| `group:state` | `GroupLiveState` | the socket that called `group:join` |
| `participant:update` | `{ groupId, participant: ParticipantLive }` | members in the live view |
| `sharing:changed` | `{ groupId, participantId, userId, sharing, reason? }` | members in the live view. When `sharing` is false, remove that marker. |
| `sharing:ended` | `{ groupId, reason }` | every device of the person whose sharing ended. `reason`: `stopped`, `left`, `removed`, `finished`, `cancelled`, `expired`, `account_inactive`. Stop sending positions and turn the sharing indicator off. |
| `group:alert` | `{ groupId, kind: 'separation', participantId, userId, gapKm }` | members in the live view |
| `emergency:raised` | `{ groupId, alert, notice }` | every device of every joined member |
| `emergency:updated` | `{ groupId, alert }` | every device of every joined member |
| `group:updated` | `{ groupId }` | joined members (any screen). Reload the ride with `GET /groups/:id`. |

```ts
interface GroupLiveState {
  groupId: string;
  status: 'upcoming' | 'live' | 'completed' | 'cancelled';
  participants: ParticipantLive[]; // only people sharing right now
  sharing: boolean;                // whether you are sharing
  emergencies: EmergencyAlert[];   // active alerts
  serverTime: string;
}
interface ParticipantLive {
  participantId: string; userId: string;
  coord: { latitude: number; longitude: number };
  progress: number;           // 0..1 along the planned route
  speedKmh: number | null;
  distanceKm: number;         // along the planned route
  status: 'riding' | 'stopped' | 'separated' | 'arrived' | 'offline' | 'emergency';
  lastUpdateSec: number; gapKm: number; updatedAt: string;
  headingDeg: number | null; accuracyM: number | null; batteryPct: number | null;
}
```

Status, in priority order: `emergency` (active alert), `offline` (no position for 45 s), `separated`, `arrived` (98 % of the route or within 150 m of the destination), `stopped` (reported speed under 0.5 m/s), `riding`.

Separation: `gapKm` is the distance along the route between a rider and the middle (median) of the riders currently online. A rider becomes `separated` above the ride's threshold (default 1.5 km) and returns to normal below 70 % of it. Each time a rider becomes separated, at most once per 5 minutes per rider, the members receive `group:alert` and a `separation` notification.

REST equivalents (same rules and results; use them when the socket is down):

| Method and path | Result |
| --- | --- |
| `GET /groups/:id/live` | `GroupLiveState` (also the reconnect snapshot) |
| `POST /groups/:id/sharing/start` \| `/stop` | `{ sharing }` |
| `POST /groups/:id/location` (body as `location:update` without `groupId`) | `{ participant }` |

HTTP statuses for the socket error codes: `not_a_member` 404, `group_not_live` 409, `not_sharing` 409, `stale_location` 400, `rate_limited` 429, `forbidden` 403.

Storage: the latest position per member is kept in Redis; a copy is written to `group_live_locations` at most every 10 s (and on status changes) so the map survives a Redis restart. Both are deleted when sharing ends. No position history is kept by this feature.

### 2.2 Emergency alerts

**An alert is shown only to the members of the ride, inside Waylo. Waylo does not contact emergency services or anyone outside the ride.** Every response and the `emergency:raised` event carry this as `notice`; the app must show it on the alert screen and offer the phone's own emergency dialler.

| Method and path | Who | Notes |
| --- | --- | --- |
| `POST /groups/:id/emergencies` `{ type, note?, coord? }` | joined member, ride `live` | `type`: `accident`, `medical`, `breakdown`, `puncture`, `mechanical`, `other`. Returns `{ alert, notice }`. One active alert per rider: a repeat returns the existing one. The location is `coord` if sent, otherwise the position the rider is already sharing; otherwise none. |
| `PATCH /groups/:id/emergencies/:alertId` `{ status: 'resolved' \| 'cancelled' }` | the rider (either), the organiser (`resolved` only) | |
| `GET /groups/:id/emergencies` | joined member | `{ items, notice }` |

Other members get `emergency:raised` on every device and an `emergency` notification and push that ignore their notification preferences and paused push.

### 2.3 Messaging events

| Direction | Event | Payload |
| --- | --- | --- |
| server | `message:new` | `{ conversationId, isRequest, message: Message }` (also echoed to the sender's other devices) |
| server | `message:delivered` | `{ conversationId, userId, deliveredAt }` |
| server | `message:read` | `{ conversationId, userId, readAt }` |
| server | `message:deleted` | `{ conversationId, messageId }` |
| server | `conversation:updated` | `{ conversationId }` (members or title changed, or you read it elsewhere) |
| server | `conversation:removed` | `{ conversationId }` (you were removed) |
| server | `typing` | `{ conversationId, userId, typing }` |
| client | `conversation:focus` / `conversation:blur` | `{ conversationId }`. While focused you get no notification or push for that thread. Focus lasts 5 minutes: send it again while the screen stays open. |
| client | `typing` | `{ conversationId, typing }` |
| client | `message:delivered` / `message:read` | `{ conversationId }` (same as the REST calls) |

### 2.4 Notification events

| Event | Payload |
| --- | --- |
| `notification:new` | `{ notification: AppNotification, unreadCount }` |

## 3. Messages (REST)

`Conversation` and `Message` mirror the mobile models. Additions: `Conversation.createdById`, `Conversation.lastMessage` may be `null`, `Message.clientId` (your own messages only), attachment kind `unavailable` when the shared item was deleted or is hidden from you.
Message `status`: for your own message `sent`, then `delivered`, then `read` (by any other member); for someone else's message, `read` once you have read past it.

| Method and path | What it does |
| --- | --- |
| `GET /conversations?box=inbox\|requests` | Your threads, most recent first. |
| `GET /conversations/unread-count` | `{ count, requests }`. Muted threads and requests are not counted in `count`. |
| `POST /conversations/direct` `{ userId }` | Returns the one direct thread with that person, creating it if needed. `404` if blocked or inactive, `403 messages_not_allowed`. |
| `POST /conversations/group` `{ title, memberIds }` | New group conversation (up to 50 people). |
| `GET /conversations/:id` | One thread. `404` for non-members. |
| `PATCH /conversations/:id` `{ title?, muted? }` | Rename (group conversations only) or mute for yourself. |
| `POST /conversations/:id/members` `{ memberIds }` / `DELETE /conversations/:id/members/:userId` | Creator only. |
| `POST /conversations/:id/leave` | Group conversations only. Leave a ride to leave its chat. |
| `POST /conversations/:id/accept` \| `/decline` | Answer a message request. |
| `GET /conversations/:id/messages` | History, newest first. |
| `POST /conversations/:id/messages` `{ clientId?, text?, attachment? }` | Sends. `attachment`: `{ kind: 'image', mediaId }`, `{ kind: 'post', postId }`, `{ kind: 'activity', activityId }` or `{ kind: 'group', groupId }`. `403 blocked`, `403 request_declined`, `403 not_shareable`. |
| `DELETE /conversations/:id/messages/:messageId` | Deletes your own message for everyone. |
| `POST /conversations/:id/read` \| `/delivered` | Marks the thread read / delivered up to now. |

Behaviour:

- **Idempotent send.** Generate `clientId` once per message on the device and reuse it on every retry: the server stores the message once and returns the same message.
- **Message requests.** The recipient's `allowMessagesFrom` setting decides: `everyone` goes to the inbox; `following` (the default) goes to the inbox if the recipient follows the sender, otherwise to requests; `none` refuses new threads. Accepting, replying or opening the thread yourself moves it to the inbox. After a decline the sender gets `403 request_declined`. A request raises one notification, not one per message.
- **Blocks.** Neither person can send in a direct thread once either has blocked the other, and the thread leaves both inboxes.
- **Attachments.** You can share your own posts and activities, public ones from public accounts, and rides that are public or that you joined. An activity attachment shows the owner the full route and everyone else only the privacy-trimmed public route.
- **Ride chats** (`kind: 'ride'`) are created with the ride; joining, leaving or being removed from the ride adds or removes you. System lines ("… joined the ride") have `system: true` and an empty `senderId`, and never count as unread.
- **Alerts.** Each message creates at most one unread `message` notification per thread and a push per message. Pushes never contain message text. Nothing is sent for muted threads or to someone who has the thread focused.

## 4. Notifications and devices (REST)

`AppNotification` mirrors the mobile model (`target` is `{ kind: 'post', postId }`, `{ kind: 'chat', conversationId }`, `{ kind: 'groupMap', groupId }` and so on), plus optional `data`.

| Method and path | What it does |
| --- | --- |
| `GET /notifications?unread=true` | Newest first. Notifications from people you have blocked are hidden. |
| `GET /notifications/unread-count` | `{ count }` |
| `POST /notifications/:id/read` | `204` |
| `POST /notifications/read-all` | `{ updated }` |
| `DELETE /notifications/:id` | `204` |
| `POST /devices` `{ platform: 'ios'\|'android'\|'web', provider: 'fcm'\|'apns'\|'expo', token, appVersion?, locale? }` | Registers this device's push token. Call after sign-in and whenever the token changes. A token belongs to one account at a time. |
| `GET /devices` | Your devices. Tokens are never returned. |
| `DELETE /devices/:token` | Call on sign-out. |

### Push delivery

One push is sent per new notification, to every registered device, through the provider the device registered with. Payload: `title`, `body`, `badge` (unread notifications) and `data: { notificationId, type, targetKind, targetId }` for deep-linking.

| Provider | Needs | Without it |
| --- | --- | --- |
| `fcm` (Android, and iOS through Firebase) | `FCM_SERVICE_ACCOUNT_BASE64` | devices registered with `fcm` are skipped |
| `apns` (iOS direct) | `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_KEY_BASE64`, `APNS_BUNDLE_ID` (`APNS_PRODUCTION=true` for App Store builds) | devices registered with `apns` are skipped |
| `expo` (Expo Go and Expo push tokens) | nothing (`EXPO_ACCESS_TOKEN` optional) | always available |

With no credentials the API starts and behaves normally; in-app notifications and socket events still work. Tokens a provider reports as dead are deleted. A user's paused push and per-type preferences are respected, except for `emergency` and `separation`, which are always delivered.

Status: the FCM and APNs adapters have not been run against the real services (no credentials exist yet). The Expo adapter's request and ticket handling is tested against a stand-in for Expo's endpoint, not the live service.
