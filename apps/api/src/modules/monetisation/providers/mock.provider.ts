import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { env } from '../../../config/env.js';
import { type PaymentProvider, type PayoutProvider, type ProviderCheckout, type ProviderEvent, WebhookSignatureError } from './payment-provider.js';

export const MOCK_SIGNATURE_HEADER = 'x-mock-signature';

export function signMockWebhook(rawBody: string | Buffer): string {
  return createHmac('sha256', env.PAYMENTS_MOCK_WEBHOOK_SECRET).update(rawBody).digest('hex');
}

/** Body of a mock webhook: `{ id, events: [ProviderEvent without eventId/rawType] }`, dates as ISO strings. */
export function buildMockWebhook(events: Record<string, unknown>[]): { body: string; headers: Record<string, string> } {
  const body = JSON.stringify({ id: `mockevt_${randomUUID()}`, events });
  return { body, headers: { [MOCK_SIGNATURE_HEADER]: signMockWebhook(body), 'content-type': 'application/json' } };
}

/**
 * Development and test gateway. It moves no money and is refused in
 * production (see config/env.ts). Its webhooks are signed and verified exactly
 * like a real provider's, so the whole confirmation path is exercised.
 */
export class MockPaymentProvider implements PaymentProvider, PayoutProvider {
  readonly name = 'mock';

  async createOrder(input: { orderId: string }): Promise<ProviderCheckout> {
    const providerOrderId = `mock_order_${input.orderId}`;
    return { providerOrderId, checkout: { provider: 'mock', providerOrderId, testMode: true } };
  }

  async createSubscription(input: { orderId: string; subscriptionId: string }): Promise<ProviderCheckout & { providerSubscriptionId: string }> {
    const providerOrderId = `mock_order_${input.orderId}`;
    const providerSubscriptionId = `mock_sub_${input.subscriptionId}_${randomUUID().slice(0, 8)}`;
    return { providerOrderId, providerSubscriptionId, checkout: { provider: 'mock', providerOrderId, providerSubscriptionId, testMode: true } };
  }

  async cancelSubscription(): Promise<void> {}

  async refund(input: { refundId: string }): Promise<{ providerRefundId: string }> {
    return { providerRefundId: `mock_refund_${input.refundId}` };
  }

  async createPayout(input: { payoutRequestId: string }): Promise<{ providerPayoutId: string; beneficiaryId: string }> {
    return { providerPayoutId: `mock_payout_${input.payoutRequestId}_${randomUUID().slice(0, 8)}`, beneficiaryId: 'mock_beneficiary' };
  }

  parseWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): ProviderEvent[] {
    const given = headers[MOCK_SIGNATURE_HEADER];
    const expected = signMockWebhook(rawBody);
    if (typeof given !== 'string' || given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) throw new WebhookSignatureError('bad signature');
    const parsed = JSON.parse(rawBody.toString('utf8')) as { id: string; events: Record<string, unknown>[] };
    return parsed.events.map((e, i) => {
      const event = { ...e, eventId: `${parsed.id}:${i}`, rawType: `mock.${String(e.kind)}` } as Record<string, unknown>;
      if (typeof event.periodStart === 'string') event.periodStart = new Date(event.periodStart);
      if (typeof event.periodEnd === 'string') event.periodEnd = new Date(event.periodEnd);
      return event as unknown as ProviderEvent;
    });
  }
}
