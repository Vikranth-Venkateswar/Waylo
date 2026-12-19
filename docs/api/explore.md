# Explore marketplace API (stays, gear, experiences)

All routes are under `/api/v1`, require `Authorization: Bearer <access token>` and are read-only. Lists are `{ items, nextCursor }` with `?limit=` (1–50, default 20) and `?cursor=`, newest first. Only visible listings are returned (published, not hidden by staff, owner account active); anything else is `404`.

Enum values are lowercase snake_case (`glamping`, `rain_thermal`, `collection`).

> **Partner listings can be booked; samples cannot.** Partners list stays, gear and experiences on the partner website (`/partners`, see [marketplace.md](marketplace.md)). Their listings have `bookable: true` (stays, experiences) or `purchasable: true` (gear, while in stock). The database also holds a few **sample** listings (`isSample: true`, never bookable) that the app must label as samples and show "Coming soon" for. Delete them with `DELETE FROM stays WHERE "isSample"; DELETE FROM gear_products WHERE "isSample"; DELETE FROM experiences WHERE "isSample";` once enough real listings exist.
>
> Booking-related fields: stays add `units` (rooms), `maxGuestsPerUnit`, `checkInTime`, `checkOutTime`; gear adds `stock`, `shippingMinor`; experiences add `capacity` (people per time slot).

Money is an integer in minor units (paise) plus `currency` (`INR`).

## Stays

```http
GET /explore/stays?type=glamping&q=munnar&limit=20&cursor=…
GET /explore/stays/:id
```

- `type`: `hotel` | `resort` | `homestay` | `villa` | `cottage` | `campsite` | `glamping`
- `q`: matches name, city, region or location (case-insensitive)

```json
{
  "id": "…", "name": "Misty Ridge Glamping", "type": "glamping",
  "tier": "collection",
  "city": "Munnar", "region": "Kerala", "locationName": "Chithirapuram, Munnar",
  "lat": 10.05, "lng": 77.06,
  "description": "…", "priceFromMinor": 650000, "currency": "INR",
  "amenities": ["Breakfast included", "Bonfire"],
  "images": ["https://…/a.jpg"],
  "rating": 4.7, "reviewCount": 212, "hostName": "Misty Ridge Stays",
  "isSample": true, "bookable": false
}
```

`tier` is `collection` (WAYLO Collection, curated partners), `select` (WAYLO Select, verified listings) or `null`. `priceFromMinor` is the lowest nightly price.

## Gear

```http
GET /explore/gear?category=helmets&q=…
GET /explore/gear/:id
```

- `category`: `helmets` | `jackets` | `gloves` | `boots` | `pants` | `protection` | `rain_thermal` | `luggage` | `backpacks` | `camera` | `cycling_outdoor` | `accessories`
- `q`: matches name or brand

```json
{
  "id": "…", "name": "Tourer Full-Face Helmet", "brand": "WAYLO", "category": "helmets",
  "priceMinor": 1299900, "mrpMinor": 1499900, "currency": "INR",
  "description": "…", "highlights": ["ISI and ECE 22.06 certified", "…"],
  "images": ["…"], "sellerName": "WAYLO", "isWayloBrand": true,
  "rating": 4.5, "reviewCount": 86, "isSample": true, "purchasable": false
}
```

`mrpMinor` is only sent when it is higher than `priceMinor`, otherwise `null`. `isWayloBrand` marks WAYLO's own merchandise.

## Experiences

```http
GET /explore/experiences?category=water&q=rishikesh
GET /explore/experiences/:id
```

- `category`: `trekking` | `camping` | `adventure` | `tours` | `nature` | `water` | `cultural`
- `q`: matches name, city, region or location

```json
{
  "id": "…", "name": "Ganga white-water rafting (16 km)", "category": "water",
  "city": "Rishikesh", "region": "Uttarakhand", "locationName": "Shivpuri to Rishikesh",
  "lat": 30.13, "lng": 78.38,
  "description": "…", "priceMinor": 150000, "currency": "INR", "durationMinutes": 180,
  "images": ["…"],
  "included": ["Certified river guide", "…"],
  "requirements": ["Age 14+", "…"],
  "operator": { "name": "…", "verified": true },
  "cancellationPolicy": "Full refund up to 24 hours before the start.",
  "rating": 4.8, "reviewCount": 530,
  "schedule": [{ "date": "2026-12-27", "times": ["09:00", "13:00"] }],
  "isSample": true, "bookable": false
}
```

`schedule` lists the published dates and start times (`YYYY-MM-DD`, `HH:mm`), sorted. It is informational until a booking provider is connected.

## Data model

Tables `stays`, `gear_products` and `experiences` (migration `20261211090000_explore_marketplace`). Every row has `published` (only published rows are served) and `isSample`. There are no write endpoints yet: the future seller app (or an admin tool) will create and publish listings.

Sample photos are CC0 / public-domain images from Openverse, stored on the media CDN.
