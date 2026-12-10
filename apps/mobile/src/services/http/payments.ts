import { uid } from '../../utils/format';
import { http } from './index';
import type { UserSummaryDto } from './dto';

/**
 * Payments as the app sees them (apps/api/src/modules/monetisation).
 *
 * The rule every paid feature follows: a client never decides that something
 * was paid. Creating a subscription payment
 * returns `{ order, checkout }`; the gateway confirms to the SERVER by signed
 * webhook; the app then re-reads the order (or the thing it paid for).
 * `CheckoutSheet` (src/components) drives that for every feature.
 */
export interface PaymentOrderDto {
  id: string;
  /** subscription */
  purpose: string;
  referenceType: string;
  referenceId: string;
  amountMinor: number;
  taxMinor: number;
  refundedMinor: number;
  currency: string;
  /** created | paid | failed | partiallyRefunded | refunded | disputed | chargeback */
  status: string;
  provider: string;
  creator?: UserSummaryDto;
  paidAt?: string;
  createdAt: string;
}

/** What every "start a payment" endpoint returns under `payment`. */
export interface CreatedPayment {
  order: PaymentOrderDto;
  /** Parameters for the gateway's checkout. `testMode: true` from the mock provider. */
  checkout: Record<string, unknown>;
  providerSubscriptionId?: string;
  reused?: boolean;
}

export interface PaymentsConfig {
  /** none | mock | razorpay */
  provider: string;
  enabled: boolean;
  /** True with the development provider: nothing is charged. */
  testMode: boolean;
}

/** A fresh `Idempotency-Key`. Make one per purchase attempt and reuse it when retrying that same attempt. */
export const newIdempotencyKey = (): string => `${uid('pay')}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export const idempotencyHeader = (key: string) => ({ headers: { 'Idempotency-Key': key } });

export const paymentsApi = {
  config: () => http.get<PaymentsConfig>('/payments/config'),
  get: (orderId: string) => http.get<PaymentOrderDto>(`/payments/${orderId}`),
  mine: (query: { purpose?: 'subscription'; cursor?: string; limit?: number } = {}) =>
    http.get<{ items: PaymentOrderDto[]; nextCursor: string | null }>('/payments/mine', { query }),
  /** Development provider only (404 otherwise): stands in for the gateway's checkout. The server still confirms through its webhook path. */
  mockComplete: (orderId: string, outcome: 'paid' | 'failed' = 'paid') => http.post<PaymentOrderDto>(`/payments/${orderId}/mock-complete`, { outcome }),
};

export const isPaid = (order: Pick<PaymentOrderDto, 'status'>) => order.status === 'paid';
