import type { CreatorEligibility, KycStatus, LedgerEntry, PayoutBlocker, PayoutStatus } from '../../services/http/creator';

/**
 * Wording and validation for the creator screens. Pure TypeScript
 * (unit-tested). Nothing here computes money: the server decides balances,
 * rates and whether a withdrawal is allowed; the checks below only save a
 * round trip for obvious mistakes.
 */

type Tone = 'neutral' | 'accent' | 'info' | 'success' | 'warning' | 'danger';

export const ELIGIBILITY_LABEL: Record<CreatorEligibility, { label: string; tone: Tone }> = {
  notApplied: { label: 'Not applied', tone: 'neutral' },
  pending: { label: 'Under review', tone: 'warning' },
  approved: { label: 'Approved', tone: 'success' },
  suspended: { label: 'Suspended', tone: 'danger' },
};

export const KYC_LABEL: Record<KycStatus, { label: string; tone: Tone }> = {
  notSubmitted: { label: 'Not submitted', tone: 'neutral' },
  pending: { label: 'Under review', tone: 'warning' },
  verified: { label: 'Verified', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'danger' },
};

export const PAYOUT_LABEL: Record<PayoutStatus, { label: string; tone: Tone; note: string }> = {
  requested: { label: 'Requested', tone: 'warning', note: 'Waiting for review.' },
  approved: { label: 'Approved', tone: 'info', note: 'Approved. The bank transfer has not been confirmed yet.' },
  processing: { label: 'Processing', tone: 'info', note: 'Transfer started. It is complete only when the bank confirms it.' },
  paid: { label: 'Paid', tone: 'success', note: 'Confirmed by the payout provider.' },
  failed: { label: 'Failed', tone: 'danger', note: 'The transfer failed. The amount is back in your available balance.' },
  rejected: { label: 'Rejected', tone: 'danger', note: 'Not approved. The amount is back in your available balance.' },
  cancelled: { label: 'Cancelled', tone: 'neutral', note: 'You cancelled this request. The amount is back in your available balance.' },
};

export function payoutLabel(status: string) {
  return PAYOUT_LABEL[status as PayoutStatus] ?? { label: status, tone: 'neutral' as Tone, note: '' };
}

/** Plain-language reason for each server-reported blocker. Amounts are passed in already formatted. */
export function blockerText(blocker: PayoutBlocker | string, minWithdrawal: string): string {
  switch (blocker) {
    case 'notApproved':
      return 'Your account is not approved for creator monetisation.';
    case 'kycRequired':
      return 'Your PAN and bank details must be verified first.';
    case 'payoutInProgress':
      return 'You already have a withdrawal in progress.';
    case 'belowMinimum':
      return `Your available balance is below the minimum withdrawal of ${minWithdrawal}.`;
    default:
      return 'Withdrawals are not available right now.';
  }
}

export type AmountCheck = { ok: true } | { ok: false; reason: 'invalid' | 'belowMinimum' | 'aboveAvailable' };

/** Mirrors the server's rule (min ≤ amount ≤ available). The server still decides. */
export function checkWithdrawal(amountMinor: number | null, minWithdrawalMinor: number, availableMinor: number): AmountCheck {
  if (amountMinor == null || !Number.isInteger(amountMinor) || amountMinor <= 0) return { ok: false, reason: 'invalid' };
  if (amountMinor < minWithdrawalMinor) return { ok: false, reason: 'belowMinimum' };
  if (amountMinor > availableMinor) return { ok: false, reason: 'aboveAvailable' };
  return { ok: true };
}

/* ───────────── KYC format hints (same patterns as the API) ───────────── */

export const PAN_RE = /^[A-Z]{3}[ABCFGHLJPT][A-Z][0-9]{4}[A-Z]$/;
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const ACCOUNT_RE = /^[0-9]{9,18}$/;
export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export const normaliseCode = (s: string) => s.trim().toUpperCase();
export const normaliseAccount = (s: string) => s.replace(/\s+/g, '');

/* ───────────── Ledger rows ───────────── */

const TYPE_LABEL: Record<string, string> = {
  earning: 'Earning',
  release: 'Released to available',
  refundReversal: 'Refund',
  chargebackReversal: 'Chargeback',
  payoutHold: 'Withdrawal requested',
  payoutRelease: 'Withdrawal returned',
  payoutPaid: 'Withdrawal paid',
  adjustment: 'Adjustment',
};

const SOURCE_LABEL: Record<string, string> = {
  subscription: 'Subscriptions',
  ads: 'Ads',
  payout: 'Withdrawals',
  adjustment: 'Adjustments',
};

const BUCKET_LABEL: Record<string, string> = { pending: 'Pending', available: 'Available', paidOut: 'Paid out' };

export const ledgerTypeLabel = (type: string) => TYPE_LABEL[type] ?? type;
export const ledgerSourceLabel = (source: string) => SOURCE_LABEL[source] ?? source;
export const ledgerBucketLabel = (bucket: string) => BUCKET_LABEL[bucket] ?? bucket;

/** True for rows that carry the gross / tax / commission breakdown. */
export const hasBreakdown = (e: LedgerEntry) => e.grossMinor !== undefined && e.grossMinor !== 0;
