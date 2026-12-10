import { encodePolyline, simplifyPath } from '../../../common/geo/geo.js';
import { filterSamples, type FilterOptions } from './filter.js';
import { applyMask, visibilityMask, type PrivacyOptions } from './privacy.js';
import { profileFor } from './profiles.js';
import { buildSplits } from './segments.js';
import { buildSeries, computeStats, type SeriesResult } from './series.js';
import { detectStops } from './stops.js';
import { buildTrack } from './track.js';
import type { DetectedStop, EngineActivityType, EngineSplit, EngineStats, EngineTrack, RawSample, SampleVerdict } from './types.js';

export * from './types.js';
export * from './profiles.js';
export * from './filter.js';
export * from './series.js';
export * from './stops.js';
export * from './segments.js';
export * from './track.js';
export * from './privacy.js';

export interface AnalysisResult {
  verdicts: SampleVerdict[];
  acceptedCount: number;
  series: SeriesResult;
  stats: EngineStats;
  stops: DetectedStop[];
  splits: EngineSplit[];
  track: EngineTrack;
  /** Simplified full route for the owner (encoded polyline, precision 5). Null with fewer than 2 points. */
  routePolyline: string | null;
  /** The same route after privacy trimming. Null when nothing may be shown. */
  publicRoutePolyline: string | null;
  /** First / last active sample time (epoch ms), when any sample was accepted. */
  firstT: number | null;
  lastT: number | null;
}

/** Tolerance of the stored list / preview polyline. */
const ROUTE_SIMPLIFY_M = 8;

export function publicPolyline(track: EngineTrack, privacy: PrivacyOptions): string | null {
  const mask = visibilityMask(track.path, track.distancesM, privacy);
  const visible = applyMask(track.path, mask);
  return visible.length >= 2 ? encodePolyline(visible) : null;
}

/** The whole pipeline for one activity: raw samples in, everything derived out. */
export function analyzeActivity(samples: RawSample[], type: EngineActivityType, privacy: PrivacyOptions, filterOptions: FilterOptions = {}): AnalysisResult {
  const profile = profileFor(type);
  const { verdicts, accepted } = filterSamples(samples, profile, filterOptions);
  const series = buildSeries(accepted, profile);
  const stats = computeStats(series, accepted, profile);
  const stops = detectStops(series.points, profile);
  const splits = profile.splits ? buildSplits(series.points, series.altitudeReliable) : [];
  const track = buildTrack(series.points, series.altitudeReliable);
  const fullPath = series.points.map((p) => ({ latitude: p.lat, longitude: p.lng }));
  const simplified = fullPath.length >= 2 ? simplifyPath(fullPath, ROUTE_SIMPLIFY_M) : [];
  return {
    verdicts,
    acceptedCount: accepted.length,
    series,
    stats,
    stops,
    splits,
    track,
    routePolyline: simplified.length >= 2 ? encodePolyline(simplified) : null,
    publicRoutePolyline: publicPolyline(track, privacy),
    firstT: series.points[0]?.t ?? null,
    lastT: series.points[series.points.length - 1]?.t ?? null,
  };
}
