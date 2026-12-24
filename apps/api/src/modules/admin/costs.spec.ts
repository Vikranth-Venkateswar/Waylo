import { describe, expect, it } from 'vitest';
import { COST_RATES, computeCosts, monthWindow } from './costs.js';

const GB = 1e9;
const mid = new Date(Date.UTC(2026, 11, 16, 12)); // half-way through December (31 days)

describe('monthWindow', () => {
  it('measures how much of the UTC month has passed', () => {
    const w = monthWindow(mid);
    expect(w.key).toBe('2026-12');
    expect(w.elapsed).toBeCloseTo(15.5 / 31, 5);
  });
});

describe('computeCosts', () => {
  it('charges R2 only beyond the free allowance', () => {
    const free = computeCosts({ now: mid, budgetUsd: 5, r2Bytes: 8 * GB, bunnyBytes: 0, bunnyEnabled: false });
    expect(free.projectedUsd).toBe(0);
    const paid = computeCosts({ now: mid, budgetUsd: 5, r2Bytes: 110 * GB, bunnyBytes: 0, bunnyEnabled: false });
    expect(paid.projectedUsd).toBeCloseTo(100 * COST_RATES.r2StoragePerGbMonth, 4);
    expect(paid.monthToDateUsd).toBeCloseTo(paid.projectedUsd * (15.5 / 31), 3);
  });

  it("uses Bunny's actual bill when available and projects it at the same pace", () => {
    const s = computeCosts({ now: mid, budgetUsd: 10, r2Bytes: 0, bunnyBytes: 50 * GB, bunnyEnabled: true, bunnyChargesUsd: 2 });
    const bunny = s.lines.find((l) => l.label === 'Bunny Stream')!;
    expect(bunny.basis).toBe('actual');
    expect(bunny.monthToDateUsd).toBe(2);
    expect(bunny.projectedUsd).toBeCloseTo(2 / (15.5 / 31), 3);
    expect(s.usedPct).toBe(20);
  });

  it('estimates Bunny from stored bytes without the billing key, never below the minimum', () => {
    const s = computeCosts({ now: mid, budgetUsd: 10, r2Bytes: 0, bunnyBytes: 1 * GB, bunnyEnabled: true });
    const bunny = s.lines.find((l) => l.label === 'Bunny Stream')!;
    expect(bunny.basis).toBe('estimate');
    expect(bunny.projectedUsd).toBe(COST_RATES.bunnyMinimumMonthly);
    expect(bunny.detail).toContain('NOT included');
  });

  it('reports which alert thresholds the month-to-date spend reached', () => {
    const s = computeCosts({ now: mid, budgetUsd: 4, r2Bytes: 0, bunnyBytes: 0, bunnyEnabled: true, bunnyChargesUsd: 3.7 });
    expect(s.thresholdsReached).toEqual([50, 75, 90]);
    expect(computeCosts({ now: mid, budgetUsd: 0, r2Bytes: 0, bunnyBytes: 0, bunnyEnabled: true, bunnyChargesUsd: 9 }).thresholdsReached).toEqual([]);
  });
});
