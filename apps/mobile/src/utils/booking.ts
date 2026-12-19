/**
 * Booking and gear-order helpers: Indian calendar dates, nights, totals,
 * form checks and status wording. Pure TypeScript (unit-tested); no React
 * Native imports.
 *
 * Dates are calendar days in India ('YYYY-MM-DD'), the way the server stores
 * them (apps/api/src/modules/marketplace/calendar.ts). "Today" is computed in
 * Asia/Kolkata, never from the phone's UTC date.
 */

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Longest stay the server accepts. */
export const MAX_NIGHTS = 30;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/* ───────── Dates ───────── */

/** Today's date in India. */
export function todayIst(now: Date = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

const utc = (date: string) => new Date(`${date}T00:00:00.000Z`);

export function isValidDate(date: string): boolean {
  if (!DATE_RE.test(date)) return false;
  const d = utc(date);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
}

export function addDays(date: string, days: number): string {
  return new Date(utc(date).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/** Nights between check-in and check-out (0 or negative when the range is empty). */
export function nightsBetween(checkIn: string, checkOut: string): number {
  return Math.round((utc(checkOut).getTime() - utc(checkIn).getTime()) / DAY_MS);
}

/** '2026-12-20' → 'Sun, 20 Dec'. */
export function formatDay(date: string, withYear = false): string {
  if (!isValidDate(date)) return date;
  const d = utc(date);
  const base = `${WEEKDAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return withYear ? `${base} ${d.getUTCFullYear()}` : base;
}

/** '2026-12-20' → '20 Dec'. */
export function formatShortDay(date: string): string {
  if (!isValidDate(date)) return date;
  const d = utc(date);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** '20 Dec – 22 Dec 2026'. */
export function formatDateRange(start: string, end: string | null): string {
  if (!end) return formatDay(start, true);
  const year = isValidDate(end) ? utc(end).getUTCFullYear() : '';
  return `${formatShortDay(start)} – ${formatShortDay(end)} ${year}`.trim();
}

export const nightsLabel = (n: number) => `${n} night${n === 1 ? '' : 's'}`;

/** 'December 2026'. */
export function monthTitle(year: number, month: number): string {
  return `${MONTHS_LONG[month]} ${year}`;
}

/**
 * The days of one month as calendar rows (weeks starting Monday). Cells before
 * the 1st and after the last day are null.
 */
export function monthGrid(year: number, month: number): (string | null)[][] {
  const first = new Date(Date.UTC(year, month, 1));
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // Monday first
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) cells.push(new Date(Date.UTC(year, month, d)).toISOString().slice(0, 10));
  while (cells.length % 7 !== 0) cells.push(null);
  const rows: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
  return rows;
}

/** { year, month } of a 'YYYY-MM-DD' date (month 0–11). */
export function monthOf(date: string): { year: number; month: number } {
  const d = utc(date);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
}

export function shiftMonth(year: number, month: number, by: number): { year: number; month: number } {
  const total = year * 12 + month + by;
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 };
}

export interface DateRange {
  checkIn: string | null;
  checkOut: string | null;
}

/**
 * Applies a tap on a calendar day to a check-in / check-out selection.
 * First tap sets check-in; a later day sets check-out; a tap on or before
 * check-in (or a range longer than MAX_NIGHTS) starts again from that day.
 */
export function pickRangeDay(range: DateRange, day: string, maxNights = MAX_NIGHTS): DateRange {
  const { checkIn, checkOut } = range;
  if (!checkIn || checkOut) return { checkIn: day, checkOut: null };
  const n = nightsBetween(checkIn, day);
  if (n < 1 || n > maxNights) return { checkIn: day, checkOut: null };
  return { checkIn, checkOut: day };
}

/* ───────── Money ───────── */

export const stayTotalMinor = (pricePerNightMinor: number, rooms: number, nights: number) => pricePerNightMinor * Math.max(0, rooms) * Math.max(0, nights);
export const experienceTotalMinor = (priceMinor: number, people: number) => priceMinor * Math.max(0, people);
export const gearItemsMinor = (priceMinor: number, quantity: number) => priceMinor * Math.max(0, quantity);
export const gearTotalMinor = (priceMinor: number, quantity: number, shippingMinor: number) => gearItemsMinor(priceMinor, quantity) + Math.max(0, shippingMinor);

/* ───────── Steppers ───────── */

export const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

/** Most guests the chosen rooms sleep. */
export const maxGuestsFor = (rooms: number, maxGuestsPerUnit: number) => Math.max(1, rooms * maxGuestsPerUnit);

/** The server caps one gear order at 20 items. */
export const MAX_GEAR_QUANTITY = 20;
export const maxGearQuantity = (stock: number) => Math.max(0, Math.min(stock, MAX_GEAR_QUANTITY));

/* ───────── Experience slots ───────── */

export interface Slot {
  date: string;
  time: string;
  seatsLeft: number;
}

/** Slots grouped by day, in date and time order. */
export function slotsByDate(slots: Slot[]): { date: string; slots: Slot[]; seatsLeft: number }[] {
  const map = new Map<string, Slot[]>();
  for (const s of [...slots].sort((a, b) => (a.date === b.date ? a.time.localeCompare(b.time) : a.date.localeCompare(b.date)))) {
    const list = map.get(s.date) ?? [];
    list.push(s);
    map.set(s.date, list);
  }
  return [...map.entries()].map(([date, list]) => ({ date, slots: list, seatsLeft: list.reduce((a, s) => a + s.seatsLeft, 0) }));
}

/* ───────── Form checks (mirror the server's schema) ───────── */

export const PHONE_RE = /^\+?[0-9 ()-]{7,20}$/;
export const PINCODE_RE = /^\d{6}$/;

export function checkName(v: string): string | undefined {
  const s = v.trim();
  if (s.length < 2) return 'Enter a name (at least 2 characters)';
  if (s.length > 80) return 'Keep the name under 80 characters';
  return undefined;
}

export function checkPhone(v: string): string | undefined {
  return PHONE_RE.test(v.trim()) ? undefined : 'Enter a valid phone number';
}

export function checkPincode(v: string): string | undefined {
  return PINCODE_RE.test(v.trim()) ? undefined : 'Enter a 6-digit PIN code';
}

export function checkLength(v: string, label: string, min: number, max: number): string | undefined {
  const s = v.trim();
  if (s.length < min) return min <= 1 ? `Enter the ${label}` : `Enter the ${label} (at least ${min} characters)`;
  if (s.length > max) return `Keep the ${label} under ${max} characters`;
  return undefined;
}

/* ───────── Status wording ───────── */

export type Tone = 'neutral' | 'accent' | 'info' | 'success' | 'warning' | 'danger';
export type BookingStatus = 'pendingPayment' | 'confirmed' | 'cancelled' | 'completed' | 'expired';
export type GearOrderStatus = 'placed' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';

export const BOOKING_STATUS: Record<BookingStatus, { label: string; tone: Tone }> = {
  pendingPayment: { label: 'Awaiting payment', tone: 'warning' },
  confirmed: { label: 'Confirmed', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
  completed: { label: 'Completed', tone: 'neutral' },
  expired: { label: 'Expired', tone: 'neutral' },
};

export const ORDER_STATUS: Record<GearOrderStatus, { label: string; tone: Tone }> = {
  placed: { label: 'Placed', tone: 'info' },
  confirmed: { label: 'Confirmed', tone: 'accent' },
  shipped: { label: 'Shipped', tone: 'warning' },
  delivered: { label: 'Delivered', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
};

export const bookingStatusMeta = (s: string) => BOOKING_STATUS[s as BookingStatus] ?? { label: s, tone: 'neutral' as Tone };
export const orderStatusMeta = (s: string) => ORDER_STATUS[s as GearOrderStatus] ?? { label: s, tone: 'neutral' as Tone };

const ORDER_FLOW: GearOrderStatus[] = ['placed', 'confirmed', 'shipped', 'delivered'];

/** The steps of a gear order, with which ones are done and which is current. */
export function orderSteps(status: string): { key: GearOrderStatus; label: string; done: boolean; current: boolean }[] {
  const at = ORDER_FLOW.indexOf(status as GearOrderStatus);
  return ORDER_FLOW.map((key, i) => ({ key, label: ORDER_STATUS[key].label, done: at >= 0 && i <= at, current: i === at }));
}

export const canCancelOrder = (status: string) => status === 'placed' || status === 'confirmed';

/**
 * What the guest can do about cancelling, following the server's rules:
 * unpaid holds can always be released; a confirmed booking is cancellable
 * (full refund) while `freeCancellation` is true; after that only the host can.
 */
export function bookingCancelState(b: { status: string; freeCancellation: boolean }): 'release' | 'refund' | 'closed' | 'none' {
  if (b.status === 'pendingPayment') return 'release';
  if (b.status === 'confirmed') return b.freeCancellation ? 'refund' : 'closed';
  return 'none';
}

/** Whole minutes left on a hold (0 once it has run out); null without a hold. */
export function holdMinutesLeft(holdExpiresAt: string | null | undefined, now: Date = new Date()): number | null {
  if (!holdExpiresAt) return null;
  const end = new Date(holdExpiresAt).getTime();
  if (Number.isNaN(end)) return null;
  return Math.max(0, Math.ceil((end - now.getTime()) / 60_000));
}

/** '14:30' on an Indian clock from an ISO instant (for "held until"). */
export function istClock(iso: string): string {
  const d = new Date(new Date(iso).getTime() + IST_OFFSET_MS);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

/* ───────── Idempotency keys ───────── */

/**
 * One Idempotency-Key per attempt: the same request body (a retry after a
 * timeout, or tapping again) reuses the key, so the server returns the same
 * booking or order; any change to the body starts a new attempt.
 */
export function createAttemptKeys(make: () => string) {
  let last: { signature: string; key: string } | null = null;
  return {
    keyFor(body: unknown): string {
      const signature = JSON.stringify(body);
      if (!last || last.signature !== signature) last = { signature, key: make() };
      return last.key;
    },
    reset() {
      last = null;
    },
  };
}

/**
 * The "Your bookings" shortcut on Explore: null when there is nothing coming
 * up, otherwise the next stay or experience and/or the count of gear orders
 * still on their way, plus which My bookings tab to open.
 */
export function bookingsShortcut(
  bookings: { kind: 'stay' | 'experience'; status: BookingStatus; listing: { name: string }; startDate: string; startTime: string | null }[],
  orders: { status: GearOrderStatus }[],
): { title: string; lines: string[]; tab: 'upcoming' | 'orders' } | null {
  const active = bookings
    .filter((b) => b.status === 'confirmed' || b.status === 'pendingPayment')
    .sort((a, b) => `${a.startDate} ${a.startTime ?? ''}`.localeCompare(`${b.startDate} ${b.startTime ?? ''}`));
  const open = orders.filter((o) => o.status === 'placed' || o.status === 'confirmed' || o.status === 'shipped').length;
  if (!active.length && !open) return null;
  const lines: string[] = [];
  const next = active[0];
  if (next) {
    // The date comes first so a long listing name is what gets cut short. Stays show no time: it is just the check-in hour.
    const when = `${formatShortDay(next.startDate)}${next.kind === 'experience' && next.startTime ? `, ${next.startTime}` : ''}`;
    const pay = next.status === 'pendingPayment' ? 'Awaiting payment · ' : '';
    const more = active.length > 1 ? ` (+${active.length - 1} more)` : '';
    lines.push(`${pay}Next: ${when} · ${next.listing.name}${more}`);
  }
  if (open) lines.push(open === 1 ? '1 gear order on its way' : `${open} gear orders on their way`);
  return { title: 'Your bookings', lines, tab: next ? 'upcoming' : 'orders' };
}
