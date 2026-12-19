/**
 * Adapts the tracking engine's state to the view-models the approved screens
 * already use (`RecordingSession` while recording, `Activity` afterwards), so
 * the UI is the same in demo and live mode. Type-only imports: no native code.
 */
import type { RecordingSession, SessionStop } from '../services/sim/recording';
import type { Activity, ActivitySegment, ActivityStop, ActivityType, LatLng, UserSummary } from '../types/models';
import type { EngineState, TrackingIssue } from './engine';
import { distanceM } from './geo';
import type { RecorderSnapshot } from './recorder';
import type { SyncStatus } from './sync';
import type { LocalStop } from './types';

/** Real-GPS details attached to a session in live mode. Absent for simulated sessions. */
export interface LiveSessionInfo {
  /** Positions accepted so far (thinned for drawing on very long recordings). */
  trail: LatLng[];
  /** Null until the first usable fix arrives. Never estimated. */
  position: LatLng | null;
  issue: TrackingIssue | null;
  /** True when recording continues with the app in the background. */
  background: boolean;
  sync: SyncStatus;
  hasElevation: boolean;
  elevationGainM: number;
  /** Seconds since the last fix, or null before the first one. */
  lastFixAgeSec: number | null;
}

const NOUN: Record<ActivityType, string> = { motorcycle: 'ride', car: 'drive', cycling: 'ride', running: 'run', walking: 'walk', hiking: 'hike' };

export function defaultActivityTitle(type: ActivityType, at: Date = new Date()): string {
  const hour = at.getHours();
  const part = hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening';
  return `${part} ${NOUN[type]}`;
}

const MAX_DRAWN_POINTS = 1500;

/** Keeps a drawable copy of the trail and only rebuilds it when the trail grows. */
function createTrailCache() {
  let source: LatLng[] | null = null;
  let length = -1;
  let copy: LatLng[] = [];
  return (trail: LatLng[]): LatLng[] => {
    if (trail === source && trail.length === length) return copy;
    source = trail;
    length = trail.length;
    if (trail.length <= MAX_DRAWN_POINTS) {
      copy = trail.slice();
    } else {
      const step = trail.length / MAX_DRAWN_POINTS;
      copy = [];
      for (let i = 0; i < MAX_DRAWN_POINTS; i++) copy.push(trail[Math.floor(i * step)]);
      copy.push(trail[trail.length - 1]);
    }
    return copy;
  };
}

const drawableTrail = createTrailCache();

const toSessionStop = (s: LocalStop, startedAt: number, until: number): SessionStop => ({
  id: s.id,
  name: s.name,
  category: s.category,
  coord: s.coord,
  arrivedSec: Math.max(0, Math.round((s.arrivedAt - startedAt) / 1000)),
  durationSec: Math.max(0, Math.round(((s.departedAt ?? until) - s.arrivedAt) / 1000)),
  distanceKm: s.distanceM / 1000,
  progress: 0,
  source: s.source,
  note: s.note,
});

export function toSession(state: EngineState, now: number = Date.now()): RecordingSession | null {
  const snap = state.snapshot;
  if (!snap) return null;
  const a = snap.activity;
  if (a.status !== 'recording' && a.status !== 'paused') return null;
  const startedAt = a.startedAt ?? a.createdAt;
  const until = snap.lastFixAt ?? now;
  return {
    id: a.clientId,
    status: a.status,
    type: a.type,
    title: a.title,
    mode: a.groupId ? 'group' : 'solo',
    groupId: a.groupId,
    startName: 'Start',
    hasDestination: !!a.destination,
    destinationName: a.destination?.name,
    destinationCoord: a.destination ? { latitude: a.destination.latitude, longitude: a.destination.longitude } : undefined,
    visibility: a.visibility,
    startedAtMs: startedAt,
    plan: [],
    planElevation: [],
    planKm: 0,
    progress: 0,
    elapsedSec: snap.stats.elapsedSec,
    movingSec: snap.stats.movingSec,
    stoppedSec: snap.stats.stoppedSec,
    distanceKm: snap.stats.distanceKm,
    currentSpeedKmh: a.status === 'paused' ? 0 : snap.stats.currentSpeedKmh,
    maxSpeedKmh: snap.stats.maxSpeedKmh,
    gpsAccuracyM: snap.accuracyM === null ? -1 : Math.round(snap.accuracyM),
    simRate: 1,
    stops: a.stops.map((s) => toSessionStop(s, startedAt, until)),
    pendingStop: snap.pendingStop
      ? {
          coord: snap.pendingStop.coord,
          arrivedSec: Math.max(0, Math.round((snap.pendingStop.arrivedAt - startedAt) / 1000)),
          durationSec: snap.pendingStop.durationSec,
          distanceKm: snap.pendingStop.distanceM / 1000,
          progress: 0,
          prompt: true,
        }
      : null,
    activeStopId: snap.activeStopId,
    arrived: false,
    haltTicks: 0,
    haltsTriggered: 0,
    tick: 0,
    live: {
      trail: drawableTrail(snap.trail),
      position: snap.position,
      issue: state.issue,
      background: state.background,
      sync: state.sync,
      hasElevation: snap.hasElevation,
      elevationGainM: snap.elevationGainM,
      lastFixAgeSec: snap.lastFixAt === null ? null : Math.max(0, Math.round((now - snap.lastFixAt) / 1000)),
    },
  };
}

const nearestIndex = (route: LatLng[], c: LatLng): number => {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < route.length; i++) {
    const d = distanceM(route[i].latitude, route[i].longitude, c.latitude, c.longitude);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
};

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The activity as measured on the phone, shown the moment the rider taps
 * Finish. It is replaced by the server's processed version once the upload
 * completes. Series the phone does not compute (per-point speed / elevation)
 * are left empty rather than approximated.
 */
export function toProvisionalActivity(snap: RecorderSnapshot, user: UserSummary): Activity {
  const a = snap.activity;
  const startedAt = a.startedAt ?? a.createdAt;
  const endedAt = a.endedAt ?? snap.lastFixAt ?? startedAt;
  const route = snap.trail.slice();
  const stops: ActivityStop[] = [...a.stops].sort((x, y) => x.arrivedAt - y.arrivedAt).map((s) => {
    const departed = s.departedAt ?? endedAt;
    return {
      id: s.id,
      name: s.name,
      category: s.category,
      coord: s.coord,
      arrivedAt: new Date(s.arrivedAt).toISOString(),
      departedAt: new Date(departed).toISOString(),
      durationSec: Math.max(0, Math.round((departed - s.arrivedAt) / 1000)),
      distanceFromStartKm: r1(s.distanceM / 1000),
      routeIndex: route.length ? nearestIndex(route, s.coord) : 0,
      source: s.source,
      note: s.note,
    };
  });
  // Legs between the start, each stop and the finish, from the distances and times the phone measured.
  const ordered = [...a.stops].sort((x, y) => x.arrivedAt - y.arrivedAt);
  const totalM = snap.stats.distanceKm * 1000;
  const marks = [
    { name: 'Start', departAt: startedAt, distanceM: 0, index: 0 },
    ...ordered.map((st) => ({ name: st.name, departAt: st.departedAt ?? endedAt, arriveAt: st.arrivedAt, distanceM: st.distanceM, index: route.length ? nearestIndex(route, st.coord) : 0 })),
  ];
  const segments: ActivitySegment[] = marks.map((from, i) => {
    const next = marks[i + 1] as { name: string; arriveAt: number; distanceM: number; index: number } | undefined;
    const to = next ?? { name: 'Finish', arriveAt: endedAt, distanceM: totalM, index: Math.max(0, route.length - 1) };
    const km = Math.max(0, to.distanceM - from.distanceM) / 1000;
    const durationSec = Math.max(0, Math.round((to.arriveAt - from.departAt) / 1000));
    return {
      id: `${a.clientId}_seg${i}`,
      index: i,
      fromName: from.name,
      toName: to.name,
      distanceKm: r2(km),
      durationSec,
      avgSpeedKmh: durationSec > 0 ? r1((km / durationSec) * 3600) : 0,
      startAt: new Date(from.departAt).toISOString(),
      endAt: new Date(to.arriveAt).toISOString(),
      startRouteIndex: from.index,
      endRouteIndex: to.index,
    };
  });
  return {
    id: a.clientId,
    user,
    type: a.type,
    title: a.title,
    startedAt: new Date(startedAt).toISOString(),
    endedAt: new Date(endedAt).toISOString(),
    startName: 'Start',
    endName: 'Finish',
    visibility: a.visibility,
    route,
    elevation: [],
    speed: [],
    stats: {
      distanceKm: r2(snap.stats.distanceKm),
      elapsedSec: snap.stats.elapsedSec,
      movingSec: snap.stats.movingSec,
      stoppedSec: snap.stats.stoppedSec,
      avgSpeedKmh: r1(snap.stats.avgSpeedKmh),
      movingAvgSpeedKmh: r1(snap.stats.movingAvgSpeedKmh),
      maxSpeedKmh: r1(snap.stats.maxSpeedKmh),
      elevationGainM: Math.round(snap.elevationGainM),
      elevationLossM: Math.round(snap.elevationLossM),
      hasElevation: snap.hasElevation,
      stopCount: stops.length,
    },
    stops,
    segments,
    media: [],
    groupId: a.groupId,
    likeCount: 0,
    commentCount: 0,
    simulated: false,
  };
}
