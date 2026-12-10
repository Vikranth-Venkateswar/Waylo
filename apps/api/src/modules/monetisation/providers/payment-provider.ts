/**
 * What the API needs from a payment gateway. Implementations: `mock`
 * (development and tests, moves no money) and `razorpay`.
 *
 * A provider never decides that something was paid on the strength of a
 * client call: the only source of truth is a webhook whose signature
 * `parseWebhook` has verified.
 */
export interface PaymentProvider {
  readonly name: string;

  /** Creates a one-time order at the gateway. */
  createOrder(input: { orderId: string; amountMinor: number; currency: string; description: string }): Promise<ProviderCheckout>;

  /** Creates a monthly recurring mandate at the gateway. The first charge is confirmed by webhook like every other. */
  createSubscription(input: { orderId: string; subscriptionId: string; amountMinor: number; currency: string; description: string }): Promise<ProviderCheckout & { providerSubscriptionId: string }>;

  /** Stops future renewals. The current period stays paid. */
  cancelSubscription(providerSubscriptionId: string): Promise<void>;

  /** Asks the gateway to refund a captured payment. Completion arrives as a `refund.processed` webhook. */
  refund(input: { providerPaymentId: string; amountMinor: number; refundId: string }): Promise<{ providerRefundId: string }>;

  /**
   * Verifies the signature over the raw request body and returns the events it
   * carries in the API's own vocabulary. Throws `WebhookSignatureError` when
   * the signature is missing or wrong.
   */
  parseWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): ProviderEvent[];
}

export interface ProviderCheckout {
  providerOrderId: string;
  /** Parameters the client hands to the gateway's checkout SDK. Never contains a secret. */
  checkout: Record<string, unknown>;
}

export class WebhookSignatureError extends Error {}

interface Base {
  /** Unique id of the delivery at the provider; processing is idempotent on it. */
  eventId: string;
  /** The provider's own event name, kept for the record. */
  rawType: string;
}

export type ProviderEvent =
  | (Base & { kind: 'payment.captured'; providerOrderId: string; providerPaymentId: string; amountMinor: number; feeMinor: number })
  | (Base & { kind: 'payment.failed'; providerOrderId: string; reason: string })
  | (Base & { kind: 'subscription.charged'; providerSubscriptionId: string; providerPaymentId: string; amountMinor: number; feeMinor: number; periodStart: Date; periodEnd: Date })
  | (Base & { kind: 'subscription.ended'; providerSubscriptionId: string; reason: 'cancelled' | 'halted' | 'completed' })
  | (Base & { kind: 'refund.processed'; providerPaymentId: string; providerRefundId: string; amountMinor: number })
  | (Base & { kind: 'dispute.opened' | 'dispute.won' | 'dispute.lost'; providerPaymentId: string; amountMinor: number })
  | (Base & { kind: 'payout.processed' | 'payout.failed' | 'payout.reversed'; providerPayoutId: string; /** Our payout request id, when the provider echoes it back. */ referenceId?: string; utr?: string; reason?: string })
  | (Base & { kind: 'ignored' });

export type PayoutEvent = Extract<ProviderEvent, { kind: 'payout.processed' | 'payout.failed' | 'payout.reversed' }>;

/** What the API needs from a payout (bank transfer) provider. */
export interface PayoutProvider {
  readonly name: string;
  /** Starts a bank transfer. Completion arrives as a `payout.*` webhook on the payments webhook endpoint. */
  createPayout(input: { payoutRequestId: string; amountMinor: number; currency: string; beneficiary: { name: string; accountNumber: string; ifsc: string; beneficiaryId: string | null } }): Promise<{ providerPayoutId: string; beneficiaryId?: string; raw?: unknown }>;
}

export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');
export const PAYOUT_PROVIDER = Symbol('PAYOUT_PROVIDER');
