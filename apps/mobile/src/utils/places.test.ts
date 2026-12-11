import { describe, expect, it } from 'vitest';
import { describePlace, uniquePlaces } from './places';

describe('describePlace', () => {
  it('uses the place name and a non-repeating address', () => {
    expect(describePlace({ name: 'Munnar', city: 'Munnar', region: 'Kerala', country: 'India' }, 'munnar')).toEqual({
      name: 'Munnar',
      address: 'Kerala, India',
    });
  });

  it('skips a bare house number as the name', () => {
    const r = describePlace({ name: '12', streetNumber: '12', street: 'MG Road', district: 'Indiranagar', city: 'Bengaluru' }, 'mg road');
    expect(r.name).toBe('Indiranagar');
    expect(r.address).toBe('12 MG Road, Bengaluru');
  });

  it('falls back to what the rider typed', () => {
    expect(describePlace(null, '  Nandi Hills ')).toEqual({ name: 'Nandi Hills', address: '' });
    expect(describePlace({}, '').name).toBe('Selected place');
  });

  it('caps the name at the server limit', () => {
    expect(describePlace({ name: 'x'.repeat(200) }, '').name).toHaveLength(120);
  });
});

describe('uniquePlaces', () => {
  it('drops results at practically the same spot', () => {
    const a = { name: 'A', address: '', coord: { latitude: 12.97161, longitude: 77.59456 } };
    const b = { name: 'B', address: '', coord: { latitude: 12.97149, longitude: 77.59461 } };
    const c = { name: 'C', address: '', coord: { latitude: 13.1, longitude: 77.6 } };
    expect(uniquePlaces([a, b, c]).map((p) => p.name)).toEqual(['A', 'C']);
  });
});
