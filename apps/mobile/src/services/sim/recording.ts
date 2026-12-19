/**
 * Local GPS simulator for the "record an activity" flow.
 *
 * In production this module is replaced by a native location service
 * (foreground service on Android, background location on iOS) that feeds real
 * fixes into the same session shape. Nothing here reads the device GPS.
 */
import type {
  Activity,
  ActivitySegment,
  ActivityStop,
  ActivityType,
  LatLng,
  StopCategory,
  UserSummary,
  Visibility,
} from '../../types/models';
import { cumulativeKm, pointAtProgress, sliceRoute } from '../../utils/geo';
import { uid } from '../../utils/format';
import { densify } from '../mock/activityBuilder';
import { ROUTES, type RouteKey } from '../mock/geoData';
import type { LiveSessionInfo } from '../../tracking/session';
import type { TripDestination } from '../../tracking/types';

export const CRUISE_KMH: Record<ActivityType, number> = {
  motorcycle: 68,
  car: 74,
  cycling: 24,
  running: 10.5,
  walking: 5,
  hiking: 3.6,
};

export const DEFAULT_ROUTE: Record<ActivityType, RouteKey> = {
  motorcycle: 'ecrMahabalipuram',
  car: 'bengaluruMysuru',
  cycling: 'omrLoop',
  running: 'marinaRun',
  walking: 'besantRun',
  hiking: 'dolphinsNoseHike',
};

const ROAD_FACTOR: Record<ActivityType, number> = {
  motorcycle: 1.16,
  car: 1.16,
  cycling: 1.1,
  running: 1.06,
  walking: 1.06,
  hiking: 1.25,
};

export interface SessionStop {
  id: string;
  name: string;
  category: StopCategory;
  coord: LatLng;
  /** Elapsed seconds when the stop began. */
  arrivedSec: number;
  durationSec: number;
  distanceKm: number;
  progress: number;
  source: 'auto' | 'manual';
  note?: string;
}

export interface PendingStop {
  coord: LatLng;
  arrivedSec: number;
  durationSec: number;
  distanceKm: number;
  progress: number;
  /** Becomes true once the rider has been stationary long enough to prompt. */
  prompt: boolean;
}

export interface RecordingSession {
  id: string;
  status: 'recording' | 'paused';
  type: ActivityType;
  title: string;
  mode: 'solo' | 'group';
  groupId?: string;
  /** Simulated sessions only: which bundled demo route is being replayed. */
  routeKey?: RouteKey;
  startName: string;
  destinationName?: string;
  /** Live mode: where the rider said they are heading (no planned route is drawn). */
  destinationCoord?: LatLng;
  hasDestination: boolean;
  visibility: Visibility;
  startedAtMs: number;
  plan: LatLng[];
  planElevation: number[];
  planKm: number;
  /** 0..1 along the plan. */
  progress: number;
  elapsedSec: number;
  movingSec: number;
  stoppedSec: number;
  distanceKm: number;
  currentSpeedKmh: number;
  maxSpeedKmh: number;
  gpsAccuracyM: number;
  /** Simulated seconds advanced per real second. */
  simRate: number;
  stops: SessionStop[];
  pendingStop: PendingStop | null;
  /** Id of a confirmed stop that is still in progress. */
  activeStopId: string | null;
  arrived: boolean;
  /** Internal simulator state. */
  haltTicks: number;
  haltsTriggered: number;
  tick: number;
  /** Present only for real GPS recordings (live mode). When set, nothing in the session is simulated. */
  live?: LiveSessionInfo;
}

/** Fractions of the route where the simulator pulls over to demonstrate stop detection. */
const HALT_AT = [0.22, 0.58];
const HALT_TICKS = 14;
const PROMPT_AFTER_TICKS = 3;

export interface StartOptions {
  type: ActivityType;
  title?: string;
  mode: 'solo' | 'group';
  groupId?: string;
  routeKey?: RouteKey;
  visibility: Visibility;
  simRate: number;
  /** Live mode only: the destination the rider entered. */
  destination?: TripDestination | null;
}

export function createSession(opts: StartOptions): RecordingSession {
  const routeKey = opts.routeKey ?? DEFAULT_ROUTE[opts.type];
  const wps = ROUTES[routeKey];
  const { route, elevation } = densify(wps, 7000 + routeKey.length, 260);
  const cum = cumulativeKm(route);
  const planKm = cum[cum.length - 1] * ROAD_FACTOR[opts.type];
  const hour = new Date().getHours();
  const part = hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening';
  const noun = { motorcycle: 'ride', car: 'drive', cycling: 'ride', running: 'run', walking: 'walk', hiking: 'hike' }[opts.type];
  return {
    id: uid('rec'),
    status: 'recording',
    type: opts.type,
    title: opts.title?.trim() || `${part} ${noun}`,
    mode: opts.mode,
    groupId: opts.groupId,
    routeKey,
    startName: wps[0].name,
    destinationName: wps[wps.length - 1].name,
    hasDestination: !!opts.routeKey,
    visibility: opts.visibility,
    startedAtMs: Date.now(),
    plan: route,
    planElevation: elevation,
    planKm,
    progress: 0,
    elapsedSec: 0,
    movingSec: 0,
    stoppedSec: 0,
    distanceKm: 0,
    currentSpeedKmh: 0,
    maxSpeedKmh: 0,
    gpsAccuracyM: 6,
    simRate: opts.simRate,
    stops: [],
    pendingStop: null,
    activeStopId: null,
    arrived: false,
    haltTicks: 0,
    haltsTriggered: 0,
    tick: 0,
  };
}

/** Advance the simulation by one real second. Pure: returns a new session. */
export function tickSession(s: RecordingSession): RecordingSession {
  if (s.status !== 'recording') return s;
  const dt = s.simRate;
  const tick = s.tick + 1;
  const wobble = Math.sin(tick * 0.9) * 0.5 + Math.sin(tick * 0.37) * 0.5;
  const next: RecordingSession = {
    ...s,
    tick,
    elapsedSec: s.elapsedSec + dt,
    gpsAccuracyM: Math.max(3, Math.round(6 + wobble * 3)),
  };

  if (s.arrived) {
    next.currentSpeedKmh = 0;
    next.stoppedSec = s.stoppedSec + dt;
    return next;
  }

  // Stationary: either a simulated halt or a stop the rider added manually.
  if (s.haltTicks > 0) {
    next.haltTicks = s.haltTicks - 1;
    next.currentSpeedKmh = 0;
    next.stoppedSec = s.stoppedSec + dt;
    if (s.activeStopId) {
      next.stops = s.stops.map((st) => (st.id === s.activeStopId ? { ...st, durationSec: st.durationSec + dt } : st));
    } else if (s.pendingStop) {
      const durationSec = s.pendingStop.durationSec + dt;
      next.pendingStop = { ...s.pendingStop, durationSec, prompt: HALT_TICKS - next.haltTicks >= PROMPT_AFTER_TICKS };
    }
    if (next.haltTicks === 0) {
      // Moving again: an unanswered prompt is kept so the rider can still confirm it.
      next.activeStopId = null;
    }
    return next;
  }

  // Should the simulator pull over now?
  if (s.haltsTriggered < HALT_AT.length && s.progress >= HALT_AT[s.haltsTriggered]) {
    next.haltsTriggered = s.haltsTriggered + 1;
    next.haltTicks = HALT_TICKS;
    next.currentSpeedKmh = 0;
    next.stoppedSec = s.stoppedSec + dt;
    next.pendingStop = {
      coord: pointAtProgress(s.plan, s.progress),
      arrivedSec: s.elapsedSec,
      durationSec: dt,
      distanceKm: s.distanceKm,
      progress: s.progress,
      prompt: false,
    };
    return next;
  }

  // Moving.
  const cruise = CRUISE_KMH[s.type];
  const target = cruise * (0.9 + wobble * 0.12);
  const speed = s.currentSpeedKmh + (target - s.currentSpeedKmh) * 0.45;
  const distanceKm = Math.min(s.planKm, s.distanceKm + (speed * dt) / 3600);
  next.currentSpeedKmh = Math.round(speed * 10) / 10;
  next.maxSpeedKmh = Math.max(s.maxSpeedKmh, next.currentSpeedKmh);
  next.movingSec = s.movingSec + dt;
  next.distanceKm = distanceKm;
  next.progress = s.planKm > 0 ? distanceKm / s.planKm : 1;
  if (next.progress >= 0.999) {
    next.progress = 1;
    next.arrived = true;
    next.currentSpeedKmh = 0;
  }
  return next;
}

export function confirmPendingStop(s: RecordingSession, name: string, category: StopCategory, note?: string): RecordingSession {
  if (!s.pendingStop) return s;
  const stop: SessionStop = {
    id: uid('stop'),
    name: name.trim() || 'Stop',
    category,
    coord: s.pendingStop.coord,
    arrivedSec: s.pendingStop.arrivedSec,
    durationSec: s.pendingStop.durationSec,
    distanceKm: s.pendingStop.distanceKm,
    progress: s.pendingStop.progress,
    source: 'auto',
    note,
  };
  return { ...s, stops: [...s.stops, stop], pendingStop: null, activeStopId: s.haltTicks > 0 ? stop.id : null };
}

export function addManualStop(s: RecordingSession, name: string, category: StopCategory, note?: string): RecordingSession {
  const stop: SessionStop = {
    id: uid('stop'),
    name: name.trim() || 'Stop',
    category,
    coord: pointAtProgress(s.plan, s.progress),
    arrivedSec: s.elapsedSec,
    durationSec: 0,
    distanceKm: s.distanceKm,
    progress: s.progress,
    source: 'manual',
    note,
  };
  return {
    ...s,
    stops: [...s.stops, stop],
    pendingStop: null,
    activeStopId: stop.id,
    haltTicks: Math.max(s.haltTicks, 8),
    currentSpeedKmh: 0,
  };
}

/** Travelled part of the planned route. */
export const sessionTrail = (s: RecordingSession): LatLng[] => (s.live ? s.live.trail : sliceRoute(s.plan, s.progress));
/** Null only for a real recording that has not received its first GPS fix yet. */
export const sessionPosition = (s: RecordingSession): LatLng | null => (s.live ? s.live.position : pointAtProgress(s.plan, s.progress));

const iso = (ms: number) => new Date(ms).toISOString();
const r1 = (n: number) => Math.round(n * 10) / 10;

export interface TrackStop {
  name: string;
  category: StopCategory;
  /** 0..1 along the full track. */
  progress: number;
  arrivedSec: number;
  durationSec: number;
  source: 'auto' | 'manual';
  note?: string;
}

export interface TrackInput {
  id: string;
  user: UserSummary;
  type: ActivityType;
  title: string;
  description?: string;
  startMs: number;
  startName: string;
  endName: string;
  route: LatLng[];
  elevation: number[];
  distanceKm: number;
  elapsedSec: number;
  movingSec: number;
  maxSpeedKmh: number;
  stops: TrackStop[];
  visibility: Visibility;
  groupId?: string;
}

/** Turn a finished track (recorded or simulated) into a full Activity record with segments. */
export function activityFromTrack(t: TrackInput): Activity {
  const n = t.route.length;
  const lastIdx = Math.max(0, n - 1);
  const sorted = [...t.stops].sort((a, b) => a.arrivedSec - b.arrivedSec);
  const stoppedSec = Math.max(0, t.elapsedSec - t.movingSec);

  const stops: ActivityStop[] = sorted.map((st, i) => ({
    id: `${t.id}_stop${i}`,
    name: st.name,
    category: st.category,
    coord: t.route[Math.min(lastIdx, Math.round(st.progress * lastIdx))] ?? t.route[0],
    arrivedAt: iso(t.startMs + st.arrivedSec * 1000),
    departedAt: iso(t.startMs + (st.arrivedSec + st.durationSec) * 1000),
    durationSec: st.durationSec,
    distanceFromStartKm: r1(st.progress * t.distanceKm),
    routeIndex: Math.min(lastIdx, Math.round(st.progress * lastIdx)),
    source: st.source,
    note: st.note,
  }));

  const names = [t.startName, ...stops.map((s) => s.name), t.endName];
  const marks = [
    { progress: 0, departSec: 0 },
    ...sorted.map((s) => ({ progress: s.progress, departSec: s.arrivedSec + s.durationSec, arriveSec: s.arrivedSec })),
  ];
  const segments: ActivitySegment[] = [];
  for (let i = 0; i < marks.length; i++) {
    const from = marks[i];
    const to = i + 1 < marks.length ? (marks[i + 1] as { progress: number; arriveSec: number }) : { progress: 1, arriveSec: t.elapsedSec };
    const km = Math.max(0, (to.progress - from.progress) * t.distanceKm);
    const durationSec = Math.max(1, to.arriveSec - from.departSec);
    segments.push({
      id: `${t.id}_seg${i}`,
      index: i,
      fromName: names[i],
      toName: names[i + 1],
      distanceKm: r1(km),
      durationSec,
      avgSpeedKmh: r1((km / durationSec) * 3600),
      startAt: iso(t.startMs + from.departSec * 1000),
      endAt: iso(t.startMs + to.arriveSec * 1000),
      startRouteIndex: Math.round(from.progress * lastIdx),
      endRouteIndex: Math.round(to.progress * lastIdx),
    });
  }

  let gain = 0;
  let loss = 0;
  for (let i = 1; i < t.elevation.length; i++) {
    const d = t.elevation[i] - t.elevation[i - 1];
    if (d > 0) gain += d;
    else loss -= d;
  }
  const movingAvg = t.movingSec > 0 ? (t.distanceKm / t.movingSec) * 3600 : 0;
  const stopIdx = new Set(stops.map((s) => s.routeIndex));
  const speed = t.route.map((_, i) => (stopIdx.has(i) ? 0 : r1(movingAvg * (0.88 + 0.24 * Math.abs(Math.sin(i * 0.7))))));

  return {
    id: t.id,
    user: t.user,
    type: t.type,
    title: t.title,
    description: t.description,
    startedAt: iso(t.startMs),
    endedAt: iso(t.startMs + t.elapsedSec * 1000),
    startName: t.startName,
    endName: t.endName,
    visibility: t.visibility,
    route: t.route,
    elevation: t.elevation,
    speed,
    stats: {
      distanceKm: r1(t.distanceKm),
      elapsedSec: t.elapsedSec,
      movingSec: t.movingSec,
      stoppedSec,
      avgSpeedKmh: t.elapsedSec > 0 ? r1((t.distanceKm / t.elapsedSec) * 3600) : 0,
      movingAvgSpeedKmh: r1(movingAvg),
      maxSpeedKmh: r1(t.maxSpeedKmh),
      elevationGainM: Math.round(gain),
      elevationLossM: Math.round(loss),
      stopCount: stops.length,
    },
    stops,
    segments,
    media: [],
    groupId: t.groupId,
    likeCount: 0,
    commentCount: 0,
    simulated: true,
  };
}

export function sessionToActivity(s: RecordingSession, user: UserSummary): Activity {
  const route = sessionTrail(s);
  const count = route.length;
  const elevation = s.planElevation.slice(0, count);
  while (elevation.length < count) elevation.push(elevation[elevation.length - 1] ?? 0);
  const p = s.progress || 1;
  return activityFromTrack({
    id: uid('act'),
    user,
    type: s.type,
    title: s.title,
    startMs: s.startedAtMs,
    startName: s.startName,
    endName: s.arrived && s.destinationName ? s.destinationName : s.stops.length ? `Past ${s.stops[s.stops.length - 1].name}` : 'Current location',
    route: route.length > 1 ? route : [s.plan[0], s.plan[0]],
    elevation: elevation.length > 1 ? elevation : [s.planElevation[0] ?? 0, s.planElevation[0] ?? 0],
    distanceKm: s.distanceKm,
    elapsedSec: Math.max(1, s.elapsedSec),
    movingSec: Math.max(1, s.movingSec),
    maxSpeedKmh: s.maxSpeedKmh,
    stops: s.stops.map((st) => ({
      name: st.name,
      category: st.category,
      progress: Math.min(1, st.progress / p),
      arrivedSec: st.arrivedSec,
      durationSec: st.durationSec,
      source: st.source,
      note: st.note,
    })),
    visibility: s.visibility,
    groupId: s.groupId,
  });
}
