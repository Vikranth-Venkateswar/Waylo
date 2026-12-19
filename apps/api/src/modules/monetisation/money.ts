/**
 * Pure money maths for monetisation. Every amount is an integer number of
 * minor units (paise); nothing here touches the database.
 */

/** MARKETPLACE earnings (partner bookings) always pass their commission explicitly (`marketplace.commissionBps`). */
export type RevenueSource = 'SUBSCRIPTION' | 'ADS' | 'MARKETPLACE';

export interface ProgrammeRates {
  subscriptionPlatformBps: number;
  adsPlatformBps: number;
}

/** The platform's share, in basis points, for one kind of revenue under a programme. */
export function platformBpsFor(programme: ProgrammeRates, source: RevenueSource): number {
  switch (source) {
    case 'SUBSCRIPTION':
      return programme.subscriptionPlatformBps;
    case 'ADS':
      return programme.adsPlatformBps;
    case 'MARKETPLACE':
      throw new Error('platformBpsFor: marketplace commission comes from the marketplace.commissionBps setting');
  }
}

/** `amount × bps / 10 000`, rounded half up, in integer arithmetic. */
export function bpsOf(amountMinor: number, bps: number): number {
  if (!Number.isInteger(amountMinor) || !Number.isInteger(bps) || bps < 0 || bps > 10_000) throw new Error('bpsOf: invalid input');
  const sign = amountMinor < 0 ? -1 : 1;
  return sign * Math.floor((Math.abs(amountMinor) * bps + 5_000) / 10_000);
}

/** Tax contained in a tax-inclusive price. */
export function includedTax(amountMinor: number, taxBps: number): number {
  if (taxBps === 0) return 0;
  return amountMinor - Math.floor((amountMinor * 10_000 + (10_000 + taxBps) / 2) / (10_000 + taxBps));
}

export interface EarningSplit {
  /** What the payer was charged, tax included. */
  grossMinor: number;
  /** Tax on the sale, passed through; neither side earns it. */
  taxMinor: number;
  /** Amount the commission is calculated on: gross − tax. */
  eligibleMinor: number;
  commissionBps: number;
  /** The platform's share of the eligible amount. The gateway charge is paid out of this. */
  commissionMinor: number;
  /** Gateway charge, borne by the platform. */
  feeMinor: number;
  /** What the creator earns: eligible − commission. */
  creatorMinor: number;
  /** What the platform keeps after the gateway charge (can be negative on tiny payments). */
  platformNetMinor: number;
}

/**
 * Splits one payment between tax, the platform and the creator.
 * creator + commission + tax always equals gross exactly.
 */
export function splitEarning(input: { grossMinor: number; taxMinor: number; feeMinor: number; commissionBps: number }): EarningSplit {
  const { grossMinor, taxMinor, feeMinor, commissionBps } = input;
  if (grossMinor <= 0 || taxMinor < 0 || taxMinor > grossMinor || feeMinor < 0) throw new Error('splitEarning: invalid amounts');
  const eligibleMinor = grossMinor - taxMinor;
  const commissionMinor = bpsOf(eligibleMinor, commissionBps);
  const creatorMinor = eligibleMinor - commissionMinor;
  return { grossMinor, taxMinor, eligibleMinor, commissionBps, commissionMinor, feeMinor, creatorMinor, platformNetMinor: commissionMinor - feeMinor };
}

/**
 * How much of a creator's earning a refund takes back. `refundedBefore` is what
 * had already been refunded; a refund that completes the order takes back
 * exactly what is left, so rounding never leaves a paisa behind.
 */
export function reversalFor(input: { orderAmountMinor: number; earningMinor: number; alreadyReversedMinor: number; refundedBeforeMinor: number; refundMinor: number }): number {
  const { orderAmountMinor, earningMinor, alreadyReversedMinor, refundedBeforeMinor, refundMinor } = input;
  if (refundMinor <= 0 || refundedBeforeMinor + refundMinor > orderAmountMinor) throw new Error('reversalFor: invalid refund');
  const remaining = earningMinor - alreadyReversedMinor;
  if (refundedBeforeMinor + refundMinor === orderAmountMinor) return remaining;
  return Math.min(remaining, Math.floor((earningMinor * refundMinor + orderAmountMinor / 2) / orderAmountMinor));
}

/** Indian financial year ("2026-27") that a date falls in (April–March, IST). */
export function financialYearOf(date: Date): string {
  const ist = new Date(date.getTime() + 5.5 * 3_600_000);
  const y = ist.getUTCMonth() >= 3 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}
