import { http } from './index';

/**
 * Creator monetisation: status and commission rate, wallet, ledger, KYC and
 * withdrawals (docs/api/wallet.md). Every amount is in paise and every rate,
 * balance and status comes from the server; the app never derives them.
 */

export type CreatorEligibility = 'notApplied' | 'pending' | 'approved' | 'suspended';
export type KycStatus = 'notSubmitted' | 'pending' | 'verified' | 'rejected';
export type PayoutStatus = 'requested' | 'approved' | 'processing' | 'paid' | 'failed' | 'rejected' | 'cancelled';
export type PayoutBlocker = 'notApproved' | 'kycRequired' | 'payoutInProgress' | 'belowMinimum';
export type LedgerSource = 'subscription' | 'ads' | 'payout' | 'adjustment';

export interface Share {
  /** Percent kept by the platform. */
  platform: number;
  /** Percent paid to the creator. */
  creator: number;
}

export interface CommissionRates {
  programmeKey: string;
  programmeName: string;
  isFounding: boolean;
  joinedAt?: string;
  subscriptions: Share;
}

/** Only masked values: the server never returns a full PAN, account number or GSTIN. */
export interface KycInfo {
  status: KycStatus;
  legalName?: string;
  panLast4?: string;
  bankAccountLast4?: string;
  bankIfsc?: string;
  bankAccountName?: string;
  bankVerified: boolean;
  gstin?: string;
  submittedAt?: string;
  reviewedAt?: string;
  rejectionReason?: string;
}

export interface CreatorStatus {
  eligibility: CreatorEligibility;
  eligibilityNote?: string;
  approvedAt?: string;
  isFoundingCreator: boolean;
  commission: CommissionRates;
  /** False until the creator is attached to a programme: the rates are then the standard ones a new creator would get. */
  commissionConfirmed: boolean;
  kyc: KycInfo;
}

export interface Balances {
  currency: string;
  pendingMinor: number;
  availableMinor: number;
  paidOutMinor: number;
  bySource: { subscriptions: number; ads: number; adjustments: number };
  totalEarnedMinor: number;
}

export interface Payout {
  id: string;
  amountMinor: number;
  tdsMinor: number;
  netMinor: number;
  currency: string;
  status: PayoutStatus;
  financialYear: string;
  failureReason?: string;
  reviewNote?: string;
  utr?: string;
  requestedAt: string;
  reviewedAt?: string;
  processedAt?: string;
}

export interface Wallet {
  balances: Balances;
  minWithdrawalMinor: number;
  holdDays: number;
  canRequestPayout: boolean;
  payoutBlockers: PayoutBlocker[];
  openPayout?: Payout;
}

export interface LedgerEntry {
  id: string;
  type: 'earning' | 'release' | 'refundReversal' | 'chargebackReversal' | 'payoutHold' | 'payoutRelease' | 'payoutPaid' | 'adjustment' | (string & {});
  bucket: 'pending' | 'available' | 'paidOut' | (string & {});
  source: LedgerSource | (string & {});
  amountMinor: number;
  currency: string;
  grossMinor?: number;
  taxMinor?: number;
  commissionMinor?: number;
  commissionPercent?: number;
  description: string;
  availableAt?: string;
  createdAt: string;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface KycSubmission {
  legalName: string;
  pan: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankAccountName: string;
  gstin?: string;
}

export const creatorApi = {
  apply: () => http.post<CreatorStatus>('/creator/apply'),
  me: () => http.get<CreatorStatus>('/creator/me'),
  wallet: () => http.get<Wallet>('/creator/wallet'),
  ledger: (params: { source?: LedgerSource; cursor?: string; limit?: number }) => http.get<Page<LedgerEntry>>('/creator/wallet/ledger', { query: { source: params.source, cursor: params.cursor, limit: params.limit ?? 30 } }),
  kyc: () => http.get<KycInfo>('/creator/kyc'),
  submitKyc: (body: KycSubmission) => http.put<KycInfo>('/creator/kyc', body),
  payouts: (params: { cursor?: string; limit?: number } = {}) => http.get<Page<Payout>>('/creator/payouts', { query: { cursor: params.cursor, limit: params.limit ?? 20 } }),
  requestPayout: (amountMinor: number) => http.post<Payout>('/creator/payouts', { amountMinor }),
  cancelPayout: (id: string) => http.post<Payout>(`/creator/payouts/${id}/cancel`),
};
