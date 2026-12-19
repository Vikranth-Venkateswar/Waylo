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

/** Short money for chart axes and tiles: ₹950, ₹12.5K, ₹3.2L, ₹1.4Cr (Indian units). */
export function inrShort(minor: number | null | undefined): string {
  const r = (minor ?? 0) / 100;
  const a = Math.abs(r);
  const sign = r < 0 ? '−' : '';
  const trim = (n: number) => (n >= 100 ? Math.round(n).toString() : n.toFixed(1).replace(/\.0$/, ''));
  if (a >= 1e7) return `${sign}₹${trim(a / 1e7)}Cr`;
  if (a >= 1e5) return `${sign}₹${trim(a / 1e5)}L`;
  if (a >= 1e3) return `${sign}₹${trim(a / 1e3)}K`;
  return `${sign}₹${Math.round(a).toLocaleString('en-IN')}`;
}

/** 0..1 → "12.5%"; null → "—". */
export function pct(rate: number | null | undefined, digits = 1): string {
  if (rate === null || rate === undefined || Number.isNaN(rate)) return '—';
  const v = rate * 100;
  return `${v.toLocaleString('en-IN', { maximumFractionDigits: v !== 0 && Math.abs(v) < 10 ? digits : Math.min(digits, 1) })}%`;
}

/** 'YYYY-MM-DD' → "12 Jan" (or "Jan 2027" for month buckets). */
export function dayShort(date: string, bucket: 'day' | 'week' | 'month' = 'day'): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  if (bucket === 'month') return d.toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'short', year: 'numeric' });
  return d.toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short' });
}

/** Days from today (India) to a date; negative in the past. */
export function daysFromToday(date: string): number {
  return Math.round((new Date(`${date}T00:00:00Z`).getTime() - new Date(`${todayIst()}T00:00:00Z`).getTime()) / 86_400_000);
}

/** Relative time for notifications: "just now", "5 min ago", "3 h ago", else a date. */
export function ago(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)} d ago`;
  return new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
}

/** Builds a CSV (RFC 4180 quoting, formula-injection safe) and hands it to the browser to save. */
export function downloadCsv(filename: string, header: string[], rows: (string | number | null | undefined)[][]): void {
  const cell = (v: string | number | null | undefined) => {
    let t = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(t) && typeof v === 'string') t = `'${t}`;
    return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const text = [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Paise → plain rupees for CSV cells ("2499.5"). */
export const rupees = (minor: number | null | undefined) => (minor === null || minor === undefined ? '' : String(minor / 100));
