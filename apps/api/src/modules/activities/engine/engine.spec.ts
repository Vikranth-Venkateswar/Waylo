import { decodePolyline, haversineM } from '../../../common/geo/geo.js';
import {
  analyzeActivity,
  bestEffortSec,
  buildSegments,
  buildSeries,
  buildSplits,
  buildTrack,
  computeStats,
  detectStops,
  elevationChange,
  filterSamples,
  isPlaceHidden,
  maxReliableSpeedKmh,
  PROFILES,
  type RawSample,
  smoothAltitudes,
  visibilityMask,
} from './index.js';

/* ───────────── Synthetic track builder (deterministic) ───────────── */

const T0 = Date.UTC(2026, 0, 10, 6, 0, 0);
const M_PER_DEG_LAT = 111_194.9;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff - 0.5;
  };
}

class Track {
  samples: RawSample[] = [];
  private seq = 0;
  private t = T0;
  private lat = 13.0;
  private lng = 80.0;
  private rand = rng(42);
  constructor(private readonly opts: { acc?: number | null; alt?: number | null; chipSpeed?: boolean } = {}) {}

  /** Travel due north at `speedMps` for `seconds`, one fix per `everySec`. */
  move(speedMps: number, seconds: number, extra: Partial<RawSample> = {}, everySec = 1, climbMps = 0): this {
    for (let s = 0; s < seconds; s += everySec) {
      this.t += everySec * 1000;
      this.lat += (speedMps * everySec) / M_PER_DEG_LAT;
      if (this.opts.alt !== null && this.opts.alt !== undefined) this.opts.alt += climbMps * everySec;
      this.push(speedMps, extra);
    }
    return this;
  }

  /** Stay put for `seconds` with `jitterM` of GPS wander around the true position. */
  stay(seconds: number, jitterM = 3, extra: Partial<RawSample> = {}, everySec = 1): this {
    const baseLat = this.lat;
    const baseLng = this.lng;
    for (let s = 0; s < seconds; s += everySec) {
      this.t += everySec * 1000;
      this.lat = baseLat + (this.rand() * 2 * jitterM) / M_PER_DEG_LAT;
      this.lng = baseLng + (this.rand() * 2 * jitterM) / (M_PER_DEG_LAT * Math.cos((baseLat * Math.PI) / 180));
      this.push(0, extra);
    }
    this.lat = baseLat;
    this.lng = baseLng;
    return this;
  }

  /** Let the clock run with no fixes at all (tunnel, GPS switched off, OS throttling). */
  silence(seconds: number, movedM = 0): this {
    this.t += seconds * 1000;
    this.lat += movedM / M_PER_DEG_LAT;
    return this;
  }

  push(speed: number, extra: Partial<RawSample> = {}): this {
    this.samples.push({
      seq: this.seq++,
      t: this.t,
      lat: this.lat,
      lng: this.lng,
      acc: this.opts.acc === undefined ? 5 : this.opts.acc,
      alt: this.opts.alt ?? null,
      speed: this.opts.chipSpeed === false ? null : speed,
      ...extra,
    });
    return this;
  }

  get position() {
    return { latitude: this.lat, longitude: this.lng };
  }
}

const noPrivacy = { hideEndsM: 0, zones: [] };
const near = (actual: number, expected: number, tolerancePct: number) => {
  expect(Math.abs(actual - expected) / expected).toBeLessThan(tolerancePct / 100);
};

/* ───────────── Sample filter ───────────── */

describe('filterSamples', () => {
  const car = PROFILES.CAR;

  it('accepts a clean track untouched', () => {
    const t = new Track().move(15, 60);
    const r = filterSamples(t.samples, car);
    expect(r.accepted).toHaveLength(60);
    expect(r.verdicts.every((v) => v.accepted)).toBe(true);
  });

  it('rejects invalid coordinates, including the 0,0 "no fix" value', () => {
    const t = new Track().move(15, 5);
    t.samples[1] = { ...t.samples[1]!, lat: 0, lng: 0 };
    t.samples[2] = { ...t.samples[2]!, lat: 123 };
    t.samples[3] = { ...t.samples[3]!, lng: Number.NaN };
    const r = filterSamples(t.samples, car);
    expect(r.verdicts.filter((v) => v.reason === 'invalid_coordinates').map((v) => v.seq)).toEqual([1, 2, 3]);
  });

  it('rejects duplicate sequence numbers and duplicate timestamps', () => {
    const t = new Track().move(15, 5);
    const dupSeq = { ...t.samples[2]! };
    const dupTime = { ...t.samples[4]!, seq: 99 };
    const r = filterSamples([...t.samples, dupSeq, dupTime], car);
    expect(r.verdicts.filter((v) => v.reason === 'duplicate_seq')).toHaveLength(1);
    expect(r.verdicts.find((v) => v.seq === 99)?.reason).toBe('duplicate_timestamp');
    expect(r.accepted).toHaveLength(5);
  });

  it('rejects samples whose clock goes backwards and sorts shuffled uploads by seq', () => {
    const t = new Track().move(15, 6);
    t.samples[3] = { ...t.samples[3]!, t: t.samples[1]!.t - 5000 };
    const shuffled = [t.samples[5]!, t.samples[0]!, t.samples[3]!, t.samples[2]!, t.samples[1]!, t.samples[4]!];
    const r = filterSamples(shuffled, car);
    expect(r.verdicts.map((v) => v.seq)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(r.verdicts[3]).toEqual({ seq: 3, accepted: false, reason: 'out_of_order' });
    expect(r.accepted.map((s) => s.seq)).toEqual([0, 1, 2, 4, 5]);
  });

  it('rejects poor and invalid accuracy, tighter for slow activities', () => {
    const t = new Track().move(2, 4);
    t.samples[1] = { ...t.samples[1]!, acc: 45 };
    t.samples[2] = { ...t.samples[2]!, acc: -1 };
    expect(filterSamples(t.samples, PROFILES.CAR).verdicts.map((v) => v.reason)).toEqual([undefined, undefined, 'invalid_accuracy', undefined]);
    expect(filterSamples(t.samples, PROFILES.RUNNING).verdicts.map((v) => v.reason)).toEqual([undefined, 'poor_accuracy', 'invalid_accuracy', undefined]);
  });

  it('keeps samples without accuracy unless it is required', () => {
    const t = new Track({ acc: null }).move(15, 3);
    expect(filterSamples(t.samples, car).accepted).toHaveLength(3);
    expect(filterSamples(t.samples, car, { requireAccuracy: true }).verdicts.every((v) => v.reason === 'missing_accuracy')).toBe(true);
  });

  it('rejects an impossible jump but not the samples after it', () => {
    const t = new Track().move(15, 20);
    t.samples[10] = { ...t.samples[10]!, lat: t.samples[10]!.lat + 0.02 }; // ~2.2 km in one second
    const r = filterSamples(t.samples, car);
    expect(r.verdicts.filter((v) => !v.accepted)).toEqual([{ seq: 10, accepted: false, reason: 'speed_spike' }]);
  });

  it('uses a per-activity ceiling: 20 m/s is fine in a car and impossible on foot', () => {
    const t = new Track().move(3, 5).move(20, 2).move(3, 5);
    expect(filterSamples(t.samples, PROFILES.CAR).verdicts.every((v) => v.accepted)).toBe(true);
    expect(filterSamples(t.samples, PROFILES.WALKING).verdicts.some((v) => v.reason === 'speed_spike')).toBe(true);
  });

  it('re-anchors when the anchor itself was the bad fix', () => {
    const t = new Track().move(15, 30);
    t.samples[0] = { ...t.samples[0]!, lat: t.samples[0]!.lat - 0.5 }; // first fix is 55 km off
    const r = filterSamples(t.samples, car);
    const rejected = r.verdicts.filter((v) => !v.accepted);
    expect(rejected.length).toBeLessThanOrEqual(2);
    expect(r.accepted.length).toBeGreaterThanOrEqual(28);
  });

  it('does not treat the distance covered during a long signal gap as a spike', () => {
    const t = new Track().move(20, 30).silence(120, 2400).move(20, 30); // tunnel: 2.4 km in 2 min
    expect(filterSamples(t.samples, car).verdicts.every((v) => v.accepted)).toBe(true);
  });

  it('allows a teleport across a pause', () => {
    const t = new Track().move(3, 10);
    t.silence(1).push(0, { paused: true });
    t.silence(600, 5000).push(0, { paused: true });
    t.move(3, 10);
    expect(filterSamples(t.samples, PROFILES.WALKING).verdicts.every((v) => v.accepted)).toBe(true);
  });

  it('handles an empty upload', () => {
    expect(filterSamples([], car)).toEqual({ verdicts: [], accepted: [] });
  });
});

/* ───────────── Distance, time and speed ───────────── */

describe('buildSeries / computeStats', () => {
  it('measures distance, time and speed on a known steady drive', () => {
    const t = new Track().move(20, 600); // 20 m/s for 10 minutes = 12 km
    const a = analyzeActivity(t.samples, 'CAR', noPrivacy);
    near(a.stats.distanceM, 12_000 - 20, 0.5);
    expect(a.stats.elapsedSec).toBe(599);
    expect(a.stats.movingSec).toBeGreaterThanOrEqual(597);
    expect(a.stats.stoppedSec).toBeLessThanOrEqual(2);
    near(a.stats.avgSpeedKmh, 72, 1);
    near(a.stats.movingAvgSpeedKmh, 72, 1);
    near(a.stats.maxSpeedKmh, 72, 1);
  });

  it('adds no distance while the phone lies still, however much the GPS wanders', () => {
    const t = new Track().stay(1800, 4);
    const a = analyzeActivity(t.samples, 'WALKING', noPrivacy);
    expect(a.stats.distanceM).toBeLessThan(15);
    expect(a.stats.movingSec).toBeLessThan(30);
    expect(a.stats.maxSpeedKmh).toBeLessThan(2);
  });

  it('adds no distance from jitter even when the chip reports no speed', () => {
    const t = new Track({ chipSpeed: false }).stay(900, 4);
    const a = analyzeActivity(t.samples, 'RUNNING', noPrivacy);
    expect(a.stats.distanceM).toBeLessThan(15);
    expect(a.stats.movingSec).toBeLessThan(30);
  });

  it('derives speed from position when the chip gives none', () => {
    const t = new Track({ chipSpeed: false }).move(3, 600);
    const a = analyzeActivity(t.samples, 'RUNNING', noPrivacy);
    near(a.stats.distanceM, 1800, 1.5);
    near(a.stats.movingAvgSpeedKmh, 10.8, 3);
    near(a.stats.maxSpeedKmh, 10.8, 5);
  });

  it('separates moving time from stopped time', () => {
    const t = new Track().move(15, 300).stay(240, 3).move(15, 300);
    const a = analyzeActivity(t.samples, 'MOTORCYCLE', noPrivacy);
    near(a.stats.distanceM, 9000, 1);
    near(a.stats.movingSec, 600, 2);
    near(a.stats.stoppedSec, 240, 4);
    expect(a.stats.movingSec + a.stats.stoppedSec).toBe(a.stats.elapsedSec);
    expect(a.stats.movingAvgSpeedKmh).toBeGreaterThan(a.stats.avgSpeedKmh);
  });

  it('excludes paused time and distance entirely', () => {
    const t = new Track().move(3, 300);
    t.silence(1).push(0, { paused: true });
    t.silence(900, 2000).push(0, { paused: true }); // paused for 15 min, carried 2 km
    t.move(3, 300);
    const a = analyzeActivity(t.samples, 'RUNNING', noPrivacy);
    near(a.stats.distanceM, 1800, 1.5);
    near(a.stats.elapsedSec, 600, 1);
    near(a.stats.pausedSec, 900, 1);
    expect(a.stats.stoppedSec).toBeLessThan(10);
    expect(a.stops).toHaveLength(0);
  });

  it('counts a tunnel as moving distance using the fixes on either side', () => {
    const t = new Track().move(20, 60).silence(120, 2400).move(20, 60);
    const a = analyzeActivity(t.samples, 'CAR', noPrivacy);
    near(a.stats.distanceM, 4800, 1.5);
    expect(a.stats.stoppedSec).toBeLessThan(5);
  });

  it('reports the highest sustained speed, ignoring a short spike', () => {
    const t = new Track().move(15, 100).move(30, 20).move(15, 100);
    const s = t.samples.map((x) => ({ ...x }));
    s[50] = { ...s[50]!, speed: 65 }; // a single absurd chip reading (still under the car ceiling)
    const profile = PROFILES.CAR;
    const series = buildSeries(filterSamples(s, profile).accepted, profile);
    near(maxReliableSpeedKmh(series.points, profile), 108, 1);
    expect(computeStats(series, s, profile).maxSpeedKmh).toBeLessThan(110);
  });

  it('returns zeros, not NaN, for empty or single-sample activities', () => {
    const empty = analyzeActivity([], 'WALKING', noPrivacy);
    expect(empty.stats).toMatchObject({ distanceM: 0, elapsedSec: 0, movingSec: 0, avgSpeedKmh: 0, movingAvgSpeedKmh: 0, maxSpeedKmh: 0, elevationGainM: null });
    expect(empty.routePolyline).toBeNull();
    const one = analyzeActivity(new Track().move(1, 1).samples, 'WALKING', noPrivacy);
    expect(one.stats.distanceM).toBe(0);
    expect(one.routePolyline).toBeNull();
  });

  it('survives a recording where every sample is unusable (GPS unavailable)', () => {
    const t = new Track({ acc: 500 }).stay(120, 200);
    const a = analyzeActivity(t.samples, 'WALKING', noPrivacy);
    expect(a.acceptedCount).toBe(0);
    expect(a.stats.distanceM).toBe(0);
    expect(a.verdicts.every((v) => v.reason === 'poor_accuracy')).toBe(true);
  });

  it('drops weak fixes and still measures the journey from the good ones', () => {
    const t = new Track().move(4, 600);
    const noisy = t.samples.map((s, i) => (i % 3 === 0 ? { ...s, acc: 120, lat: s.lat + 0.002 } : s)); // every third fix is 220 m off with a bad accuracy
    const a = analyzeActivity(noisy, 'CYCLING', noPrivacy);
    expect(a.verdicts.filter((v) => v.reason === 'poor_accuracy')).toHaveLength(200);
    near(a.stats.distanceM, 2400, 2);
  });
});

/* ───────────── Elevation and sensors ───────────── */

describe('elevation and sensor data', () => {
  it('reports no elevation at all when the device recorded no altitude', () => {
    const a = analyzeActivity(new Track().move(3, 600).samples, 'HIKING', noPrivacy);
    expect(a.stats.elevationGainM).toBeNull();
    expect(a.stats.elevationLossM).toBeNull();
    expect(a.track.elevationsM).toEqual([]);
    expect(a.splits.every((s) => s.elevationGainM === null)).toBe(true);
  });

  it('measures a steady climb and descent', () => {
    const t = new Track({ alt: 100 }).move(1.5, 1000, {}, 1, 0.2).move(1.5, 500, {}, 1, -0.2); // +200 m then -100 m
    const a = analyzeActivity(t.samples, 'HIKING', noPrivacy);
    near(a.stats.elevationGainM!, 200, 5);
    near(a.stats.elevationLossM!, 100, 8);
    expect(a.track.elevationsM.length).toBe(a.track.path.length);
  });

  it('does not turn altitude noise on flat ground into climbing', () => {
    const r = rng(7);
    const t = new Track({ alt: 50 }).move(3, 1200);
    const noisy = t.samples.map((s) => ({ ...s, alt: 50 + r() * 6 })); // ±3 m noise
    const a = analyzeActivity(noisy, 'RUNNING', noPrivacy);
    expect(a.stats.elevationGainM!).toBeLessThan(6);
  });

  it('ignores altitude that is mostly missing or too inaccurate', () => {
    const t = new Track({ alt: 100 }).move(3, 300, {}, 1, 0.5);
    const sparse = t.samples.map((s, i) => (i % 5 === 0 ? s : { ...s, alt: null }));
    expect(smoothAltitudes(sparse)).toBeNull();
    const vague = t.samples.map((s) => ({ ...s, altAcc: 80 }));
    expect(analyzeActivity(vague, 'HIKING', noPrivacy).stats.elevationGainM).toBeNull();
  });

  it('accumulates gain only past the noise threshold', () => {
    expect(elevationChange([0, 1, 2, 1, 2, 1]).gain).toBe(0);
    expect(elevationChange([0, 5, 10, 4, 12])).toMatchObject({ gain: 18, loss: 6 });
  });

  it('never invents cadence, power or heart rate', () => {
    const a = analyzeActivity(new Track().move(8, 120).samples, 'CYCLING', noPrivacy);
    expect(a.stats).toMatchObject({ avgCadenceRpm: null, avgPowerW: null, avgHeartRateBpm: null });
  });

  it('averages real sensor samples when they exist', () => {
    const t = new Track().move(8, 100, { cadence: 90, power: 200, hr: 150 }).move(8, 100, { cadence: 0, power: 0, hr: 130 });
    const a = analyzeActivity(t.samples, 'CYCLING', noPrivacy);
    expect(a.stats.avgCadenceRpm).toBe(90); // coasting (0 rpm) is not pedalling
    expect(a.stats.avgPowerW).toBe(100); // zero-power coasting counts
    expect(a.stats.avgHeartRateBpm).toBe(140);
  });
});

/* ───────────── Stop detection ───────────── */

describe('detectStops', () => {
  it('does not report a traffic-signal halt as a stop', () => {
    const t = new Track().move(15, 300).stay(90, 3).move(15, 300).stay(150, 3).move(15, 300);
    const a = analyzeActivity(t.samples, 'CAR', noPrivacy);
    expect(a.stops).toHaveLength(0);
    expect(a.stats.stoppedSec).toBeGreaterThan(200); // the time still counts as stopped
  });

  it('reports a real stop with its time, duration and distance from the start', () => {
    const t = new Track().move(15, 600).stay(900, 4).move(15, 600);
    const a = analyzeActivity(t.samples, 'MOTORCYCLE', noPrivacy);
    expect(a.stops).toHaveLength(1);
    const stop = a.stops[0]!;
    near(stop.durationSec, 900, 3);
    near(stop.distanceFromStartM, 9000, 1);
    expect(stop.arrivedAt).toBeGreaterThan(T0 + 590_000);
    expect(stop.arrivedAt).toBeLessThan(T0 + 620_000);
    expect(haversineM({ latitude: stop.lat, longitude: stop.lng }, { latitude: 13 + 9000 / M_PER_DEG_LAT, longitude: 80 })).toBeLessThan(30);
  });

  it('uses a shorter threshold for activities on foot', () => {
    const t = new Track().move(3, 600).stay(100, 2).move(3, 600);
    expect(analyzeActivity(t.samples, 'RUNNING', noPrivacy).stops).toHaveLength(1); // 100 s ≥ 90 s
    expect(analyzeActivity(t.samples, 'HIKING', noPrivacy).stops).toHaveLength(0); // 100 s < 180 s
  });

  it('finds several stops in order', () => {
    const t = new Track().move(20, 600).stay(300, 3).move(20, 900).stay(1200, 3).move(20, 600);
    const a = analyzeActivity(t.samples, 'CAR', noPrivacy);
    expect(a.stops).toHaveLength(2);
    expect(a.stops[0]!.arrivedAt).toBeLessThan(a.stops[1]!.arrivedAt);
    near(a.stops[1]!.durationSec, 1200, 3);
  });

  it('detects a stop from the clock when the phone delivers no fixes while stationary', () => {
    const t = new Track().move(15, 300).silence(900, 6).move(15, 300);
    const a = analyzeActivity(t.samples, 'CAR', noPrivacy);
    expect(a.stops).toHaveLength(1);
    near(a.stops[0]!.durationSec, 900, 2);
  });

  it('ignores idling before setting off and after arriving', () => {
    const t = new Track().stay(400, 3).move(15, 600).stay(400, 3);
    expect(analyzeActivity(t.samples, 'CAR', noPrivacy).stops).toHaveLength(0);
  });

  it('never reports a user pause as a stop', () => {
    const t = new Track().move(15, 300);
    t.silence(1).push(0, { paused: true });
    t.silence(1200).push(0, { paused: true });
    t.move(15, 300);
    expect(analyzeActivity(t.samples, 'CAR', noPrivacy).stops).toHaveLength(0);
  });

  it('does not call slow crawling traffic a stop', () => {
    const t = new Track().move(15, 300).move(1.5, 400).move(15, 300); // 600 m of crawl
    expect(analyzeActivity(t.samples, 'CAR', noPrivacy).stops).toHaveLength(0);
  });

  it('honours an explicit minimum duration', () => {
    const profile = PROFILES.CAR;
    const t = new Track().move(15, 300).stay(100, 3).move(15, 300);
    const series = buildSeries(filterSamples(t.samples, profile).accepted, profile);
    expect(detectStops(series.points, profile)).toHaveLength(0);
    expect(detectStops(series.points, profile, { minStopSec: 60 })).toHaveLength(1);
  });
});

/* ───────────── Segments, splits, best efforts ───────────── */

describe('segments and splits', () => {
  it('builds legs between the start, each stop and the finish', () => {
    const t = new Track().move(20, 600).stay(600, 3).move(10, 600);
    const a = analyzeActivity(t.samples, 'CAR', noPrivacy);
    const stop = a.stops[0]!;
    const segs = buildSegments(a.series.points, [
      { name: 'Start', arrivedAt: a.firstT!, departedAt: a.firstT! },
      { name: 'Tea stall', arrivedAt: stop.arrivedAt, departedAt: stop.departedAt },
      { name: 'Finish', arrivedAt: a.lastT!, departedAt: a.lastT! },
    ]);
    expect(segs.map((s) => `${s.fromName}>${s.toName}`)).toEqual(['Start>Tea stall', 'Tea stall>Finish']);
    near(segs[0]!.distanceM, 12_000, 1);
    near(segs[1]!.distanceM, 6000, 1);
    near(segs[0]!.avgSpeedKmh, 72, 2);
    near(segs[1]!.avgSpeedKmh, 36, 3);
    expect(segs[1]!.startSeq).toBeGreaterThan(segs[0]!.endSeq);
    near(segs[0]!.distanceM + segs[1]!.distanceM, a.stats.distanceM, 0.5);
  });

  it('returns no segments without at least two places', () => {
    const a = analyzeActivity(new Track().move(10, 60).samples, 'CAR', noPrivacy);
    expect(buildSegments(a.series.points, [{ name: 'Start', arrivedAt: a.firstT!, departedAt: a.firstT! }])).toEqual([]);
  });

  it('produces per-kilometre splits with pace for a run', () => {
    const t = new Track().move(4, 250).move(2.5, 400).move(4, 125); // 1 km @ 4:10, 1 km @ 6:40, 0.5 km
    const a = analyzeActivity(t.samples, 'RUNNING', noPrivacy);
    expect(a.splits).toHaveLength(3);
    near(a.splits[0]!.paceSecPerKm, 250, 2);
    near(a.splits[1]!.paceSecPerKm, 400, 2);
    near(a.splits[2]!.distanceM, 500, 3);
    near(a.splits[2]!.paceSecPerKm, 250, 3);
    expect(a.splits[0]!.distanceM).toBe(1000);
  });

  it('produces no splits for motor vehicles', () => {
    expect(analyzeActivity(new Track().move(20, 600).samples, 'CAR', noPrivacy).splits).toEqual([]);
    expect(analyzeActivity(new Track().move(20, 600).samples, 'MOTORCYCLE', noPrivacy).splits).toEqual([]);
  });

  it('carries elevation gain into splits when altitude is real', () => {
    const t = new Track({ alt: 10 }).move(2.5, 800, {}, 1, 0.1);
    const a = analyzeActivity(t.samples, 'RUNNING', noPrivacy);
    near(a.splits[0]!.elevationGainM!, 40, 15);
  });

  it('finds the fastest kilometre anywhere in the activity', () => {
    const t = new Track().move(2.5, 400).move(5, 200).move(2.5, 400);
    const profile = PROFILES.RUNNING;
    const series = buildSeries(filterSamples(t.samples, profile).accepted, profile);
    near(bestEffortSec(series.points, 1000)!, 200, 2);
    expect(bestEffortSec(series.points, 50_000)).toBeNull();
    expect(buildSplits(series.points, false)).toHaveLength(3);
  });
});

/* ───────────── Replay track ───────────── */

describe('buildTrack', () => {
  it('down-samples long recordings to parallel arrays that keep the end points', () => {
    const t = new Track().move(15, 7200);
    const a = analyzeActivity(t.samples, 'CAR', noPrivacy);
    const n = a.track.path.length;
    expect(n).toBeLessThanOrEqual(650);
    expect(n).toBeGreaterThan(100);
    expect(a.track.timeOffsetsSec).toHaveLength(n);
    expect(a.track.speedsKmh).toHaveLength(n);
    expect(a.track.distancesM).toHaveLength(n);
    expect(a.track.seqs[0]).toBe(0);
    expect(a.track.seqs[n - 1]).toBe(7199);
    expect(a.track.timeOffsetsSec[n - 1]).toBe(7199);
    for (let i = 1; i < n; i++) expect(a.track.timeOffsetsSec[i]!).toBeGreaterThan(a.track.timeOffsetsSec[i - 1]!);
  });

  it('keeps short recordings whole', () => {
    const a = analyzeActivity(new Track().move(3, 120).samples, 'WALKING', noPrivacy);
    expect(a.track.path).toHaveLength(120);
  });

  it('shows zero speed during a stop so replay and charts agree with the stats', () => {
    const t = new Track().move(15, 300).stay(600, 3).move(15, 300);
    const a = analyzeActivity(t.samples, 'CAR', noPrivacy);
    const mid = a.track.timeOffsetsSec.findIndex((s) => s > 500 && s < 800);
    expect(mid).toBeGreaterThan(0);
    expect(a.track.speedsKmh[mid]).toBe(0);
    expect(buildTrack([], false).path).toEqual([]);
  });
});

/* ───────────── Privacy trimming ───────────── */

describe('privacy trimming', () => {
  const t = new Track().move(10, 600); // 6 km straight north from 13.0, 80.0
  const start = { latitude: t.samples[0]!.lat, longitude: t.samples[0]!.lng };
  const end = t.position;

  it('gives the owner the full route and others a route with both ends removed', () => {
    const a = analyzeActivity(t.samples, 'CYCLING', { hideEndsM: 500, zones: [] });
    const full = decodePolyline(a.routePolyline!);
    const pub = decodePolyline(a.publicRoutePolyline!);
    expect(haversineM(full[0]!, start)).toBeLessThan(15);
    expect(haversineM(full[full.length - 1]!, end)).toBeLessThan(15);
    for (const p of pub) {
      expect(haversineM(p, start)).toBeGreaterThanOrEqual(495);
      expect(haversineM(p, end)).toBeGreaterThanOrEqual(495);
    }
    expect(pub.length).toBeGreaterThanOrEqual(2);
  });

  it('removes every point inside a privacy zone, wherever it is on the route', () => {
    const zone = { lat: 13 + 3000 / M_PER_DEG_LAT, lng: 80, radiusM: 400 };
    const a = analyzeActivity(t.samples, 'CYCLING', { hideEndsM: 0, zones: [zone] });
    const pub = decodePolyline(a.publicRoutePolyline!);
    for (const p of pub) expect(haversineM(p, { latitude: zone.lat, longitude: zone.lng })).toBeGreaterThan(395);
    expect(pub.length).toBeGreaterThan(2);
  });

  it('hides a route entirely when it is shorter than the hidden ends', () => {
    const short = new Track().move(2, 300); // 600 m
    const a = analyzeActivity(short.samples, 'WALKING', { hideEndsM: 500, zones: [] });
    expect(a.publicRoutePolyline).toBeNull();
    expect(a.routePolyline).not.toBeNull();
  });

  it('hides a route that never leaves a privacy zone', () => {
    const a = analyzeActivity(new Track().move(2, 200).samples, 'WALKING', { hideEndsM: 0, zones: [{ lat: 13, lng: 80, radiusM: 2000 }] });
    expect(a.publicRoutePolyline).toBeNull();
  });

  it('builds a mask aligned with the track arrays and hides places near the ends or in zones', () => {
    const a = analyzeActivity(t.samples, 'CYCLING', noPrivacy);
    const opts = { hideEndsM: 1000, zones: [] };
    const mask = visibilityMask(a.track.path, a.track.distancesM, opts);
    expect(mask).toHaveLength(a.track.path.length);
    expect(mask[0]).toBe(false);
    expect(mask[mask.length - 1]).toBe(false);
    expect(mask[Math.floor(mask.length / 2)]).toBe(true);
    const total = a.stats.distanceM;
    expect(isPlaceHidden({ latitude: 13, longitude: 80, distanceFromStartM: 200 }, total, opts)).toBe(true);
    expect(isPlaceHidden({ latitude: 13.03, longitude: 80, distanceFromStartM: 3000 }, total, opts)).toBe(false);
    expect(isPlaceHidden({ latitude: 13.03, longitude: 80, distanceFromStartM: 3000 }, total, { hideEndsM: 0, zones: [{ lat: 13.03, lng: 80, radiusM: 100 }] })).toBe(true);
  });
});
