/**
 * Formatting in one place. Money arrives as integer paise and is shown as
 * rupees with Indian digit grouping (₹1,23,456). Calendar dates are Indian
 * dates ('YYYY-MM-DD') and are formatted without any time-zone shift.
 */
const fmt0 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 });

export function inr(minor: number | null | undefined): string {
  return fmt0.format((minor ?? 0) / 100);
}

/** Rupees typed into a form → paise. Null when the text is not a valid amount. */
export function rupeesToMinor(text: string): number | null {
  const t = text.trim().replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

/** Paise → plain rupee text for an input ("500" or "499.50"). */
export function minorToRupees(minor: number | null | undefined): string {
  if (minor === null || minor === undefined) return '';
  return Number.isInteger(minor / 100) ? String(minor / 100) : (minor / 100).toFixed(2);
}

export const num = (n: number | null | undefined) => (n ?? 0).toLocaleString('en-IN');

/** 'YYYY-MM-DD' → "12 Jan 2027" (no time-zone shift). */
export function day(date: string | null | undefined, withWeekday = false): string {
  if (!date) return '—';
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric', ...(withWeekday ? { weekday: 'short' } : {}) });
}

/** An ISO instant shown in Indian time. */
export function dateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function duration(minutes: number): string {
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  return [d ? `${d} day${d > 1 ? 's' : ''}` : '', h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ') || '0 min';
}

const IST_OFFSET_MS = 330 * 60_000;
/** Today's date in India, 'YYYY-MM-DD' (matches the server's calendar). */
export function todayIst(now = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return new Date(new Date(`${date}T00:00:00Z`).getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday. */
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
