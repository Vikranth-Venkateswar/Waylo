import { describe, expect, it } from 'vitest';
import {
  addDays,
  bookingCancelState,
  bookingsShortcut,
  canCancelOrder,
  checkLength,
  checkName,
  checkPhone,
  checkPincode,
  clamp,
  createAttemptKeys,
  experienceTotalMinor,
  formatDateRange,
  formatDay,
  gearTotalMinor,
  holdMinutesLeft,
  istClock,
  maxGearQuantity,
  maxGuestsFor,
  monthGrid,
  nightsBetween,
  orderSteps,
  pickRangeDay,
  shiftMonth,
  slotsByDate,
  stayTotalMinor,
  todayIst,
} from '../booking';

describe('Indian calendar dates', () => {
  it('computes today in Asia/Kolkata, not UTC', () => {
    // 20:00 UTC on 19 Dec is 01:30 on 20 Dec in India.
    expect(todayIst(new Date('2026-12-19T20:00:00Z'))).toBe('2026-12-20');
    // 18:29 UTC is 23:59 IST, still the same day.
    expect(todayIst(new Date('2026-12-19T18:29:00Z'))).toBe('2026-12-19');
  });
  it('adds days across months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('counts nights', () => {
    expect(nightsBetween('2026-12-20', '2026-12-22')).toBe(2);
    expect(nightsBetween('2026-12-31', '2027-01-02')).toBe(2);
    expect(nightsBetween('2026-12-22', '2026-12-20')).toBe(-2);
    expect(nightsBetween('2026-12-20', '2026-12-20')).toBe(0);
  });
  it('formats days without depending on the phone locale', () => {
    expect(formatDay('2026-12-20')).toBe('Sun, 20 Dec');
    expect(formatDay('2026-12-20', true)).toBe('Sun, 20 Dec 2026');
    expect(formatDateRange('2026-12-30', '2027-01-02')).toBe('30 Dec – 2 Jan 2027');
    expect(formatDateRange('2026-12-30', null)).toBe('Wed, 30 Dec 2026');
  });
  it('lays out a month starting on Monday', () => {
    const rows = monthGrid(2026, 11); // December 2026 starts on a Tuesday
    expect(rows[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(rows.flat().filter(Boolean)).toHaveLength(31);
    expect(rows.every((r) => r.length === 7)).toBe(true);
  });
  it('moves between months', () => {
    expect(shiftMonth(2026, 11, 1)).toEqual({ year: 2027, month: 0 });
    expect(shiftMonth(2027, 0, -1)).toEqual({ year: 2026, month: 11 });
  });
});

describe('picking a stay range', () => {
  it('sets check-in, then check-out', () => {
    const a = pickRangeDay({ checkIn: null, checkOut: null }, '2026-12-20');
    expect(a).toEqual({ checkIn: '2026-12-20', checkOut: null });
    expect(pickRangeDay(a, '2026-12-23')).toEqual({ checkIn: '2026-12-20', checkOut: '2026-12-23' });
  });
  it('starts again on a day on or before check-in, after a full range, or past the night limit', () => {
    const a = { checkIn: '2026-12-20', checkOut: null };
    expect(pickRangeDay(a, '2026-12-20')).toEqual({ checkIn: '2026-12-20', checkOut: null });
    expect(pickRangeDay(a, '2026-12-18')).toEqual({ checkIn: '2026-12-18', checkOut: null });
    expect(pickRangeDay({ checkIn: '2026-12-20', checkOut: '2026-12-22' }, '2026-12-25')).toEqual({ checkIn: '2026-12-25', checkOut: null });
    expect(pickRangeDay(a, addDays('2026-12-20', 31))).toEqual({ checkIn: addDays('2026-12-20', 31), checkOut: null });
    expect(pickRangeDay(a, addDays('2026-12-20', 30)).checkOut).toBe(addDays('2026-12-20', 30));
  });
});

describe('totals and limits', () => {
  it('matches the server price maths', () => {
    expect(stayTotalMinor(250_000, 2, 3)).toBe(1_500_000);
    expect(experienceTotalMinor(149_900, 3)).toBe(449_700);
    expect(gearTotalMinor(299_900, 2, 9_900)).toBe(609_700);
    expect(gearTotalMinor(299_900, 1, 0)).toBe(299_900);
  });
  it('caps steppers', () => {
    expect(maxGuestsFor(2, 3)).toBe(6);
    expect(clamp(9, 1, 6)).toBe(6);
    expect(clamp(0, 1, 6)).toBe(1);
    expect(clamp(3, 1, 0)).toBe(1);
    expect(maxGearQuantity(3)).toBe(3);
    expect(maxGearQuantity(500)).toBe(20);
    expect(maxGearQuantity(0)).toBe(0);
  });
});

describe('experience slots', () => {
  it('groups by day in date and time order', () => {
    const days = slotsByDate([
      { date: '2026-12-21', time: '14:00', seatsLeft: 0 },
      { date: '2026-12-20', time: '16:00', seatsLeft: 2 },
      { date: '2026-12-20', time: '07:30', seatsLeft: 5 },
    ]);
    expect(days.map((d) => d.date)).toEqual(['2026-12-20', '2026-12-21']);
    expect(days[0].slots.map((s) => s.time)).toEqual(['07:30', '16:00']);
    expect(days[0].seatsLeft).toBe(7);
    expect(days[1].seatsLeft).toBe(0);
  });
});

describe('form checks', () => {
  it('mirrors the server schema', () => {
    expect(checkName('A')).toBeDefined();
    expect(checkName(' Asha ')).toBeUndefined();
    expect(checkPhone('+91 98765 43210')).toBeUndefined();
    expect(checkPhone('12345')).toBeDefined();
    expect(checkPincode('560001')).toBeUndefined();
    expect(checkPincode('56001')).toBeDefined();
    expect(checkPincode('56000a')).toBeDefined();
    expect(checkLength('12 MG', 'address', 5, 300)).toBeUndefined();
    expect(checkLength('MG', 'address', 5, 300)).toBeDefined();
  });
});

describe('statuses', () => {
  it('walks gear order steps', () => {
    expect(orderSteps('confirmed').map((s) => [s.key, s.done, s.current])).toEqual([
      ['placed', true, false],
      ['confirmed', true, true],
      ['shipped', false, false],
      ['delivered', false, false],
    ]);
    expect(orderSteps('cancelled').some((s) => s.done)).toBe(false);
    expect(canCancelOrder('placed')).toBe(true);
    expect(canCancelOrder('confirmed')).toBe(true);
    expect(canCancelOrder('shipped')).toBe(false);
  });
  it('follows the server cancellation rules', () => {
    expect(bookingCancelState({ status: 'pendingPayment', freeCancellation: true })).toBe('release');
    expect(bookingCancelState({ status: 'confirmed', freeCancellation: true })).toBe('refund');
    expect(bookingCancelState({ status: 'confirmed', freeCancellation: false })).toBe('closed');
    expect(bookingCancelState({ status: 'cancelled', freeCancellation: false })).toBe('none');
    expect(bookingCancelState({ status: 'completed', freeCancellation: false })).toBe('none');
  });
  it('counts down a hold', () => {
    const now = new Date('2026-12-19T10:00:00Z');
    expect(holdMinutesLeft('2026-12-19T10:14:30Z', now)).toBe(15);
    expect(holdMinutesLeft('2026-12-19T09:59:00Z', now)).toBe(0);
    expect(holdMinutesLeft(null, now)).toBeNull();
    expect(istClock('2026-12-19T10:15:00Z')).toBe('15:45');
  });
});

describe('idempotency keys', () => {
  it('reuses the key for the same body and makes a new one when it changes', () => {
    let n = 0;
    const keys = createAttemptKeys(() => `key-${++n}`);
    expect(keys.keyFor({ a: 1 })).toBe('key-1');
    expect(keys.keyFor({ a: 1 })).toBe('key-1');
    expect(keys.keyFor({ a: 2 })).toBe('key-2');
    keys.reset();
    expect(keys.keyFor({ a: 2 })).toBe('key-3');
  });
});

describe('bookingsShortcut', () => {
  const b = (name: string, startDate: string, status: 'confirmed' | 'pendingPayment' | 'cancelled' = 'confirmed', startTime: string | null = null) =>
    ({ kind: startTime === '05:30' ? ('experience' as const) : ('stay' as const), status, listing: { name }, startDate, startTime });

  it('is hidden when nothing is coming up', () => {
    expect(bookingsShortcut([], [])).toBeNull();
    expect(bookingsShortcut([b('Old', '2026-12-28', 'cancelled')], [{ status: 'delivered' }, { status: 'cancelled' }])).toBeNull();
  });

  it('shows the soonest booking first and counts the rest', () => {
    const s = bookingsShortcut([b('Later stay', '2027-01-10'), b('Sunrise trek', '2026-12-27', 'confirmed', '05:30'), b('Third', '2027-02-01')], []);
    expect(s).toEqual({ title: 'Your bookings', lines: ['Next: 27 Dec, 05:30 · Sunrise trek (+2 more)'], tab: 'upcoming' });
    expect(bookingsShortcut([b('Estate', '2026-12-28', 'confirmed', '12:00')], [])?.lines[0]).toBe('Next: 28 Dec · Estate');
  });

  it('flags a booking still awaiting payment', () => {
    expect(bookingsShortcut([b('Estate', '2026-12-28', 'pendingPayment')], [])?.lines[0]).toBe('Awaiting payment · Next: 28 Dec · Estate');
  });

  it('counts open gear orders and opens the Orders tab when there are no bookings', () => {
    expect(bookingsShortcut([], [{ status: 'placed' }, { status: 'shipped' }, { status: 'delivered' }])).toEqual({ title: 'Your bookings', lines: ['2 gear orders on their way'], tab: 'orders' });
    expect(bookingsShortcut([b('Estate', '2026-12-28')], [{ status: 'confirmed' }])?.lines).toEqual(['Next: 28 Dec · Estate', '1 gear order on its way']);
  });
});
