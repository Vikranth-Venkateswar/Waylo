# Partner marketplace API (bookings, gear orders, partner website)

Partners (hotels and homestays, gear sellers, experience operators) sign in to the partner website at `https://<api host>/partners/` with an ordinary Waylo account, set up a business profile, and list stays, gear and experiences. A published listing appears on Explore at once (no review); staff can hide any listing from the admin dashboard.

- **Stays and experiences** are booked from the app and **paid online**. Until a real payment gateway is connected the API uses the mock provider: `testMode: true`, and the app completes payment with `POST /payments/:orderId/mock-complete`.
- **Gear** is ordered from the app and paid **cash on delivery**. No money moves through Waylo.
- Waylo keeps a commission on bookings (`marketplace.commissionBps`, default 1000 = 10 %). The partner's share is credited to their ledger as a `marketplace` earning, pending for `earnings.holdDays` (default 7) days.

All routes are under `/api/v1` and need sign-in. Money is integer paise. Dates are Indian calendar dates `YYYY-MM-DD`; times `HH:mm` (IST). Errors are `{ statusCode, code, message }`. Source of truth: `apps/api/src/modules/marketplace/`.

## Guest: booking a stay or an experience

```http
GET  /explore/stays/:id/availability?checkIn=2027-01-10&checkOut=2027-01-12
     → { nights, roomsLeft, totalRooms, maxGuestsPerRoom, pricePerNightMinor, currency }
GET  /explore/experiences/:id/slots
     → { capacity, priceMinor, currency, slots: [{ date, time, seatsLeft }] }   (upcoming only)

POST /bookings            Idempotency-Key: <8–200 chars, one per attempt>
     { kind: 'stay', listingId, checkIn, checkOut, rooms, guests, contactName, contactPhone, note? }
     { kind: 'experience', listingId, date, time, people, contactName, contactPhone, note? }
     → 201 { booking, payment: { orderId, amountMinor, currency, provider, testMode, checkout } }
```

201 does **not** mean booked. The booking is `pendingPayment` and holds the rooms or seats for `marketplace.holdMinutes` (default 15). It becomes `confirmed` when the payment is confirmed; a failed payment cancels it. A payment arriving after the hold expired confirms the booking only if the place is still free, and is otherwise refunded in full automatically. Two guests can never take the last room or seat (bookings of one listing are serialised).

```http
GET  /bookings/mine?when=upcoming|past&cursor=…
GET  /bookings/:id
POST /bookings/:id/cancel   { reason? }
```

Guest cancellation: an unpaid booking is released at once. A confirmed booking is refunded in full until 24 hours before the start (`freeCancellation: true`); after that the API answers `409 cancellation_closed` and the guest should contact the host (`partner.phone`, `partner.email`, sent once confirmed).

Booking statuses: `pendingPayment`, `confirmed`, `cancelled`, `completed`, `expired`. Confirmed bookings whose dates have passed are completed automatically.

## Guest: ordering gear (cash on delivery)

```http
POST /gear-orders   Idempotency-Key: …
     { productId, quantity (1–20), delivery: { name, phone, addressLine, city, state, pincode (6 digits) }, note? }
     → 201 order (status 'placed'); 409 out_of_stock with { stock } when not enough is left
GET  /gear-orders/mine
GET  /gear-orders/:id
POST /gear-orders/:id/cancel   { reason? }      while placed or confirmed
```

Order statuses: `placed` → `confirmed` → `shipped` → `delivered`, or `cancelled`. Stock is taken when the order is placed and returned if it is cancelled. `amountMinor` = price × quantity + delivery charge.

## Partner website (`/partner/**`)

| Route | Purpose |
|---|---|
| `GET /partner/me` | `{ profile }`, `null` until the business profile is saved |
| `PUT /partner/profile` | `{ businessName, phone, email, city?, about? }`; renaming updates every listing |
| `GET /partner/summary` | Dashboard counts and earnings |
| `GET/POST /partner/stays`, `GET/PATCH/DELETE /partner/stays/:id` | Same for `/partner/gear` and `/partner/experiences` |
| `GET /partner/bookings?status&kind&when&q`, `GET /partner/bookings/:id` | Unpaid holds are not listed unless `status=pendingPayment` |
| `POST /partner/bookings/:id/cancel { reason }` | Always a full refund to the guest |
| `POST /partner/bookings/:id/complete` | Once the booking has started |
| `GET /partner/orders?status&q`, `GET /partner/orders/:id` | Gear orders |
| `POST /partner/orders/:id/confirm \| ship { trackingInfo? } \| deliver \| cancel { reason }` | Order steps |
| `GET /partner/earnings` | Balances and marketplace ledger entries |

Every route except `me` and `profile` answers `403 partner_profile_required` until the profile exists. Listing photos: create an upload with `POST /media/uploads { type: 'image', contentType, sizeBytes, purpose: 'listing' }`, then either PUT the bytes to the presigned URL and call `/media/:id/complete` (app), or `PUT /media/:id/file` with the raw bytes and `Content-Type` (website: no bucket CORS rule needed). Send `photos: [{ mediaId } | { url }]` in display order; `url` must already be on that listing. Deleting a listing with open bookings or orders is refused (`409`); unpublish it instead.

## Partner analytics

`GET /partner/analytics?range=7d|30d|90d|12m` (default `30d`) returns one report for the partner's dashboard. It needs a partner profile; otherwise the response is 403 `partner_profile_required`. The response shape is `AnalyticsDto` in `apps/api/src/modules/marketplace/analytics.types.ts`.

- **Range and grouping.** Days are calendar days in India time (Asia/Kolkata). `7d` and `30d` are grouped by day, `90d` by week (weeks start Monday) and `12m` by month. `previous` holds the same totals for the period of equal length just before the range.
- **Bookings and revenue.** A booking counts on the day it was confirmed. Revenue is the amount paid minus any refund. Cancellations count on the day they happened. `netEarningsMinor` comes from the ledger, so it is revenue after commission and refunds.
- **Gear.** Orders count on the day they were placed, excluding cancelled ones. Gear is cash on delivery, so it is reported separately from earnings.
- **Views and conversion.** Opening a listing's detail in the app (`GET /explore/{stays,gear,experiences}/:id`) adds one view to that day's total in `listing_views_daily`. The owner's own views are not counted. Totals are per day only; no viewer identity is stored. `conversionRate` is confirmed bookings and orders divided by views.
- **Next 30 days (`upcoming`).** Covers published, visible listings only. For stays it shows room-nights booked out of room-nights available. For experiences it shows seats booked out of seats offered.

## Staff

```http
GET  /admin/marketplace/listings?kind=stays|gear|experiences&owned=true|false&hidden=true|false&q=
POST /admin/marketplace/:kind/:id/hide   { reason }     (audit-logged; the partner sees the reason)
POST /admin/marketplace/:kind/:id/unhide
```

Roles: `ADMIN`, `MODERATOR`.

## Notifications

Types `booking` and `order`. Targets: `booking` / `gearOrder` (guest side, open the detail in the app) and `partnerBooking` / `partnerOrder` (partner side, shown on the website).
