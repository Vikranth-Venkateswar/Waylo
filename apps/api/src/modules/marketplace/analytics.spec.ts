import { describe, expect, it } from 'vitest';
import { bucketOf, bucketsBetween, windowFor } from './analytics.service.js';

describe('partner analytics windows', () => {
  it('30 days ends today and compares with the 30 days before', () => {
    expect(windowFor('30d', '2026-12-19')).toEqual({ from: '2026-11-20', to: '2026-12-19', prevFrom: '2026-10-21', prevTo: '2026-11-19', bucket: 'day' });
    expect(bucketsBetween('2026-11-20', '2026-12-19', 'day')).toHaveLength(30);
  });

  it('90 days is weekly, buckets start on Monday', () => {
    const w = windowFor('90d', '2026-12-19');
    expect(w.bucket).toBe('week');
    expect(bucketOf('2026-12-19', 'week')).toBe('2026-12-14'); // Saturday → Monday
    const b = bucketsBetween(w.from, w.to, 'week');
    expect(b[0]! <= w.from).toBe(true);
    expect(b.at(-1)).toBe('2026-12-14');
  });

  it('12 months is monthly across a year boundary', () => {
    const w = windowFor('12m', '2027-01-05');
    expect(w).toMatchObject({ from: '2026-02-01', to: '2027-01-05', prevFrom: '2025-02-01', prevTo: '2026-01-31', bucket: 'month' });
    const b = bucketsBetween(w.from, w.to, 'month');
    expect(b).toHaveLength(12);
    expect(b.at(-1)).toBe('2027-01-01');
  });
});
