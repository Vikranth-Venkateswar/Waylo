/**
 * The one place money is formatted. Every amount the API sends is an integer
 * number of minor units (paise); it is shown as rupees with Indian digit
 * grouping (₹1,23,456.50).
 */
const fmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function inr(minor: number | null | undefined): string {
  return fmt.format((minor ?? 0) / 100);
}

/** Rupees typed into a form → paise. Returns null when the text is not a valid amount. */
export function rupeesToMinor(text: string): number | null {
  const t = text.trim().replace(/[₹,\s]/g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

/** Paise → plain rupee text for an input ("500" or "499.50"). */
export function minorToRupees(minor: number): string {
  return Number.isInteger(minor / 100) ? String(minor / 100) : (minor / 100).toFixed(2);
}

/** Basis points ↔ percent text ("2000" ↔ "20"). */
export const bpsToPercent = (bps: number) => String(bps / 100);
export function percentToBps(text: string): number | null {
  const t = text.trim().replace('%', '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const bps = Math.round(Number(t) * 100);
  return bps >= 0 && bps <= 10_000 ? bps : null;
}
