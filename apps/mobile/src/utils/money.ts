/**
 * Money helpers. The server speaks integer minor units (paise); nothing here
 * calculates a commission, share or balance — it only formats and parses.
 * Pure TypeScript (unit-tested).
 */

/** Indian digit grouping: 1234567 → "12,34,567". */
export function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);
  return `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}`;
}

/**
 * Paise → "₹1,234.50". Whole rupee amounts drop the decimals ("₹500") unless
 * `alwaysDecimals` is set. Negative amounts read "-₹70".
 */
export interface MoneyOptions {
  alwaysDecimals?: boolean;
  /** ISO code; anything other than INR is printed as a prefix ("USD 12"). */
  currency?: string;
}

export function formatMoney(minor: number | null | undefined, options: MoneyOptions | string = {}): string {
  // A bare string is the currency code: formatMoney(1000, 'INR').
  const opts: MoneyOptions = typeof options === 'string' ? { currency: options } : options;
  if (minor == null || !Number.isFinite(minor)) return '—';
  const symbol = !opts.currency || opts.currency === 'INR' ? '₹' : `${opts.currency} `;
  const abs = Math.abs(Math.round(minor));
  const rupees = Math.floor(abs / 100);
  const paise = abs % 100;
  const decimals = paise > 0 || opts.alwaysDecimals ? `.${String(paise).padStart(2, '0')}` : '';
  return `${minor < 0 ? '-' : ''}${symbol}${groupIndian(String(rupees))}${decimals}`;
}

/** Signed variant for ledger rows: "+₹70", "-₹70". */
export function formatSignedMoney(minor: number, opts: { currency?: string } = {}): string {
  return minor > 0 ? `+${formatMoney(minor, opts)}` : formatMoney(minor, opts);
}

/**
 * Text typed by a person ("1,250", "1250.5", "₹ 500") → paise, or null when it
 * is not a positive amount with at most two decimals.
 */
export function parseRupees(text: string): number | null {
  const cleaned = text.replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  const minor = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}

/** 20 → "20%", 12.5 → "12.5%". Percentages always come from the server. */
export function formatPercent(value: number): string {
  return `${Number.isInteger(value) ? value : value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}%`;
}
