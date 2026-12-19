import { describe, expect, it } from 'vitest';
import { addDays, freeCancellationOpen, isValidDate, nightsBetween, nightsOf, referenceCode, roomsLeft, seatsLeft, startInstant, todayIst } from './calendar.js';

describe('marketplace calendar', () => {
  it('uses the Indian date, not UTC', () => {
    // 20:00 UTC on the 1st is 01:30 on the 2nd in India.
    expect(todayIst(new Date('2026-12-01T20:00:00Z'))).toBe('2026-12-02');
    expect(todayIst(new Date('2026-12-01T10:00:00Z'))).toBe('2026-12-01');
  });

  it('validates real calendar dates only', () => {
    expect(isValidDate('2026-02-28')).toBe(true);
    expect(isValidDate('2026-02-30')).toBe(false);
    expect(isValidDate('2026-2-3')).toBe(false);
  });

  it('counts nights and lists them', () => {
    expect(nightsBetween('2026-12-30', '2027-01-02')).toBe(3);
    expect(nightsOf('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
    expect(nightsOf('2026-12-30', '2026-12-30')).toEqual([]);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('counts rooms on the busiest night only', () => {
    const held = [
      { startDate: '2026-12-10', endDate: '2026-12-12', units: 2 }, // nights 10, 11
      { startDate: '2026-12-11', endDate: '2026-12-13', units: 1 }, // nights 11, 12
    ];
    expect(roomsLeft(4, '2026-12-10', '2026-12-13', held)).toBe(1); // night 11 has 3
    expect(roomsLeft(4, '2026-12-12', '2026-12-14', held)).toBe(3); // checkout day is free
    expect(roomsLeft(2, '2026-12-11', '2026-12-12', held)).toBe(0); // never negative
  });

  it('counts seats in a slot', () => {
    expect(seatsLeft(10, [3, 4])).toBe(3);
    expect(seatsLeft(5, [3, 4])).toBe(0);
  });

  it('closes free cancellation 24 hours before the start', () => {
    const start = startInstant('2026-12-20', '12:00'); // 06:30 UTC
    expect(start.toISOString()).toBe('2026-12-20T06:30:00.000Z');
    expect(freeCancellationOpen(start, new Date('2026-12-19T06:30:00Z'))).toBe(true);
    expect(freeCancellationOpen(start, new Date('2026-12-19T06:31:00Z'))).toBe(false);
  });

  it('makes readable reference codes', () => {
    const code = referenceCode('WB', () => 0);
    expect(code).toBe('WB222222');
    expect(referenceCode('WG')).toMatch(/^WG[2-9A-Z]{6}$/);
  });
});
