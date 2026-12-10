import type {
  Activity,
  ActivityPreview,
  ActivitySegment,
  ActivityStop,
  ActivityType,
  LatLng,
  Media,
  StopCategory,
  UserSummary,
  Visibility,
} from '../../types/models';
import { downsample, haversineKm, mulberry32 } from '../../utils/geo';
import type { Waypoint } from './geoData';

export interface StopSpec {
  /** Index of the waypoint where the stop happens. */
  at: number;
  name: string;
  category: StopCategory;
  minutes: number;
  note?: string;
  source?: 'auto' | 'manual';
}

export interface ActivitySpec {
  id: string;
  user: UserSummary;
  type: ActivityType;
  title: string;
  description?: string;
  /** Epoch ms of the start. */
  startMs: number;
  waypoints: Waypoint[];
  /** Typical moving speed in km/h. */
  cruiseKmh: number;
  stops?: StopSpec[];
  visibility?: Visibility;
  media?: Media[];
  groupId?: string;
  likeCount?: number;
  commentCount?: number;
  seed?: number;
}

/** Roads are longer than straight lines between towns; scale geometry to a realistic distance. */
const ROAD_FACTOR: Record<ActivityType, number> = {
  motorcycle: 1.16,
  car: 1.16,
  cycling: 1.1,
  running: 1.06,
  walking: 1.06,
  hiking: 1.25,
};

export interface DensifiedRoute {
  route: LatLng[];
  elevation: number[];
  /** Route index of each input waypoint. */
  waypointIndex: number[];
}

/** Turn sparse waypoints into a smooth, organic-looking polyline. */
export function densify(waypoints: Waypoint[], seed: number, targetPoints = 220): DensifiedRoute {
  const rnd = mulberry32(seed);
  const legKm: number[] = [];
  let total = 0;
  for (let i = 1; i < waypoints.length; i++) {
    const d = haversineKm(
      { latitude: waypoints[i - 1].lat, longitude: waypoints[i - 1].lng },
      { latitude: waypoints[i].lat, longitude: waypoints[i].lng },
    );
    legKm.push(d);
    total += d;
  }
  const route: LatLng[] = [];
  const elevation: number[] = [];
  const waypointIndex: number[] = [0];
  route.push({ latitude: waypoints[0].lat, longitude: waypoints[0].lng });
  elevation.push(waypoints[0].ele);

  for (let i = 1; i < waypoints.length; i++) {
    const a = waypoints[i - 1];
    const b = waypoints[i];
    const n = Math.max(3, Math.round((legKm[i - 1] / (total || 1)) * targetPoints));
    const dLat = b.lat - a.lat;
    const dLng = b.lng - a.lng;
    // Perpendicular wobble so legs are not ruler-straight.
    const amp = 0.035 * (0.5 + rnd());
    const waves = 1 + Math.floor(rnd() * 3);
    const phase = rnd() * Math.PI;
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const envelope = Math.sin(Math.PI * t);
      const w = Math.sin(t * Math.PI * waves + phase) * amp * envelope;
      route.push({
        latitude: a.lat + dLat * t + -dLng * w,
        longitude: a.lng + dLng * t + dLat * w,
      });
      const climb = a.ele + (b.ele - a.ele) * (t * t * (3 - 2 * t));
      const rough = Math.abs(b.ele - a.ele) > 200 ? 14 : 5;
      elevation.push(Math.max(0, Math.round(climb + (rnd() - 0.5) * rough * envelope)));
    }
    waypointIndex.push(route.length - 1);
  }
  return { route, elevation, waypointIndex };
}

const iso = (ms: number) => new Date(ms).toISOString();
const round1 = (n: number) => Math.round(n * 10) / 10;

export function buildActivity(spec: ActivitySpec): Activity {
  const seed = spec.seed ?? hashString(spec.id);
  const rnd = mulberry32(seed + 17);
  const pointBudget = spec.type === 'motorcycle' || spec.type === 'car' ? 240 : 140;
  const { route, elevation, waypointIndex } = densify(spec.waypoints, seed, pointBudget);
  const factor = ROAD_FACTOR[spec.type];

  // Scaled cumulative distance per route point.
  const cum: number[] = [0];
  for (let i = 1; i < route.length; i++) cum.push(cum[i - 1] + haversineKm(route[i - 1], route[i]) * factor);
  const totalKm = cum[cum.length - 1];

  const stopSpecs = [...(spec.stops ?? [])].sort((a, b) => a.at - b.at);
  // Break points: start, each stop, destination.
  const breaks = [0, ...stopSpecs.map((s) => waypointIndex[s.at]), route.length - 1];
  const names = [spec.waypoints[0].name, ...stopSpecs.map((s) => s.name), spec.waypoints[spec.waypoints.length - 1].name];

  const segments: ActivitySegment[] = [];
  const stops: ActivityStop[] = [];
  const speed: number[] = new Array(route.length).fill(0);
  let clock = spec.startMs;
  let movingSec = 0;
  let stoppedSec = 0;
  let maxSpeed = 0;

  for (let s = 0; s < breaks.length - 1; s++) {
    const from = breaks[s];
    const to = breaks[s + 1];
    const km = cum[to] - cum[from];
    // Hill legs are slower; each leg varies a little.
    const climb = Math.max(0, elevation[to] - elevation[from]);
    const hillPenalty = Math.min(0.45, climb / 4000);
    const legSpeed = spec.cruiseKmh * (0.9 + rnd() * 0.18) * (1 - hillPenalty);
    const durationSec = Math.max(60, Math.round((km / legSpeed) * 3600));
    const startAt = clock;
    clock += durationSec * 1000;
    movingSec += durationSec;
    segments.push({
      id: `${spec.id}_seg${s}`,
      index: s,
      fromName: names[s],
      toName: names[s + 1],
      distanceKm: round1(km),
      durationSec,
      avgSpeedKmh: round1((km / durationSec) * 3600),
      startAt: iso(startAt),
      endAt: iso(clock),
      startRouteIndex: from,
      endRouteIndex: to,
    });
    for (let i = from; i <= to; i++) {
      const t = to === from ? 0 : (i - from) / (to - from);
      const ramp = Math.min(1, t * 8, (1 - t) * 8);
      const v = legSpeed * (0.35 + 0.65 * ramp) * (0.9 + rnd() * 0.24);
      speed[i] = round1(v);
      if (v > maxSpeed) maxSpeed = v;
    }
    if (s < stopSpecs.length) {
      const st = stopSpecs[s];
      const dur = st.minutes * 60;
      stops.push({
        id: `${spec.id}_stop${s}`,
        name: st.name,
        category: st.category,
        coord: route[to],
        arrivedAt: iso(clock),
        departedAt: iso(clock + dur * 1000),
        durationSec: dur,
        distanceFromStartKm: round1(cum[to]),
        routeIndex: to,
        source: st.source ?? 'auto',
        note: st.note,
      });
      speed[to] = 0;
      clock += dur * 1000;
      stoppedSec += dur;
    }
  }

  let gain = 0;
  let loss = 0;
  for (let i = 1; i < elevation.length; i++) {
    const d = elevation[i] - elevation[i - 1];
    if (d > 0) gain += d;
    else loss -= d;
  }

  const elapsedSec = movingSec + stoppedSec;
  return {
    id: spec.id,
    user: spec.user,
    type: spec.type,
    title: spec.title,
    description: spec.description,
    startedAt: iso(spec.startMs),
    endedAt: iso(clock),
    startName: spec.waypoints[0].name,
    endName: spec.waypoints[spec.waypoints.length - 1].name,
    visibility: spec.visibility ?? 'public',
    route,
    elevation,
    speed,
    stats: {
      distanceKm: round1(totalKm),
      elapsedSec,
      movingSec,
      stoppedSec,
      avgSpeedKmh: round1((totalKm / elapsedSec) * 3600),
      movingAvgSpeedKmh: round1((totalKm / movingSec) * 3600),
      maxSpeedKmh: round1(maxSpeed),
      elevationGainM: Math.round(gain),
      elevationLossM: Math.round(loss),
      stopCount: stops.length,
    },
    stops,
    segments,
    media: spec.media ?? [],
    groupId: spec.groupId,
    likeCount: spec.likeCount ?? 0,
    commentCount: spec.commentCount ?? 0,
    simulated: true,
  };
}

export function toPreview(a: Activity): ActivityPreview {
  return {
    id: a.id,
    type: a.type,
    title: a.title,
    startName: a.startName,
    endName: a.endName,
    distanceKm: a.stats.distanceKm,
    elapsedSec: a.stats.elapsedSec,
    movingSec: a.stats.movingSec,
    avgSpeedKmh: a.stats.movingAvgSpeedKmh,
    elevationGainM: a.stats.elevationGainM,
    stopCount: a.stats.stopCount,
    routePreview: downsample(a.route, 48),
    simulated: a.simulated,
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
