# Creator subscriptions and exclusive content

All routes are under `/api/v1` and need sign-in. Amounts are integers in paise (`priceMinor: 19900` = ₹199.00). Lists are cursor-paginated (`?limit=&cursor=` → `{ items, nextCursor }`).

Code: `apps/api/src/modules/subscriptions/`, exclusive-content rules in `src/modules/social/posts.reader.ts`, private media in `src/modules/media/protected-media.ts`.

## Rules

- **Who can offer subscriptions**: a creator approved for monetisation, while the `monetisation.subscriptionsEnabled` setting is on. The monthly price must be inside `subscription.minPriceMinor` … `subscription.maxPriceMinor` (defaults ₹49 … ₹9,999).
- **Activation**: `POST /users/:id/subscribe` only creates a `pending` subscription and a payment order. Access starts when the payment provider's signed webhook confirms the charge. Nothing the app sends can activate a subscription.
- **Access** = status `active` or `pastDue` and the paid period has not ended. An auto-renewing subscription keeps access for 6 hours past the period end while the renewal charge is confirmed. Status alone never grants access.
- **Price changes** apply to new subscribers only. Existing subscribers keep the price they joined at until they cancel and subscribe again.
- **Cancelling** (by the subscriber) stops renewal; access continues to the end of the paid period, then the status becomes `cancelled`. They can subscribe again after that, at the current price. The same row is reused.
- **Creator removes a subscriber**: renewal stops; the paid period is honoured. (Blocking the person hides everything immediately, as for any user.)
- **Creator turns the plan off**: no new subscribers, every existing subscription stops renewing, paid periods are honoured.
- **Not renewed**: `expired` 6 hours after the period end. When the provider reports failing renewals the status is `pastDue` and it expires at the period end with no grace.
- **Refunds and chargebacks**: a full refund of the payment covering the current period, or any chargeback, sets `revoked` immediately and reverses the creator's earning. A partial refund reverses a proportional share and leaves access alone.
- **Staff revoke** (`ADMIN`): immediate, audited. It does not refund; refunding is a separate action.
- **Commission**: the creator's programme rate for subscriptions (see `ENVIRONMENT_VARIABLES.md` / monetisation docs). The spec did not give a subscription rate; the seeded programmes use founding 20 %, standard 30 %. An administrator can change it.

Subscription statuses: `pending`, `active`, `pastDue`, `cancelled`, `expired`, `revoked`.

## Endpoints

### Creator

| Method | Path | Purpose |
|---|---|---|
| GET | `/creator/subscription-plan` | Own plan, price limits, eligibility, the price-change rule text |
| PUT | `/creator/subscription-plan` | `{ enabled?, priceMinor?, benefits? }`. 403 if not approved, 400 `invalid_price` / `price_required` |
| GET | `/creator/subscribers?status=active\|cancelling\|ended` | Subscribers (people who paid at least once) |
| GET | `/creator/subscribers/stats` | Total, active, new in 30 days, monthly recurring revenue (gross), cancelling, cancelled, expired |
| POST | `/creator/subscribers/:subscriptionId/remove` | Stop that subscriber's renewal |
| GET | `/creator/subscription-earnings` | Ledger entries for subscription revenue |

### Subscriber

| Method | Path | Purpose |
|---|---|---|
| GET | `/users/:id/subscription-plan` | `{ creatorId, plan?, subscription?, canSubscribe }` for a profile |
| POST | `/users/:id/subscribe` | Header `Idempotency-Key` (8–200 chars) required. → `{ subscription, payment, checkout }` |
| DELETE | `/users/:id/subscription` | Cancel renewal of the subscription to that creator |
| POST | `/subscriptions/:id/cancel` | Same, by subscription id |
| GET | `/subscriptions/mine?active=true\|false` | Own subscriptions with `currentPeriodEnd`, `renewsAt`, `cancelAtPeriodEnd` |
| GET | `/subscriptions/mine/payments` | Own subscription payments (first charges and renewals) |

Errors: 409 `subscriptions_not_offered`, 409 `already_subscribed` (with `currentPeriodEnd`), 400 `cannot_subscribe_to_self`, 400 `idempotency_key_required`, 404 when the creator does not exist or either side blocked the other, 503 when no payment provider is configured.

In development (`PAYMENTS_PROVIDER=mock`) the app completes checkout with `POST /payments/:paymentId/mock-complete`; no money moves.

### Admin (`ADMIN`, `MODERATOR`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/admin/subscriptions/plans?enabled=` | Creators with a plan, with active subscriber counts |
| GET | `/admin/subscriptions?status=&creatorId=&subscriberId=` | Subscriptions |
| GET | `/admin/subscriptions/transactions?creatorId=&subscriberId=` | Subscription payments, including fees, refunds and failures |
| POST | `/admin/subscriptions/:id/revoke` | `{ reason }`. `ADMIN` only, written to the audit log |

Reports about a subscription use the normal `POST /reports` with `targetType: "subscription"` (only the subscriber or the creator can file one).

## Exclusive posts

Create or edit a post with `audience: "subscribers"` (default `"public"`). Allowed for photo, carousel, video and reel posts on the author's own profile, and only while the author's plan is enabled (403 `subscriptions_not_enabled`).

Every post now carries `audience` and `locked`.

- **Author, active subscribers, staff**: the full post. Media URLs are presigned and expire after 30 minutes; ask for the post again to get fresh ones.
- **Everyone else**: a locked post. `locked: true`, `caption: ""`, `media: []`, `hashtags: []`, no location, and
  `lockedPreview: { mediaCount, mediaTypes, subscription?: { creatorId, priceMinor, currency, period } }`. Counts (likes, comments) are still shown.

The lock is applied in the one place every post list goes through (home, following, explore, reels, profile, saved, hashtag, community, search, post detail). Also:

- Reading or writing comments, liking, saving, sharing and counting a view on a locked post answer 403 `subscription_required`.
- Caption search never matches a post whose text the viewer may not read, so a search cannot confirm what a locked caption says.
- Exclusive posts are not indexed under hashtags.
- Notifications about an exclusive post never include a media preview.
- A saved exclusive post locks again when the subscription ends.

## Protected media: storage layout and the policy the owner must apply

Objects live under two prefixes in the media bucket:

| Prefix | Contents | How it is served |
|---|---|---|
| `u/…` | Public media | Directly from the bucket / CDN |
| `x/…` | Media of subscribers-only posts | Only as presigned S3 URLs (30 minutes) issued to entitled viewers |

- Upload media for an exclusive post with `purpose: "exclusive"`; it is stored under `x/` from the first byte.
- Changing a post's audience copies its files to the other prefix, repoints the rows, then deletes the old objects (409 `media_processing` while a file is still being processed).
- One file cannot be used both publicly and exclusively (400 `media_in_use`).

**Required in production.** The code keeps exclusive files out of public URLs, but only the bucket and CDN configuration stops someone who guesses an object key:

1. Bucket policy: allow anonymous `s3:GetObject` (or the CloudFront origin access identity) on `arn:aws:s3:::<bucket>/u/*` only. Never on the whole bucket.
2. CloudFront: serve the `u/*` path pattern only; do not add a behaviour for `x/*`.
3. Keep "Block public access" on for ACLs; the API's role needs `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject` on both prefixes and `s3:ListBucket`.

Not verified locally: the local S3 mock has no access policies, so "an `x/` object cannot be fetched without a signature" could not be tested. What was tested: exclusive files are stored under `x/`, entitled viewers receive working presigned URLs, nobody else receives any URL, key or media id, and the old public objects are deleted when a post becomes exclusive.

## For other backend code

- `EntitlementsService` (`EntitlementsModule`): `canView(viewerId, creatorId)`, `forViewer(viewerId, creatorIds)`, `isActiveSubscriber(subscriberId, creatorId)`, `activeSubscriptionsOf(subscriberId, creatorIds)`, `planPrices(creatorIds)`.
- `SubscriptionsService` (`SubscriptionsModule`): `planSummaryFor(creatorId, viewerId)`, `planSummariesFor(creatorIds, viewerId)`, `stopRenewalsFor(creatorId, reason)` (call it when a creator is suspended), `revoke(subscriptionId)`.
