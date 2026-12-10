import { haversineM } from '../../../common/geo/geo.js';
import type { RawSample, RejectReason, SampleVerdict, TypeProfile } from './types.js';

export interface FilterOptions {
  /** Reject samples that carry no accuracy value at all. Default false (some devices / imports omit it). */
  requireAccuracy?: boolean;
  /** Override the profile's accuracy ceiling. */
  maxAccuracyM?: number;
  /**
   * After this many consecutive "speed spike" rejections that agree with each
   * other, the filter concludes the anchor was the bad fix (or the device
   * came out of a long signal gap) and re-anchors. Default 3.
   */
  reanchorAfter?: number;
}

export interface FilterResult {
  /** One verdict per input sample, in ascending seq order. */
  verdicts: SampleVerdict[];
  /** Accepted samples in order (paused ones included; later stages skip them). */
  accepted: RawSample[];
}

const validCoord = (lat: number, lng: number) =>
  Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && !(lat === 0 && lng === 0);

/**
 * Decides which samples are trustworthy. Rejected samples are never deleted:
 * the verdict and reason are stored beside the raw sample.
 *
 * Rejects, in this order: invalid coordinates (including the 0,0 "no fix"
 * value), invalid timestamps, duplicate sequence numbers, duplicate or
 * backwards timestamps, invalid / missing / poor accuracy, and physically
 * impossible jumps for the activity type.
 *
 * Stationary jitter is deliberately NOT rejected here (the fixes are valid);
 * `buildSeries` stops it from adding distance.
 */
export function filterSamples(samples: RawSample[], profile: TypeProfile, options: FilterOptions = {}): FilterResult {
  const maxAcc = options.maxAccuracyM ?? profile.maxAccuracyM;
  const reanchorAfter = options.reanchorAfter ?? 3;
  const sorted = [...samples].sort((a, b) => a.seq - b.seq);
  const verdicts: SampleVerdict[] = [];
  const accepted: RawSample[] = [];
  let last: RawSample | undefined;
  let lastSeq: number | undefined;
  let spikes: RawSample[] = [];

  const reject = (s: RawSample, reason: RejectReason) => verdicts.push({ seq: s.seq, accepted: false, reason });
  const accept = (s: RawSample) => {
    verdicts.push({ seq: s.seq, accepted: true });
    accepted.push(s);
    last = s;
    spikes = [];
  };

  for (const s of sorted) {
    if (lastSeq !== undefined && s.seq === lastSeq) {
      reject(s, 'duplicate_seq');
      continue;
    }
    lastSeq = s.seq;
    if (!validCoord(s.lat, s.lng)) {
      reject(s, 'invalid_coordinates');
      continue;
    }
    if (!Number.isFinite(s.t) || s.t <= 0) {
      reject(s, 'invalid_timestamp');
      continue;
    }
    if (last) {
      if (s.t === last.t) {
        reject(s, 'duplicate_timestamp');
        continue;
      }
      if (s.t < last.t) {
        reject(s, 'out_of_order');
        continue;
      }
    }
    if (s.acc !== null && s.acc !== undefined) {
      if (!Number.isFinite(s.acc) || s.acc < 0) {
        reject(s, 'invalid_accuracy');
        continue;
      }
      if (s.acc > maxAcc) {
        reject(s, 'poor_accuracy');
        continue;
      }
    } else if (options.requireAccuracy) {
      reject(s, 'missing_accuracy');
      continue;
    }

    // A pause legitimately teleports the user (they may have been carried, or resumed elsewhere).
    if (last && !s.paused && !last.paused) {
      const dt = (s.t - last.t) / 1000;
      // Give the benefit of both accuracy radii before calling a jump impossible.
      const slack = (s.acc ?? 0) + (last.acc ?? 0);
      const implied = Math.max(0, haversineM({ latitude: last.lat, longitude: last.lng }, { latitude: s.lat, longitude: s.lng }) - slack) / dt;
      if (implied > profile.maxSpeedMps) {
        // Re-anchor when several rejected fixes in a row are consistent with one another:
        // then it was the anchor that was wrong, not these.
        const prev = spikes[spikes.length - 1];
        const consistent =
          prev !== undefined &&
          haversineM({ latitude: prev.lat, longitude: prev.lng }, { latitude: s.lat, longitude: s.lng }) / Math.max(0.001, (s.t - prev.t) / 1000) <= profile.maxSpeedMps;
        if (prev !== undefined && !consistent) spikes = [];
        spikes.push(s);
        if (spikes.length >= reanchorAfter) {
          accept(s);
          continue;
        }
        reject(s, 'speed_spike');
        continue;
      }
    }
    accept(s);
  }
  return { verdicts, accepted };
}
