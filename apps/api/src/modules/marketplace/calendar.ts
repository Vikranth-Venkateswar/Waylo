/**
 * Calendar maths for bookings. Pure: no database, no clock unless passed in.
 *
 * Dates are calendar days in India ('YYYY-MM-DD'), the way guests and
 * partners think about them. A stay from 10th to 12th uses the nights of
 * the 10th and the 11th; the room is free again on the 12th.
 */

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Today's date in India. */
export function todayIst(now: Date = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 'YYYY-MM-DD' → the Date Prisma stores in a `@db.Date` column (UTC midnight). */
export function dateOnly(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

/** A `@db.Date` value → 'YYYY-MM-DD'. */
export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function isValidDate(date: string): boolean {
  if (!DATE_RE.test(date)) return false;
  const d = dateOnly(date);
  return !Number.isNaN(d.getTime()) && isoDate(d) === date;
}

export function addDays(date: string, days: number): string {
  return isoDate(new Date(dateOnly(date).getTime() + days * DAY_MS));
}

/** Nights between check-in and check-out (0 or negative when the range is empty). */
export function nightsBetween(checkIn: string, checkOut: string): number {
  return Math.round((dateOnly(checkOut).getTime() - dateOnly(checkIn).getTime()) / DAY_MS);
}

/** Every night of a stay: the check-in date up to the day before check-out. */
export function nightsOf(checkIn: string, checkOut: string): string[] {
  const n = nightsBetween(checkIn, checkOut);
  return Array.from({ length: Math.max(0, n) }, (_, i) => addDays(checkIn, i));
}

/** The moment a booking starts: a date and an Indian clock time. */
export function startInstant(date: string, time: string): Date {
  return new Date(`${date}T${time}:00+05:30`);
}

export interface HeldRooms {
  startDate: string;
  endDate: string;
  units: number;
}

/**
 * Rooms still free on every night of the range: total rooms minus the
 * busiest night's bookings. Never negative.
 */
export function roomsLeft(totalUnits: number, checkIn: string, checkOut: string, held: HeldRooms[]): number {
  let busiest = 0;
  for (const night of nightsOf(checkIn, checkOut)) {
    let used = 0;
    for (const b of held) if (b.startDate <= night && night < b.endDate) used += b.units;
    busiest = Math.max(busiest, used);
  }
  return Math.max(0, totalUnits - busiest);
}

/** Seats left in one time slot. */
export function seatsLeft(capacity: number, heldGuests: number[]): number {
  return Math.max(0, capacity - heldGuests.reduce((a, b) => a + b, 0));
}

/**
 * Whether a guest may still cancel for a full refund: free cancellation
 * ends `hours` before the start.
 */
export function freeCancellationOpen(start: Date, now: Date = new Date(), hours = 24): boolean {
  return start.getTime() - now.getTime() >= hours * 3_600_000;
}

const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** A short reference such as "WB7K3D9Q" (no 0/O or 1/I/L to misread). */
export function referenceCode(prefix: string, random: () => number = Math.random): string {
  let out = prefix;
  for (let i = 0; i < 6; i++) out += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)];
  return out;
}
