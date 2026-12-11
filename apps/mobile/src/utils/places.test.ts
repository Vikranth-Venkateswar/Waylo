import { describe, expect, it } from 'vitest';
import { describePlace, describeSearchResult, uniquePlaces } from './places';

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

  it('skips a Plus Code and prefers the part the rider typed', () => {
    const r = describePlace({ name: '9MCF+3F2', district: 'Chik Ballapur', city: 'Nandi Hills', region: 'Karnataka', country: 'India' }, 'nandi hills');
    expect(r).toEqual({ name: 'Nandi Hills', address: 'Chik Ballapur, Karnataka, India' });
    expect(describePlace({ name: '9MCF+3F2', city: 'Nandi Hills' }, 'somewhere else').name).toBe('Nandi Hills');
  });

  it('falls back to what the rider typed', () => {
    expect(describePlace(null, '  Nandi Hills ')).toEqual({ name: 'Nandi Hills', address: '' });
    expect(describePlace({}, '').name).toBe('Selected place');
  });

  it('caps the name at the server limit', () => {
    expect(describePlace({ name: 'x'.repeat(200) }, '').name).toHaveLength(120);
  });
});

describe('describeSearchResult', () => {
  it('titles the result with what was typed and shows the found address', () => {
    const r = describeSearchResult({ name: '10/5/1 8th Main Road', street: 'Magadi Main Road', city: 'Bengaluru', region: 'Karnataka' }, 'Cubbon Park, Bengaluru');
    expect(r).toEqual({ name: 'Cubbon Park', address: '10/5/1 8th Main Road, Magadi Main Road, Bengaluru, Karnataka' });
  });

  it('drops parts already contained in an earlier part', () => {
    const r = describeSearchResult({ name: '10/5/1 8th Main Road 6th Cross Magadi Road', streetNumber: '10/5/1', street: '8th Main Road', city: 'Bengaluru' }, 'Cubbon Park');
    expect(r.address).toBe('10/5/1 8th Main Road 6th Cross Magadi Road, Bengaluru');
  });

  it('does not repeat the typed name in the address', () => {
    expect(describeSearchResult({ name: '9MCF+3F2', district: 'Chik Ballapur', city: 'Nandi Hills', region: 'Karnataka' }, 'nandi hills')).toEqual({
      name: 'Nandi Hills',
      address: 'Chik Ballapur, Karnataka',
    });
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
