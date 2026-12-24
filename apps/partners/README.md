# Waylo Partners

The website where businesses (hotels and homestays, gear sellers, experience operators) sign in, set up a business profile, list stays, gear and experiences, and manage bookings, gear orders and earnings.

It is a static single-page app (Vite + React + TypeScript) with no server of its own. The API serves the built files at `https://<api host>/partners/`, so the site calls the API on the same origin under `/api/v1` (no API address to configure). Partners are ordinary Waylo accounts: sign in with email and password, or create an account on the site.

## Run it locally

Requires Node 22 and the API running on `http://localhost:3000` (see `apps/api/README.md`).

```bash
cd apps/partners
npm install
npm run dev                 # http://localhost:5174/partners/
```

The dev server proxies `/api` to `http://localhost:3000`, so no CORS setup is needed.

## Build

```bash
npm run build               # tsc --noEmit && vite build
```

The output goes to `apps/api/public/partners/` (`index.html` + `assets/`), which the API serves at `/partners/` with a fallback to `index.html` for unknown paths. The folder is emptied on every build.

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with hot reload on port 5174 |
| `npm run typecheck` | TypeScript check only |
| `npm run build` | Type-check, then build into `../api/public/partners` |
| `npm run preview` | Serve the built site locally at http://localhost:4173/partners/ |

## Configuration

| Variable | Meaning |
| --- | --- |
| `VITE_APP_NAME` | Product name in the title and header (default `Waylo`; the site is titled "<name> Partners"). Read at build time. |

## Notes

- No external scripts, fonts or analytics; everything is bundled, and there is no inline script, so it works under the API's Content-Security-Policy (`script-src 'self'; connect-src 'self'`).
- Session: the access token is kept in memory and the refresh token in `sessionStorage`, so closing the tab signs you out (the same as the admin dashboard).
- Photos are uploaded through the API (`POST /media/uploads`, then `PUT /media/{id}/file`), never straight to storage.
- The API runs a mock payment provider for now; the site shows a "Test mode" banner.

## Layout

```
src/
  api.ts          fetch wrapper: session, token refresh, photo upload
  types.ts        response shapes and enum values from the API
  analytics.ts    GET /partner/analytics types (mirrors the API) and hook
  format.ts       money (₹, Indian grouping), dates, durations, CSV export
  theme.ts        light / dark / system theme (stored in localStorage)
  ui.tsx          shared components (buttons, cards, pills, KPI tiles, menus, dialogs, toasts, skeletons)
  brand.tsx       logo, test-mode banner, "New listing" menu
  bars.tsx        small HTML bar charts (occupancy, funnel, weekday, status mix)
  charts.tsx      Recharts time-series charts, loaded lazily via lazyCharts.tsx
  App.tsx         sign-in gate, onboarding gate, sidebar + top bar shell, notifications, routes
  pages/          Auth, Profile (onboarding + edit), Dashboard (overview), Analytics, Listings,
                  ListingEdit, Photos, Schedule, Bookings, Orders, Earnings
  styles.css      Tailwind CSS v4 plus design tokens (navy + electric blue, light and dark)
```

Styling is Tailwind CSS v4 (`@tailwindcss/vite`) on top of CSS variables in `styles.css`; icons are `lucide-react`; Inter (body) and Outfit (headings and big numbers, matching the mobile app) are bundled from `@fontsource-variable/inter` and `@fontsource-variable/outfit`. The Analytics page, the listing editor and the charts (Recharts) are split into separate chunks that load on demand.
