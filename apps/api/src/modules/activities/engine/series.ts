import { haversineM } from '../../../common/geo/geo.js';
import type { EngineStats, RawSample, SeriesPoint, TypeProfile } from './types.js';

/** Intervals longer than this are treated as a signal gap: only derived speed is trusted across them. */
const GAP_SEC = 30;
/** Window for speed derived from position when the chip reports none. */
const DERIVED_SPEED_WINDOW_SEC = 20;
/** Accuracy radius assumed for a fix that reports none. */
const ASSUMED_ACCURACY_M = 6;
/** A fix must be this many accuracy radii from the last counted position before it adds distance. */
const JITTER_FACTOR = 2.5;
/** Altitude is used only when at least this share of samples carries a usable value. */
const MIN_ALTITUDE_COVERAGE = 0.6;
const MIN_ALTITUDE_SAMPLES = 10;
const MAX_ALTITUDE_ACCURACY_M = 30;
/** Half-width of the altitude moving average, in samples. */
const ALTITUDE_SMOOTH_HALF = 4;
/** Altitude must change by this much from the last turning point to count (GPS altitude noise floor). */
export const ELEVATION_NOISE_M = 3;

export interface SeriesResult {
  points: SeriesPoint[];
  pausedSec: number;
  altitudeReliable: boolean;
  elevationGainM: number | null;
  elevationLossM: number | null;
}

const usableAlt = (s: RawSample) =>
  s.alt !== null && s.alt !== undefined && Number.isFinite(s.alt) && (s.altAcc === null || s.altAcc === undefined || (s.altAcc > 0 && s.altAcc <= MAX_ALTITUDE_ACCURACY_M));

/** Smoothed altitude per sample, or null when the recording has no reliable altitude. */
export function smoothAltitudes(samples: RawSample[]): number[] | null {
  const usable = samples.filter(usableAlt).length;
  if (usable < MIN_ALTITUDE_SAMPLES || usable / samples.length < MIN_ALTITUDE_COVERAGE) return null;
  // Fill holes by carrying the nearest known value, then smooth.
  const filled: number[] = new Array(samples.length);
  let lastKnown: number | undefined;
  for (let i = 0; i < samples.length; i++) {
    if (usableAlt(samples[i]!)) lastKnown = samples[i]!.alt!;
    filled[i] = lastKnown ?? NaN;
  }
  let next: number | undefined;
  for (let i = samples.length - 1; i >= 0; i--) {
    if (!Number.isNaN(filled[i]!)) next = filled[i]!;
    else filled[i] = next ?? 0;
  }
  const out: number[] = new Array(samples.length);
  for (let i = 0; i < filled.length; i++) {
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, i - ALTITUDE_SMOOTH_HALF); j <= Math.min(filled.length - 1, i + ALTITUDE_SMOOTH_HALF); j++) {
      sum += filled[j]!;
      n++;
    }
    out[i] = sum / n;
  }
  return out;
}

/** Cumulative gain per index plus totals, ignoring changes below the noise threshold. */
export function elevationChange(alts: number[], noiseM = ELEVATION_NOISE_M): { gain: number; loss: number; cumGain: number[] } {
  let gain = 0;
  let loss = 0;
  const cumGain: number[] = new Array(alts.length);
  let ref = alts[0] ?? 0;
  for (let i = 0; i < alts.length; i++) {
    const d = alts[i]! - ref;
    if (d >= noiseM) {
      gain += d;
      ref = alts[i]!;
    } else if (d <= -noiseM) {
      loss -= d;
      ref = alts[i]!;
    }
    cumGain[i] = gain;
  }
  return { gain, loss, cumGain };
}

/**
 * Walks the accepted samples once and derives, per sample: cumulative
 * distance, speed, moving / stopped state and cumulative times.
 *
 * - Distance uses an anchor: a new fix only adds distance once it is further
 *   from the last counted position than the jitter floor (the larger of the
 *   profile's `minMoveM` and 2.5 × the mean accuracy radius, capped at 40 m). A
 *   phone lying still therefore adds nothing, however long it "wanders".
 * - Moving / stopped uses hysteresis between `movingExitMps` and `movingEnterMps`.
 * - Any interval touching a `paused` sample is excluded from distance and from
 *   moving / stopped time and counted as paused time instead.
 */
export function buildSeries(accepted: RawSample[], profile: TypeProfile): SeriesResult {
  const active = accepted.filter((s) => !s.paused);
  const alts = active.length ? smoothAltitudes(active) : null;
  const elev = alts ? elevationChange(alts) : null;

  const points: SeriesPoint[] = [];
  let pausedSec = 0;
  let distM = 0;
  let movingSec = 0;
  let activeSec = 0;
  let moving = false;
  let anchor: RawSample | undefined;
  let prev: RawSample | undefined; // previous sample of any kind
  let prevActive: RawSample | undefined; // previous non-paused sample in the current run
  let ai = 0; // index into `active`
  let windowStart = 0; // index into `points` for the derived-speed window

  // The stretch between the last counted position and the final fix of a run is real
  // travel when the user was still moving: credit it instead of silently dropping it.
  const closeRun = () => {
    const lastPoint = points[points.length - 1];
    if (!moving || !anchor || !prevActive || !lastPoint || anchor === prevActive) return;
    const tail = haversineM({ latitude: anchor.lat, longitude: anchor.lng }, { latitude: prevActive.lat, longitude: prevActive.lng });
    distM += tail;
    lastPoint.distM = distM;
    anchor = prevActive;
  };

  for (const s of accepted) {
    if (s.paused) {
      closeRun();
      if (prev) pausedSec += (s.t - prev.t) / 1000;
      prev = s;
      prevActive = undefined;
      continue;
    }
    const resumed = prev !== undefined && prev.paused === true;
    if (resumed && prev) pausedSec += (s.t - prev.t) / 1000;

    let speedMps = 0;
    if (!prevActive) {
      // First sample of a run: nothing to measure yet.
      anchor = s;
      moving = false;
      windowStart = points.length;
    } else {
      const dt = (s.t - prevActive.t) / 1000;
      const d = haversineM({ latitude: anchor!.lat, longitude: anchor!.lng }, { latitude: s.lat, longitude: s.lng });
      const floor = Math.min(40, Math.max(profile.minMoveM, (JITTER_FACTOR * ((anchor!.acc ?? ASSUMED_ACCURACY_M) + (s.acc ?? ASSUMED_ACCURACY_M))) / 2));
      if (d >= floor) {
        distM += d;
        anchor = s;
      }
      // Speed derived from counted distance over a short window (immune to jitter).
      while (windowStart < points.length - 1 && s.t - points[windowStart]!.t > DERIVED_SPEED_WINDOW_SEC * 1000) windowStart++;
      const w = points[windowStart]!;
      // Zero unless distance was really counted in the window; then the straight-line speed across it.
      const derived =
        s.t > w.t && distM > w.distM ? haversineM({ latitude: w.lat, longitude: w.lng }, { latitude: s.lat, longitude: s.lng }) / ((s.t - w.t) / 1000) : 0;
      const chip = s.speed !== null && s.speed !== undefined && Number.isFinite(s.speed) && s.speed >= 0 ? s.speed : undefined;
      // Across a signal gap the chip's instantaneous speed says nothing about the interval.
      speedMps = Math.min(profile.maxSpeedMps, dt > GAP_SEC || chip === undefined ? derived : chip);
      if (speedMps >= profile.movingEnterMps) moving = true;
      else if (speedMps <= profile.movingExitMps) moving = false;
      activeSec += dt;
      if (moving) movingSec += dt;
    }

    points.push({
      seq: s.seq,
      t: s.t,
      lat: s.lat,
      lng: s.lng,
      distM,
      speedKmh: moving ? speedMps * 3.6 : 0,
      moving,
      movingSec,
      activeSec,
      altM: alts ? alts[ai]! : null,
      gainM: elev ? elev.cumGain[ai]! : 0,
      resumed,
    });
    ai++;
    prev = s;
    prevActive = s;
  }
  closeRun();

  return {
    points,
    pausedSec,
    altitudeReliable: alts !== null,
    elevationGainM: elev ? elev.gain : null,
    elevationLossM: elev ? elev.loss : null,
  };
}

const median = (values: number[]) => {
  const v = [...values].sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2;
};

/**
 * Highest speed that was sustained: the maximum of a 5-sample rolling median.
 * A single spike (or two) can never set the record; three or more agreeing
 * samples are needed.
 */
export function maxReliableSpeedKmh(points: SeriesPoint[], profile: TypeProfile): number {
  const speeds = points.map((p) => p.speedKmh);
  if (speeds.length < 3) return 0;
  const win = Math.min(5, speeds.length);
  let max = 0;
  for (let i = 0; i + win <= speeds.length; i++) max = Math.max(max, median(speeds.slice(i, i + win)));
  return Math.min(max, profile.maxSpeedMps * 3.6);
}

const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

export function computeStats(series: SeriesResult, accepted: RawSample[], profile: TypeProfile): EngineStats {
  const last = series.points[series.points.length - 1];
  const distanceM = last?.distM ?? 0;
  const elapsedSec = Math.round(last?.activeSec ?? 0);
  const movingSec = Math.min(elapsedSec, Math.round(last?.movingSec ?? 0));
  const active = accepted.filter((s) => !s.paused);
  const num = (v: number | null | undefined): v is number => v !== null && v !== undefined && Number.isFinite(v);
  return {
    distanceM,
    elapsedSec,
    movingSec,
    stoppedSec: elapsedSec - movingSec,
    pausedSec: Math.round(series.pausedSec),
    avgSpeedKmh: elapsedSec > 0 ? (distanceM / elapsedSec) * 3.6 : 0,
    movingAvgSpeedKmh: movingSec > 0 ? (distanceM / movingSec) * 3.6 : 0,
    maxSpeedKmh: maxReliableSpeedKmh(series.points, profile),
    elevationGainM: series.elevationGainM,
    elevationLossM: series.elevationLossM,
    // Sensor averages exist only when real sensor samples were recorded.
    avgCadenceRpm: mean(active.map((s) => s.cadence).filter((v): v is number => num(v) && v > 0)),
    avgPowerW: mean(active.map((s) => s.power).filter((v): v is number => num(v) && v >= 0)),
    avgHeartRateBpm: mean(active.map((s) => s.hr).filter((v): v is number => num(v) && v > 0)),
  };
}
