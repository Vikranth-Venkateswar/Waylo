#!/usr/bin/env node
/**
 * DEMO ONLY — simulated group ride for showing the Live Map to someone.
 *
 *   node scripts/demo-live-ride.mjs <your-username> [--minutes 15] [--api http://localhost:3000]
 *
 * What it does, all through the normal API (nothing is written to the database directly):
 *  1. Signs in as the seeded demo riders (arjun, kabir, meera, priya; seed password).
 *  2. Arjun creates a private ride "DEMO · ECR coast ride" and invites you and the others.
 *  3. Waits for you to accept the invite in the app (Notifications or Live Map → the ride).
 *  4. Starts the ride; the demo riders turn location sharing on and send SIMULATED positions
 *     along the East Coast Road (Chennai → Mahabalipuram) every 2 seconds, sped up so the
 *     ride takes a few minutes. Priya drops back mid-ride so the "separated" warning shows,
 *     then catches up.
 *  5. On Ctrl+C or when time runs out: sharing stops and the ride is finished.
 *
 * The positions are invented. The ride name starts with "DEMO" so it cannot be mistaken
 * for a real ride. Development servers only: it refuses to run against a non-local API
 * unless --allow-remote is given.
 */

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const VALUE_FLAGS = new Set(['--api', '--minutes']);
const viewerName = args.find((a, i) => !a.startsWith('--') && !VALUE_FLAGS.has(args[i - 1]));
const API = flag('api', 'http://localhost:3000').replace(/\/$/, '');
const MINUTES = Number(flag('minutes', '15'));
const PASSWORD = process.env.SEED_PASSWORD ?? 'Waylo-demo-2026!';
const TICK_MS = 2000;
/** Simulated time runs this many times faster than real time, so the ride is short enough to watch. */
const SPEED_UP = 8;

if (!viewerName) {
  console.error('Usage: node scripts/demo-live-ride.mjs <your-username> [--minutes 15] [--api http://localhost:3000]');
  process.exit(1);
}
if (!/^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.|10\.)/.test(API) && !args.includes('--allow-remote')) {
  console.error(`Refusing to run a simulated ride against ${API}. This is for local development servers only.`);
  process.exit(1);
}

/* ───────────── HTTP ───────────── */

async function call(token, method, path, body) {
  const res = await fetch(`${API}/api/v1${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    const err = new Error(`${method} ${path} → ${res.status} ${data?.code ?? ''} ${data?.message ?? ''}`.trim());
    err.status = res.status;
    err.code = data?.code;
    throw err;
  }
  return data;
}

async function signIn(email) {
  const r = await call(null, 'POST', '/auth/login', { email, password: PASSWORD });
  return { id: r.user.id, name: r.user.name, token: r.tokens.accessToken };
}

/* ───────────── Route (East Coast Road, Thiruvanmiyur → Mahabalipuram) ───────────── */

const WAYPOINTS = [
  [12.9833, 80.2594], [12.9590, 80.2575], [12.9330, 80.2545], [12.9010, 80.2500], [12.8700, 80.2470],
  [12.8390, 80.2445], [12.8080, 80.2430], [12.7770, 80.2410], [12.7430, 80.2330], [12.7110, 80.2220],
  [12.6800, 80.2120], [12.6490, 80.2040], [12.6200, 80.1960],
];
const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;
function distM([aLat, aLng], [bLat, bLng]) {
  const dLat = rad(bLat - aLat);
  const dLng = rad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function bearing([aLat, aLng], [bLat, bLng]) {
  const y = Math.sin(rad(bLng - aLng)) * Math.cos(rad(bLat));
  const x = Math.cos(rad(aLat)) * Math.sin(rad(bLat)) - Math.sin(rad(aLat)) * Math.cos(rad(bLat)) * Math.cos(rad(bLng - aLng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
const legs = WAYPOINTS.slice(1).map((p, i) => distM(WAYPOINTS[i], p));
const ROUTE_M = legs.reduce((a, b) => a + b, 0);
/** Point and heading at `m` metres along the route (clamped to the ends). */
function along(m) {
  let left = Math.max(0, Math.min(ROUTE_M - 1, m));
  for (let i = 0; i < legs.length; i++) {
    if (left <= legs[i]) {
      const f = left / legs[i];
      const [aLat, aLng] = WAYPOINTS[i];
      const [bLat, bLng] = WAYPOINTS[i + 1];
      return { lat: aLat + (bLat - aLat) * f, lng: aLng + (bLng - aLng) * f, heading: bearing(WAYPOINTS[i], WAYPOINTS[i + 1]) };
    }
    left -= legs[i];
  }
  const last = WAYPOINTS[WAYPOINTS.length - 1];
  return { lat: last[0], lng: last[1], heading: 200 };
}

/* ───────────── Riders ───────────── */

const RIDERS = [
  { key: 'arjun', email: 'arjun@waylo.local', vehicle: 'Royal Enfield Himalayan 450', kmh: 52, start: 900, battery: 86 },
  { key: 'kabir', email: 'kabir@waylo.local', vehicle: 'Mahindra Thar', kmh: 50, start: 600, battery: 64 },
  { key: 'meera', email: 'meera@waylo.local', vehicle: 'Honda CB350', kmh: 51, start: 300, battery: 92 },
  // Drops back between 25 % and 55 % of the ride (to show the separation warning), then catches up.
  { key: 'priya', email: 'priya@waylo.local', vehicle: 'KTM 390 Adventure', kmh: 50, start: 0, battery: 41, lagger: true },
];

let shuttingDown = false;
let groupId;
let organiser;
const riders = [];

async function cleanup(reason, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n${reason} Stopping the demo…`);
  for (const r of riders) await call(r.token, 'POST', `/groups/${groupId}/sharing/stop`).catch(() => undefined);
  if (groupId && organiser) {
    await call(organiser.token, 'POST', `/groups/${groupId}/finish`).catch(() =>
      call(organiser.token, 'POST', `/groups/${groupId}/cancel`).catch(() => undefined),
    );
  }
  console.log('Demo ride finished. Nothing else was changed.');
  process.exit(exitCode);
}
process.on('SIGINT', () => void cleanup('Ctrl+C received.'));

async function main() {
  for (const r of RIDERS) riders.push({ ...r, ...(await signIn(r.email)), m: r.start });
  organiser = riders[0];

  const viewer = await call(organiser.token, 'GET', `/users/by-username/${encodeURIComponent(viewerName.replace(/^@/, ''))}`);
  console.log(`Demo viewer: ${viewer.name} (@${viewer.username})`);

  const start = along(0);
  const end = along(ROUTE_M);
  const group = await call(organiser.token, 'POST', '/groups', {
    name: 'DEMO · ECR coast ride',
    description: 'Simulated demo ride: the other riders’ positions are generated by a script to show how the live map works.',
    activityType: 'motorcycle',
    visibility: 'private',
    startName: 'Thiruvanmiyur, Chennai',
    startCoord: { latitude: start.lat, longitude: start.lng },
    destinationName: 'Mahabalipuram',
    destinationCoord: { latitude: end.lat, longitude: end.lng },
    scheduledAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    participantLimit: 10,
    separationThresholdM: 1500,
    checkpoints: [{ name: 'Kovalam tea stop', coord: { latitude: 12.7880, longitude: 80.2418 }, plannedStopMin: 10 }],
    vehicle: organiser.vehicle,
  });
  groupId = group.id;
  console.log(`Created ride ${group.name} (${groupId}), ${(ROUTE_M / 1000).toFixed(1)} km`);

  await call(organiser.token, 'POST', `/groups/${groupId}/invites`, { userIds: [viewer.id, ...riders.slice(1).map((r) => r.id)] });
  for (const r of riders.slice(1)) await call(r.token, 'POST', `/groups/${groupId}/invite/accept`, { vehicle: r.vehicle });

  if (!args.includes('--no-wait')) {
    console.log(`\n→ On the phone signed in as @${viewer.username}: open Notifications (or Live Map) and accept the invite to "DEMO · ECR coast ride".`);
    console.log('  Waiting up to 10 minutes… (Ctrl+C to cancel)');
    const until = Date.now() + 10 * 60_000;
    for (;;) {
      const g = await call(organiser.token, 'GET', `/groups/${groupId}`);
      if (g.participants.some((p) => p.user.id === viewer.id)) break;
      if (Date.now() > until) return cleanup('The invite was not accepted in time.');
      await new Promise((r) => setTimeout(r, 3000));
    }
    console.log('  Invite accepted.');
  }

  await call(organiser.token, 'POST', `/groups/${groupId}/start`);
  for (const r of riders) await call(r.token, 'POST', `/groups/${groupId}/sharing/start`);
  console.log(`\nRide is LIVE. Open the Live Map tab. Simulated positions every ${TICK_MS / 1000}s for up to ${MINUTES} min (sped up ${SPEED_UP}×). Ctrl+C to stop.\n`);

  const endAt = Date.now() + MINUTES * 60_000;
  let tick = 0;
  while (!shuttingDown && Date.now() < endAt) {
    tick++;
    const leader = Math.max(...riders.map((r) => r.m));
    for (const r of riders) {
      const progress = leader / ROUTE_M;
      let kmh = r.kmh + Math.sin(tick / 5 + r.start) * 4;
      if (r.lagger) kmh = progress > 0.25 && progress < 0.55 ? 22 : progress >= 0.55 && leader - r.m > 300 ? 75 : kmh;
      if (r.m >= ROUTE_M - 1) kmh = 0;
      r.m = Math.min(ROUTE_M, r.m + (kmh / 3.6) * (TICK_MS / 1000) * SPEED_UP);
      if (tick % 30 === 0) r.battery = Math.max(5, r.battery - 1);
      const p = along(r.m);
      try {
        await call(r.token, 'POST', `/groups/${groupId}/location`, {
          latitude: Number(p.lat.toFixed(6)),
          longitude: Number(p.lng.toFixed(6)),
          speedMps: Number((kmh / 3.6).toFixed(1)),
          headingDeg: Math.round(p.heading),
          accuracyM: 8,
          batteryPct: r.battery,
        });
      } catch (e) {
        if (e.code !== 'rate_limited') console.warn(`  ${r.key}: ${e.message}`);
      }
    }
    if (tick % 5 === 0) {
      console.log(riders.map((r) => `${r.key} ${(r.m / 1000).toFixed(1)} km`).join(' · '));
    }
    if (riders.every((r) => r.m >= ROUTE_M - 1)) {
      console.log('Everyone has arrived at Mahabalipuram.');
      await new Promise((r) => setTimeout(r, 20_000));
      break;
    }
    await new Promise((r) => setTimeout(r, TICK_MS));
  }
  await cleanup('Demo time is up.');
}

main().catch(async (e) => {
  console.error(`Demo failed: ${e.message}`);
  if (groupId) await cleanup('Cleaning up after the error.', 1);
  process.exit(1);
});
