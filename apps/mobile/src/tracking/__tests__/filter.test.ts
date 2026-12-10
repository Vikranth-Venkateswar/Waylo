import { describe, expect, it } from 'vitest';
import { createFilterState, filterSample, type FilterResult, type FilterState } from '../filter';
import { PROFILES } from '../profiles';
import type { LocationFix, RawSample } from '../types';
import { T0, north, standing, straight } from './helpers';

const p = PROFILES.motorcycle;

function run(fixes: LocationFix[], profile = p, initial: FilterState = createFilterState()) {
  let state = initial;
  const results: FilterResult[] = [];
  fixes.forEach((f, i) => {
    const r = filterSample(state, { ...f, seq: i } as RawSample, profile);
    state = r.state;
    results.push(r.result);
  });
  const distance = results.reduce((d, r) => d + (r.ok ? r.deltaM : 0), 0);
  const moving = results.reduce((d, r) => d + (r.ok ? r.movingSec : 0), 0);
  return { state, results, distance, moving };
}

describe('filterSample', () => {
  it('rejects fixes with poor accuracy', () => {
    const { results } = run([{ t: T0, lat: 13, lng: 80, acc: 5 }, { t: T0 + 1000, lat: 13.0001, lng: 80, acc: 120 }]);
    expect(results[1]).toEqual({ ok: false, reason: 'accuracy' });
  });

  it('rejects invalid coordinates and the 0,0 null island fix', () => {
    const { results } = run([{ t: T0, lat: 0, lng: 0 }, { t: T0, lat: 95, lng: 10 }, { t: T0, lat: Number.NaN, lng: 10 }]);
    expect(results.every((r) => !r.ok && r.reason === 'invalid')).toBe(true);
  });

  it('rejects duplicate and out-of-order timestamps', () => {
    const { results } = run([
      { t: T0, lat: 13, lng: 80, acc: 5 },
      { t: T0 + 2000, lat: 13.0002, lng: 80, acc: 5, speed: 11 },
      { t: T0 + 2000, lat: 13.0002, lng: 80, acc: 5, speed: 11 },
      { t: T0 + 1000, lat: 13.0001, lng: 80, acc: 5, speed: 11 },
    ]);
    expect(results[2]).toEqual({ ok: false, reason: 'duplicate' });
    expect(results[3]).toEqual({ ok: false, reason: 'outOfOrder' });
  });

  it('measures a straight ride within 1%', () => {
    const { distance, moving } = run(straight(20, 600, { dt: 2 }));
    expect(distance).toBeGreaterThan(20 * 600 * 0.99);
    expect(distance).toBeLessThan(20 * 600 * 1.01);
    expect(moving).toBeGreaterThan(590);
    expect(moving).toBeLessThanOrEqual(600);
  });

  it('credits full moving time to a runner whose steps are inside the noise radius', () => {
    // 3 m/s with 10 m accuracy: single fixes are closer together than the 5 m noise floor.
    const { distance, moving } = run(straight(3, 300, { acc: 10 }), PROFILES.running);
    expect(distance).toBeGreaterThan(3 * 300 * 0.97);
    expect(moving).toBeGreaterThan(290);
  });

  it('rejects a single GPS spike and keeps the distance honest', () => {
    const fixes = straight(15, 60, { dt: 2 });
    fixes[10] = { ...fixes[10], lat: north(fixes[10].lat, 5000) }; // 5 km jump in 2 s
    const { results, distance } = run(fixes);
    expect(results[10]).toEqual({ ok: false, reason: 'spike' });
    expect(distance).toBeGreaterThan(15 * 60 * 0.97);
    expect(distance).toBeLessThan(15 * 60 * 1.03);
  });

  it('accepts a persistent relocation (tunnel exit) without crediting the jump', () => {
    const before = straight(15, 20, { dt: 2 });
    const after = straight(15, 20, { dt: 2, startLat: north(13.05, 50_000), startT: T0 + 22_000 });
    const { results, distance } = run([...before, ...after]);
    const gapIndex = results.findIndex((r) => r.ok && r.gap);
    expect(gapIndex).toBe(before.length + 2);
    expect(distance).toBeLessThan(15 * 40 * 1.05);
  });

  it('suppresses drift while standing still', () => {
    const { distance, moving, results } = run(standing(600, { jitterM: 4, acc: 12 }));
    expect(distance).toBe(0);
    expect(moving).toBe(0);
    expect(results.every((r) => r.ok && r.kind === 'stationary')).toBe(true);
  });

  it('does not count the standstill as movement when the rider sets off again', () => {
    const stop = standing(300);
    const go = straight(15, 60, { dt: 2, startT: T0 + 301_000 });
    const { moving, distance } = run([...stop, ...go]);
    expect(moving).toBeLessThan(65);
    expect(distance).toBeGreaterThan(15 * 60 * 0.95);
  });

  it('ignores fixes recorded while paused', () => {
    const { results } = run([{ t: T0, lat: 13, lng: 80 }].map((f) => ({ ...f, paused: true }) as LocationFix));
    expect(results[0]).toEqual({ ok: false, reason: 'paused' });
  });

  it('derives speed when the device reports none', () => {
    const { results } = run(straight(10, 20, { dt: 2, withSpeed: false }), PROFILES.cycling);
    const lastOk = results[results.length - 1];
    expect(lastOk.ok && lastOk.kind).toBe('moving');
    expect(lastOk.ok && lastOk.speedMps).toBeCloseTo(10, 0);
  });
});
