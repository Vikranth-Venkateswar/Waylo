# Waylo API — Social

Users and profiles, follows and blocks, posts, comments, feeds, stories, search, hashtags and communities.

## Conventions

- Base path: `/api/v1`. Every endpoint here needs `Authorization: Bearer <accessToken>`; without it the answer is `401`.
- Bodies are JSON. Ids are UUIDs. Dates are ISO-8601 strings. Enum values are camelCase (`groupUpdate`, `motorcycle`).
- Lists accept `?limit=1..50` (default 20) and `?cursor=<opaque>` and return `{ "items": [...], "nextCursor": "..." | null }`. Pass `nextCursor` back unchanged; `null` means the last page.
- Errors: `{ "statusCode", "message", "error", "code"? }`. `400` validation or bad cursor, `401` not signed in, `403` not allowed, `404` not found **or not visible to you**, `409` conflict.
- Visibility is enforced everywhere: blocked users (either direction), suspended accounts, private accounts you do not follow, `followers` / `private` content and private communities you are not in are left out of lists and answer `404` when addressed directly.

## Shapes

```ts
UserSummary { id, name, username, avatarSeed: number, avatarUri?: string, isVerified?: boolean }

User extends UserSummary {
  bio, location, cover?: Media, isCreator, isPrivate,
  followers, following, postCount,
  interests: ActivityType[], activityTotals: ActivityTotal[],   // [] for a private account you do not follow
  joinedAt, website?, vehicle?,
  relationship: Relationship
}
Relationship { following: 'none' | 'pending' | 'accepted', followsYou: boolean, blocked: boolean }

Media { id, type: 'image' | 'video', uri, thumbnailUri?, durationSec?, aspect? /* width / height */, status }

Post {
  id, author: UserSummary,
  kind: 'photo' | 'carousel' | 'video' | 'reel' | 'activity' | 'groupUpdate',
  media: Media[], caption, hashtags: string[], location?, createdAt,
  likeCount, commentCount, shareCount, saveCount, viewCount,
  category: ActivityType | 'general', visibility: 'public' | 'followers' | 'private',
  communityId?, activity?: ActivityPreview, group?: GroupPreview,
  recommended?: true,                      // home feed only: "Suggested for you"
  viewer: { liked: boolean, saved: boolean }
}

Comment { id, postId, author: UserSummary, text, createdAt, likeCount, parentId?, replyCount, viewer: { liked } }

Story     { id /* the author's user id */, user: UserSummary, items: StoryItem[], seen: boolean }
StoryItem { id, media: Media, createdAt, expiresAt, caption?, activity?: ActivityPreview, seen: boolean, viewCount? /* own stories only */ }

Hashtag { tag, postCount, category }

PrivacyZone { id, label, latitude, longitude, radiusM, createdAt }

Community {
  id, slug, name, description, activityType?, isPrivate, cover?: Media,
  owner: UserSummary, memberCount, createdAt,
  viewer: { status: 'none' | 'pending' | 'member', role?: 'owner' | 'moderator' | 'member' }
}
CommunityMember { user: UserSummary, role: 'owner' | 'moderator' | 'member', joinedAt }
```

`ActivityPreview` and `GroupPreview` are documented with the activities and groups APIs. Other people only ever receive the privacy-trimmed route.

---

## Users and profiles

| Method | Path | Request | Response | Errors |
|---|---|---|---|---|
| GET | `/users/:id` | — | `User` | 404 unknown, inactive, or they blocked you |
| GET | `/users/by-username/:username` | — | `User` | 404 |
| PATCH | `/users/me` | any of `name`, `username`, `bio`, `location`, `website` (or null), `vehicle` (or null), `interests[]`, `isPrivate`, `avatarMediaId` (or null), `coverMediaId` (or null) | own profile (the `Me` shape from `GET /auth/me`) | 400 validation; 400 `invalid_media` (not your own ready image); 409 `username_taken` |
| PATCH | `/users/me/settings` | any of `defaultActivityVisibility`, `hideRouteEndsM` (0–5000), `showActivityTotals`, `allowMessagesFrom` (`everyone`/`following`/`none`), `notificationPrefs` (`{ "<type>": boolean }`, merged), `pushPaused` | own profile with `settings` | 400 |
| GET | `/users/suggested` | page | `Page<User>` — people you do not follow; shared interests first | — |
| GET | `/users/search?q=` | `q` 1–60 chars + page | `Page<User>` best match first | 400 missing `q` |

Switching `isPrivate` from true to false accepts every pending follow request.

### Privacy zones (areas hidden from shared routes)

| Method | Path | Request | Response | Errors |
|---|---|---|---|---|
| GET | `/users/me/privacy-zones` | — | `{ items: PrivacyZone[] }` | — |
| POST | `/users/me/privacy-zones` | `label` (1–40), `latitude`, `longitude`, `radiusM` (100–5000, default 500) | 201 `PrivacyZone` | 400; 409 `zone_limit` (max 10) |
| PATCH | `/users/me/privacy-zones/:zoneId` | any of the same fields | `PrivacyZone` | 400; 404 not yours |
| DELETE | `/users/me/privacy-zones/:zoneId` | — | 204 | 404 |

Zone coordinates are only ever returned to their owner.

### Follows

| Method | Path | Request | Response | Errors |
|---|---|---|---|---|
| POST | `/users/:id/follow` | — | 200 `Relationship` (`accepted`, or `pending` for a private account). Idempotent | 400 yourself; 403 `blocked` (you blocked them); 404 |
| DELETE | `/users/:id/follow` | — | 200 `Relationship`. Unfollows or cancels a request. Idempotent | 404 |
| GET | `/users/:id/followers` | page | `Page<User>` newest first | 403 `private_account`; 404 |
| GET | `/users/:id/following` | page | `Page<User>` | 403 `private_account`; 404 |
| GET | `/users/me/follow-requests` | page | `Page<User>` people waiting for your answer | — |
| POST | `/users/me/follow-requests/:userId/accept` | — | 204 | 404 no pending request |
| POST | `/users/me/follow-requests/:userId/decline` | — | 204 | 404 |
| DELETE | `/users/me/followers/:userId` | — | 204 removes a follower | 404 not a follower |

Notifications: `follow` to the followed user, `followRequest` to a private account; both are withdrawn on unfollow / cancel. `followers` / `following` counts only include accepted follows.

### Blocks

| Method | Path | Request | Response | Errors |
|---|---|---|---|---|
| POST | `/users/:id/block` | — | 200 `Relationship` (`blocked: true`). Removes follows and requests in both directions. Idempotent | 400 yourself; 404 |
| DELETE | `/users/:id/block` | — | 200 `Relationship` | 404 |
| GET | `/users/me/blocks` | page | `Page<User>` | — |

---

## Posts

| Method | Path | Request | Response | Errors |
|---|---|---|---|---|
| POST | `/posts` | see below | 201 `Post` | 400; 400 `invalid_media`, `activity_required`, `invalid_activity`, `group_required`; 403 `not_group_member`, `not_community_member` |
| GET | `/posts/:id` | — | `Post` | 404 |
| PATCH | `/posts/:id` | any of `caption`, `visibility`, `location` (or null), `category` | `Post` (hashtags follow the new caption) | 403 not the author; 404 |
| DELETE | `/posts/:id` | — | 204 | 403; 404 |
| POST / DELETE | `/posts/:id/like` | — | 200 `{ liked, likeCount }`. Idempotent | 404 |
| POST / DELETE | `/posts/:id/save` | — | 200 `{ saved, saveCount }`. Idempotent | 404 |
| POST | `/posts/:id/share` | `{ channel?: 'message' \| 'external' \| 'story' }` | 200 `{ shareCount }` | 400; 404 |
| POST | `/posts/:id/view` | — | 200 `{ viewCount }` | 404 |
| GET | `/posts/saved` | page | `Page<Post>` most recently saved first | — |
| GET | `/posts/search?q=` | `q` 1–80 + page; a leading `#` searches by hashtag | `Page<Post>` | 400 |
| GET | `/users/:id/posts?kind=` | page, optional `kind` | `Page<Post>` newest first | 403 `private_account`; 404 |

**Create body**

| Field | Rules |
|---|---|
| `kind` | required |
| `mediaIds` | your own ready uploads, max 10. `photo`: exactly 1 image; `carousel`: 2–10; `video` / `reel`: exactly 1 video; `activity` / `groupUpdate`: optional |
| `caption` | ≤ 2200 chars. `#tags` and `@mentions` inside are picked up |
| `hashtags` | extra tags, ≤ 30 |
| `location` | ≤ 120 chars |
| `category` | defaults to the shared activity's type, else `general` |
| `visibility` | `public` (default), `followers`, `private` |
| `activityId` | required for `kind: activity`; your own completed activity |
| `groupId` | required for `kind: groupUpdate`; you must be a member |
| `communityId` | posts into a community; you must be an approved member |

Notifications: `like` to the author (withdrawn on unlike), `mention` to each mentioned user. Nobody is notified about their own actions.

## Comments

| Method | Path | Request | Response | Errors |
|---|---|---|---|---|
| GET | `/posts/:id/comments?flat=` | page. Default: top-level comments, oldest first, each with `replyCount`. `flat=true`: comments and replies together in thread order | `Page<Comment>` | 404 |
| POST | `/posts/:id/comments` | `{ text (1–1000), parentId? }` | 201 `Comment`. Replies are one level deep: replying to a reply attaches to its top-level comment | 400; 400 `invalid_parent`; 404 |
| GET | `/comments/:id/replies` | page | `Page<Comment>` oldest first | 404 |
| DELETE | `/comments/:id` | — | 204. Allowed for the comment's author and the post's author; replies are removed with it | 403; 404 |
| POST / DELETE | `/comments/:id/like` | — | 200 `{ liked, likeCount }`. Idempotent | 404 |

Notifications: `comment` to the post author and, for a reply, to the parent comment's author; `mention` for `@username`.

## Feeds

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/feed/home` | page | `Page<Post>`: posts by you and people you follow, newest first, with one `recommended: true` post after every four. Recommended posts are popular recent public posts from accounts you do not follow; when the followed posts run out the feed continues with recommended ones |
| GET | `/feed/following` | page | `Page<Post>`: only you and people you follow |
| GET | `/feed/explore?category=` | page, `category` = an activity type, `general` or `all` (default) | `Page<Post>`: public posts from public accounts, newest first |
| GET | `/feed/reels` | page | `Page<Post>`: `kind: reel` only |

The home cursor is stable: posts published while someone scrolls never cause repeats. Errors: 400 for a bad `limit`, `cursor` or `category`.

## Stories

Stories live for 24 hours.

| Method | Path | Request | Response | Errors |
|---|---|---|---|---|
| POST | `/stories` | `{ mediaId, caption? (≤300), activityId? }` | 201 `StoryItem` | 400; 400 `invalid_media`, `invalid_activity` |
| GET | `/stories` | — | `{ items: Story[] }`: yours first, then people you follow with unseen stories, then fully seen ones | — |
| GET | `/users/:id/stories` | — | `Story` | 404 none active or not visible |
| POST | `/stories/:id/view` | — | 200 `{ seen: true }`. Idempotent | 404 expired or not visible |
| GET | `/stories/:id/viewers` | page | `Page<UserSummary & { viewedAt }>` | 403 not the author; 404 |
| DELETE | `/stories/:id` | — | 204 | 403; 404 |

## Search and hashtags

| Method | Path | Request | Response | Errors |
|---|---|---|---|---|
| GET | `/search?q=&limit=` | `q` 1–80, `limit` 1–30 (default 10) per section | `{ users: User[], posts: Post[], hashtags: Hashtag[] }` | 400 |
| GET | `/hashtags/trending?limit=` | `limit` 1–50 (default 30) | `{ items: Hashtag[] }` most used first | — |
| GET | `/hashtags?q=&limit=` | optional prefix `q` | `{ items: Hashtag[] }` | — |
| GET | `/hashtags/:tag` | — | `Hashtag` (`postCount: 0` for a tag nobody has used) | — |
| GET | `/hashtags/:tag/posts` | page | `Page<Post>` newest first | — |

For paged results of one kind use `/users/search` and `/posts/search`.

## Communities

`:ref` is the community's id or its slug.

| Method | Path | Request | Response | Errors |
|---|---|---|---|---|
| POST | `/communities` | `{ name (3–60), description? (≤1000), activityType?, isPrivate?, coverMediaId? }` | 201 `Community`; you become its owner | 400; 400 `invalid_media` |
| GET | `/communities?q=&activityType=` | page + optional filters | `Page<Community>` largest first. Private communities are listed (card only) | 400 |
| GET | `/communities/mine` | page | `Page<Community>` you belong to | — |
| GET | `/communities/:ref` | — | `Community` | 404 |
| PATCH | `/communities/:ref` | any of `name`, `description`, `activityType` (or null), `isPrivate`, `coverMediaId` (or null) | `Community`. Owner and moderators; only the owner may change `isPrivate`. Making it public admits everyone who was waiting | 400; 403; 404 |
| DELETE | `/communities/:ref` | — | 204. Owner only; its posts disappear with it | 403; 404 |
| POST | `/communities/:ref/join` | — | 200 `Community`. Public: member at once. Private: `viewer.status = 'pending'` until approved. Idempotent | 404 |
| DELETE | `/communities/:ref/join` | — | 200 `Community`. Leaves, or withdraws a request. Idempotent | 409 `owner_cannot_leave`; 404 |
| GET | `/communities/:ref/members` | page | `Page<CommunityMember>` | 403 `private_community` (not a member); 404 |
| GET | `/communities/:ref/requests` | page | `Page<CommunityMember>` waiting for approval. Owner and moderators | 403; 404 |
| POST | `/communities/:ref/members/:userId/approve` | — | 204. Owner and moderators | 403; 404 no pending request |
| PATCH | `/communities/:ref/members/:userId` | `{ role: 'moderator' \| 'member' }` | `CommunityMember`. Owner only | 400; 403; 404 |
| DELETE | `/communities/:ref/members/:userId` | — | 204. Removes a member or declines a request. Owner and moderators; only the owner removes a moderator; the owner cannot be removed | 403; 404 |
| GET | `/communities/:ref/posts` | page | `Page<Post>` newest first | 403 `private_community`; 404 |

To post in a community send `POST /posts` with `communityId`. Community posts appear only in the community feed, not on profile grids or in home / explore.
