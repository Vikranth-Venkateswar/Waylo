import { describe, expect, it } from 'vitest';
import { createFilterState, filterSample } from '../filter';
import { applyFix, createLiveStats, deriveStats, elapsedSec, type LiveStats } from '../liveStats';
import { PROFILES, type TrackingProfile } from '../profiles';
import type { LocationFix, RawSample } from '../types';
import { T0, north, standing, straight } from './helpers';

function feed(fixes: LocationFix[], profile: TrackingProfile, stats: LiveStats = createLiveStats()) {
  let filter = createFilterState();
  fixes.forEach((f, i) => {
    const sample = { ...f, seq: i } as RawSample;
    const r = filterSample(filter, sample, profile);
    filter = r.state;
    stats = applyFix(stats, sample, r.result, profile);
  });
  return stats;
}

describe('live stats', () => {
  it('computes distance, moving / stopped time and average speeds', () => {
    const p = PROFILES.cycling;
    const ride = straight(8, 300, { dt: 2 });
    const stop = standing(120, { startLat: ride[ride.length - 1].lat, startT: T0 + 302_000, dt: 2 });
    const stats = feed([...ride, ...stop], p);
    const end = T0 + 422_000;
    const d = deriveStats(stats, { startedAt: T0, pauses: [] }, end, p);
    expect(d.distanceKm).toBeCloseTo(2.4, 1);
    expect(d.elapsedSec).toBe(422);
    expect(d.movingSec).toBeGreaterThanOrEqual(296);
    expect(d.movingSec).toBeLessThanOrEqual(302);
    expect(d.stoppedSec).toBe(d.elapsedSec - d.movingSec);
    expect(d.movingAvgSpeedKmh).toBeCloseTo(28.8, 0);
    expect(d.avgSpeedKmh).toBeLessThan(d.movingAvgSpeedKmh);
    expect(d.currentSpeedKmh).toBe(0);
    expect(d.paceSecPerKm).toBeNull();
  });

  it('excludes paused time from elapsed time', () => {
    const a = { startedAt: T0, pauses: [[T0 + 60_000, T0 + 180_000]] as [number, number?][] };
    expect(elapsedSec(a, T0 + 300_000)).toBe(180);
    // An open pause keeps the clock stopped.
    expect(elapsedSec({ startedAt: T0, pauses: [[T0 + 60_000]] }, T0 + 500_000)).toBe(60);
    expect(elapsedSec({ pauses: [] }, T0)).toBe(0);
  });

  it('reports max speed only when it is sustained over consecutive accurate fixes', () => {
    const p = PROFILES.car;
    const fixes = straight(20, 60, { dt: 2 });
    // One fix claims 60 m/s: not sustained, must not become the max.
    fixes[15] = { ...fixes[15], speed: 60 };
    const stats = feed(fixes, p);
    expect(stats.maxSpeedMps).toBeCloseTo(20, 5);
  });

  it('ignores speeds from inaccurate fixes for the max', () => {
    const p = PROFILES.car;
    const slow = straight(10, 20, { dt: 2 });
    const fast = straight(30, 20, { dt: 2, acc: 40, startLat: slow[slow.length - 1].lat, startT: T0 + 22_000 });
    const stats = feed([...slow, ...fast], p);
    expect(stats.maxSpeedMps).toBeCloseTo(10, 5);
  });

  it('accumulates elevation gain only from fixes with usable vertical accuracy', () => {
    const p = PROFILES.hiking;
    const climb = straight(1.2, 200, { dt: 2 }).map((f, i) => ({ ...f, alt: 100 + i, altAcc: 4 }));
    const stats = feed(climb, p);
    expect(stats.hasElevation).toBe(true);
    expect(stats.elevationGainM).toBeGreaterThan(95);
    expect(stats.elevationGainM).toBeLessThanOrEqual(100);
    expect(stats.elevationLossM).toBe(0);
  });

  it('never invents elevation when altitude accuracy is missing or poor', () => {
    const p = PROFILES.hiking;
    const noAcc = straight(1.2, 100, { dt: 2 }).map((f, i) => ({ ...f, alt: 100 + i * 3 }));
    const poor = straight(1.2, 100, { dt: 2 }).map((f, i) => ({ ...f, alt: 100 + i * 3, altAcc: 60 }));
    for (const fixes of [noAcc, poor]) {
      const stats = feed(fixes, p);
      expect(stats.hasElevation).toBe(false);
      expect(stats.elevationGainM).toBe(0);
    }
  });

  it('ignores altitude jitter below the hysteresis', () => {
    const p = PROFILES.walking;
    const flat = straight(1.4, 200, { dt: 2 }).map((f, i) => ({ ...f, alt: 50 + (i % 2 ? 1 : -1), altAcc: 3 }));
    const stats = feed(flat, p);
    expect(stats.elevationGainM).toBe(0);
    expect(stats.elevationLossM).toBe(0);
  });

  it('gives a pace for running and none for vehicles', () => {
    const run = feed(straight(3, 60), PROFILES.running);
    const d = deriveStats(run, { startedAt: T0, pauses: [] }, T0 + 60_000, PROFILES.running);
    expect(d.paceSecPerKm).toBeCloseTo(333.3, 0);
    const ride = feed(straight(20, 60, { dt: 2 }), PROFILES.motorcycle);
    expect(deriveStats(ride, { startedAt: T0, pauses: [] }, T0 + 60_000, PROFILES.motorcycle).paceSecPerKm).toBeNull();
  });

  it('keeps the trail to accepted positions and tracks rejected fixes', () => {
    const fixes = straight(15, 20, { dt: 2 });
    fixes.push({ t: T0 + 22_000, lat: north(13.05, 99_000), lng: 80.25, acc: 5 });
    fixes.push({ t: T0 + 24_000, lat: 13.06, lng: 80.25, acc: 400 });
    const stats = feed(fixes, PROFILES.motorcycle);
    expect(stats.rejected).toBe(2);
    expect(stats.trail.length).toBe(11);
    expect(stats.accuracyM).toBe(400); // the chip shows the latest reported accuracy, even for a rejected fix
  });
});
