import { decodePolyline, encodePolyline, haversineM, pathLengthM, progressAlong, simplifyPath, toLineStringWkt } from './geo.js';

describe('geo helpers', () => {
  const chennai = { latitude: 13.0827, longitude: 80.2707 };
  const bengaluru = { latitude: 12.9716, longitude: 77.5946 };

  it('measures great-circle distance', () => {
    expect(haversineM(chennai, chennai)).toBe(0);
    // Chennai → Bengaluru is about 290 km in a straight line.
    expect(haversineM(chennai, bengaluru) / 1000).toBeGreaterThan(285);
    expect(haversineM(chennai, bengaluru) / 1000).toBeLessThan(295);
  });

  it('round-trips the Google polyline encoding', () => {
    // Reference example from Google's documentation.
    const path = [
      { latitude: 38.5, longitude: -120.2 },
      { latitude: 40.7, longitude: -120.95 },
      { latitude: 43.252, longitude: -126.453 },
    ];
    expect(encodePolyline(path)).toBe('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    expect(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')).toEqual(path);
  });

  it('simplifies a straight line to its end points and keeps real corners', () => {
    const line = Array.from({ length: 50 }, (_, i) => ({ latitude: 13 + i * 0.001, longitude: 80 }));
    expect(simplifyPath(line, 5)).toHaveLength(2);
    const corner = [...line, ...Array.from({ length: 50 }, (_, i) => ({ latitude: 13.049, longitude: 80 + (i + 1) * 0.001 }))];
    expect(simplifyPath(corner, 5)).toHaveLength(3);
  });

  it('reports progress along a path', () => {
    const path = [
      { latitude: 13, longitude: 80 },
      { latitude: 13.1, longitude: 80 },
    ];
    const mid = progressAlong(path, { latitude: 13.05, longitude: 80.001 });
    expect(mid.progress).toBeGreaterThan(0.49);
    expect(mid.progress).toBeLessThan(0.51);
    expect(mid.offRouteM).toBeGreaterThan(90);
    expect(mid.offRouteM).toBeLessThan(120);
    expect(pathLengthM(path)).toBeGreaterThan(11_000);
  });

  it('builds WKT only for real lines', () => {
    expect(toLineStringWkt([chennai])).toBeNull();
    expect(toLineStringWkt([chennai, bengaluru])).toBe('LINESTRING(80.2707 13.0827,77.5946 12.9716)');
  });
});
