import { describe, expect, it } from 'vitest';
import { MAX_TILES_PER_DOWNLOAD, boundsAround, densify, splitRouteIntoSections, thinRoute, tileCount, type Bounds } from '../tiles';

const MANALI = { latitude: 32.2432, longitude: 77.1892 };
const LEH = { latitude: 34.1526, longitude: 77.5771 };
const inside = (b: Bounds, p: { latitude: number; longitude: number }) => p.longitude >= b[0] && p.longitude <= b[2] && p.latitude >= b[1] && p.latitude <= b[3];

describe('tile maths', () => {
  it('counts one tile for the whole world at zoom 0', () => {
    expect(tileCount([-180, -85, 180, 85], 0, 0)).toBe(1);
    expect(tileCount([-180, -85, 180, 85], 0, 1)).toBe(1 + 4);
  });

  it('counts a small town area at street level as a few hundred tiles', () => {
    const b = boundsAround([MANALI], 4)!;
    const n = tileCount(b, 0, 14);
    expect(n).toBeGreaterThan(20);
    expect(n).toBeLessThan(400);
  });

  it('grows the bounds by the margin on every side', () => {
    const b = boundsAround([MANALI], 4)!;
    expect(MANALI.latitude - b[1]).toBeCloseTo(4 / 111.32, 4);
    expect(b[3] - MANALI.latitude).toBeCloseTo(4 / 111.32, 4);
    expect(b[2] - MANALI.longitude).toBeGreaterThan(4 / 111.32); // a degree of longitude is shorter away from the equator
  });

  it('fills long straight stretches so no gap is left', () => {
    const d = densify([MANALI, LEH], 3);
    expect(d[0]).toEqual(MANALI);
    expect(d[d.length - 1]).toEqual(LEH);
    expect(d.length).toBeGreaterThan(70); // ~215 km in steps of at most 3 km
  });

  it('thins a long track but keeps both ends', () => {
    const track = Array.from({ length: 5000 }, (_, i) => ({ latitude: 32 + i * 0.0004, longitude: 77 }));
    const thin = thinRoute(track, 600);
    expect(thin).toHaveLength(600);
    expect(thin[0]).toEqual(track[0]);
    expect(thin[599]).toEqual(track[4999]);
  });
});

describe('splitting a route into downloads', () => {
  const sections = splitRouteIntoSections([MANALI, LEH]);

  it('keeps every section within the per-download tile limit', () => {
    expect(sections.length).toBeGreaterThan(1);
    for (const s of sections) {
      expect(s.tiles).toBeLessThanOrEqual(MAX_TILES_PER_DOWNLOAD);
      expect(s.tiles).toBe(tileCount(s.bounds));
    }
  });

  it('numbers sections in route order and covers both ends', () => {
    expect(sections.map((s) => s.index)).toEqual(sections.map((_, i) => i + 1));
    expect(inside(sections[0].bounds, MANALI)).toBe(true);
    expect(inside(sections[sections.length - 1].bounds, LEH)).toBe(true);
  });

  it('leaves no gap: every point of the route is in some section', () => {
    for (const p of densify([MANALI, LEH], 3)) expect(sections.some((s) => inside(s.bounds, p))).toBe(true);
  });

  it('uses a single download for a short ride', () => {
    const short = splitRouteIntoSections([MANALI, { latitude: 32.3, longitude: 77.2 }]);
    expect(short).toHaveLength(1);
  });

  it('saves a wider strip when only the straight line is known, still within the limit per download', () => {
    const wide = splitRouteIntoSections([MANALI, LEH], MAX_TILES_PER_DOWNLOAD, 15);
    expect(wide.length).toBeGreaterThan(sections.length);
    for (const s of wide) expect(s.tiles).toBeLessThanOrEqual(MAX_TILES_PER_DOWNLOAD);
    const mid = { latitude: (MANALI.latitude + LEH.latitude) / 2 + 0.1, longitude: (MANALI.longitude + LEH.longitude) / 2 + 0.1 }; // ~14 km off the line
    expect(wide.some((s) => inside(s.bounds, mid))).toBe(true);
  });

  it('returns nothing for an empty route', () => {
    expect(splitRouteIntoSections([])).toEqual([]);
  });
});
