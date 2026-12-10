# Waylo Admin

The staff dashboard for Waylo: user management, the reports queue, content moderation, sponsors, campaigns, ads, sponsored events, sponsor reporting, platform analytics, system health and the audit log.

It is a static single-page app (Vite + React + TypeScript). It holds no secrets and has no server of its own: it signs in to the Waylo API with a staff account and calls the `/api/v1/admin/**` routes. Everything it can do is enforced by the API, not by the dashboard.

## Run it locally

Requires Node 22 and the API running (see `apps/api/README.md`).

```bash
cd apps/admin
cp .env.example .env        # then set VITE_API_URL if the API is not on http://localhost:3000
npm install
npm run dev                 # http://localhost:5173
```

Sign in with an account whose role is `ADMIN` or `MODERATOR`. For local work, `npm run db:seed` in `apps/api` creates `admin@waylo.local` and `moderator@waylo.local` (the password is printed by the seed script).

The API only accepts browser requests from the origins listed in its `CORS_ORIGINS` variable (default `http://localhost:5173`). If you serve the dashboard from another address, add it there.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with hot reload on port 5173 |
| `npm run typecheck` | TypeScript check only |
| `npm run build` | Type-check, then build the static site into `dist/` |
| `npm run preview` | Serve the built site locally |

## Configuration

| Variable | Meaning |
| --- | --- |
| `VITE_API_URL` | Base address of the API, without `/api/v1` and without a trailing slash. Read at **build** time. |

`VITE_API_URL` is a public address, not a secret. Never put keys or passwords in a `VITE_` variable: they are compiled into the JavaScript that every visitor downloads.

## Who can do what

| Area | Moderator | Administrator |
| --- | --- | --- |
| Overview (analytics, system health) | yes | yes |
| Users: search, view, suspend / lift, sign out everywhere | yes (not staff accounts) | yes |
| Users: change role, verified badge, delete, erase permanently | no | yes |
| Reports queue, content removal and restore | yes | yes |
| Sponsors, campaigns, ads, sponsored events, reporting | no | yes |
| Monetisation: view overview, programmes, settings, creators, payouts, payments, subscriptions, live sessions | yes | yes |
| Monetisation: terminate a live session, hide a live comment | yes | yes |
| Monetisation: every other change (programmes, settings, creator approval, KYC, ledger adjustments, payouts, refunds, revoking subscriptions), tax report | no | yes |
| Audit log | no | yes |

Menu items a moderator cannot use are hidden, and the API refuses them with `403` regardless.

Every change made here is written to the audit log with the staff member's name, the time, their IP address and the reason they typed.

## Rules the dashboard reflects

- Ads have exactly two placements, **home feed** and **stories**, and are always labelled "Sponsored" in the app. There is no way to place an ad on the tracking screen, a map, a live group ride or an emergency screen, because the API has no such placement.
- A new ad is a **draft**. Users see it only after an administrator approves it, and only while its campaign is active and inside its dates.
- Ad targeting uses the activity interests people chose on their profile. Location and routes are never used.
- Sponsor reporting is totals per day. It never shows who saw an ad and never contains a location.
- Private message content is never shown to staff, even when a message is reported.
- Removing content hides it and keeps the record, so a decision can be reviewed and reversed.

## Deploying

`npm run build` produces a folder of static files (`dist/`) that any static host can serve (S3 + CloudFront, Cloudflare Pages, Netlify, Nginx). Three things to set up:

1. Build with the production API address: `VITE_API_URL=https://api.example.com npm run build`.
2. Configure the host to answer every path with `index.html` (single-page app fallback).
3. Add the dashboard's address to the API's `CORS_ORIGINS`.

Recommended for production: serve it on its own subdomain, restrict access (VPN, IP allow-list or an identity-aware proxy) in addition to sign-in, and send `X-Robots-Tag: noindex`.

Uploading ad images from the dashboard sends the file from the browser straight to the media bucket, so the bucket's CORS policy must allow `PUT` from the dashboard's origin (the mobile app does not need this).

## Layout

```
src/
  api.ts        fetch wrapper: session, token refresh, uploads
  ui.tsx        shared components (table, dialogs, badges, chart) and list/mutation hooks
  App.tsx       sign-in, navigation, routes
  pages/        one file per screen
  styles.css    the whole stylesheet (dark theme, volt accent)
```

Session handling: the access token is kept in memory and the refresh token in `sessionStorage`, so closing the tab signs you out.

## Verification

`npm run typecheck` and `npm run build` pass. The screens were exercised end to end in headless Chrome against a locally running API with seeded data (sign-in, wrong password, all ten pages, user and report dialogs, creating and deleting a sponsor, moderator menu restrictions, refusal of a non-staff account). There is no automated UI test suite in this folder yet.
