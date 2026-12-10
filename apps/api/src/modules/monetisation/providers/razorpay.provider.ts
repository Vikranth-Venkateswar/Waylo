import { createHmac, timingSafeEqual } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import { type PaymentProvider, type PayoutProvider, type ProviderCheckout, type ProviderEvent, WebhookSignatureError } from './payment-provider.js';

interface Config {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  /** RazorpayX account that payouts are debited from. */
  accountNumber?: string;
}

type Json = Record<string, any>;

/**
 * Razorpay (orders, subscriptions, refunds, webhooks) and RazorpayX (payouts).
 *
 * NOT YET EXERCISED AGAINST RAZORPAY: no account or keys existed when this was
 * written. Request and webhook shapes follow Razorpay's public API reference;
 * run the sandbox checklist in docs/MONETISATION.md before accepting money.
 */
export class RazorpayProvider implements PaymentProvider, PayoutProvider {
  readonly name = 'razorpay';

  constructor(
    private readonly config: Config,
    private readonly baseUrl = 'https://api.razorpay.com/v1',
  ) {}

  private async call(method: 'GET' | 'POST', path: string, body?: Json, headers: Record<string, string> = {}): Promise<Json> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Basic ${Buffer.from(`${this.config.keyId}:${this.config.keySecret}`).toString('base64')}`,
        'content-type': 'application/json',
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as Json;
    if (!res.ok) throw new ServiceUnavailableException(`Payment provider error (${res.status}): ${json?.error?.description ?? 'request failed'}`);
    return json;
  }

  async createOrder(input: { orderId: string; amountMinor: number; currency: string; description: string }): Promise<ProviderCheckout> {
    const order = await this.call('POST', '/orders', { amount: input.amountMinor, currency: input.currency, receipt: input.orderId, notes: { waylo_order_id: input.orderId } });
    return { providerOrderId: order.id, checkout: { provider: 'razorpay', keyId: this.config.keyId, orderId: order.id, amountMinor: input.amountMinor, currency: input.currency, description: input.description } };
  }

  async createSubscription(input: { orderId: string; subscriptionId: string; amountMinor: number; currency: string; description: string }): Promise<ProviderCheckout & { providerSubscriptionId: string }> {
    const plan = await this.call('POST', '/plans', { period: 'monthly', interval: 1, item: { name: input.description.slice(0, 80), amount: input.amountMinor, currency: input.currency } });
    // total_count is mandatory; 120 monthly cycles = ten years, cancelled earlier by either side.
    const sub = await this.call('POST', '/subscriptions', { plan_id: plan.id, total_count: 120, customer_notify: 1, notes: { waylo_order_id: input.orderId, waylo_subscription_id: input.subscriptionId } });
    return {
      providerOrderId: `sub_first_${sub.id}`,
      providerSubscriptionId: sub.id,
      checkout: { provider: 'razorpay', keyId: this.config.keyId, subscriptionId: sub.id, amountMinor: input.amountMinor, currency: input.currency, description: input.description },
    };
  }

  async cancelSubscription(providerSubscriptionId: string): Promise<void> {
    await this.call('POST', `/subscriptions/${encodeURIComponent(providerSubscriptionId)}/cancel`, { cancel_at_cycle_end: 1 });
  }

  async refund(input: { providerPaymentId: string; amountMinor: number; refundId: string }): Promise<{ providerRefundId: string }> {
    const r = await this.call('POST', `/payments/${encodeURIComponent(input.providerPaymentId)}/refund`, { amount: input.amountMinor, notes: { waylo_refund_id: input.refundId } });
    return { providerRefundId: r.id };
  }

  async createPayout(input: { payoutRequestId: string; amountMinor: number; currency: string; beneficiary: { name: string; accountNumber: string; ifsc: string; beneficiaryId: string | null } }): Promise<{ providerPayoutId: string; beneficiaryId?: string; raw?: unknown }> {
    if (!this.config.accountNumber) throw new ServiceUnavailableException('Payouts are not configured');
    let fundAccountId = input.beneficiary.beneficiaryId;
    if (!fundAccountId) {
      const contact = await this.call('POST', '/contacts', { name: input.beneficiary.name, type: 'vendor', reference_id: input.payoutRequestId });
      const fund = await this.call('POST', '/fund_accounts', {
        contact_id: contact.id,
        account_type: 'bank_account',
        bank_account: { name: input.beneficiary.name, ifsc: input.beneficiary.ifsc, account_number: input.beneficiary.accountNumber },
      });
      fundAccountId = fund.id as string;
    }
    const payout = await this.call(
      'POST',
      '/payouts',
      { account_number: this.config.accountNumber, fund_account_id: fundAccountId, amount: input.amountMinor, currency: input.currency, mode: 'IMPS', purpose: 'payout', queue_if_low_balance: true, reference_id: input.payoutRequestId },
      // Razorpay's own idempotency: a retried request never creates a second transfer.
      { 'X-Payout-Idempotency': input.payoutRequestId },
    );
    return { providerPayoutId: payout.id, beneficiaryId: fundAccountId, raw: { status: payout.status } };
  }

  parseWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): ProviderEvent[] {
    const given = headers['x-razorpay-signature'];
    const expected = createHmac('sha256', this.config.webhookSecret).update(rawBody).digest('hex');
    if (typeof given !== 'string' || given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) throw new WebhookSignatureError('bad signature');

    const body = JSON.parse(rawBody.toString('utf8')) as Json;
    const rawType = String(body.event ?? '');
    const headerId = headers['x-razorpay-event-id'];
    const payment = body.payload?.payment?.entity as Json | undefined;
    const eventId = typeof headerId === 'string' && headerId ? headerId : `${rawType}:${payment?.id ?? body.payload?.refund?.entity?.id ?? body.payload?.payout?.entity?.id ?? body.created_at}`;
    const base = { eventId, rawType };
    const fee = (p?: Json) => Number(p?.fee ?? 0);

    switch (rawType) {
      case 'payment.captured':
        // The first charge of a subscription has no order of ours; `subscription.charged` covers it.
        if (!payment?.order_id || payment.subscription_id) return [{ ...base, kind: 'ignored' }];
        return [{ ...base, kind: 'payment.captured', providerOrderId: payment.order_id, providerPaymentId: payment.id, amountMinor: Number(payment.amount), feeMinor: fee(payment) }];
      case 'payment.failed':
        if (!payment?.order_id) return [{ ...base, kind: 'ignored' }];
        return [{ ...base, kind: 'payment.failed', providerOrderId: payment.order_id, reason: String(payment.error_description ?? 'failed') }];
      case 'subscription.charged': {
        const sub = body.payload?.subscription?.entity as Json;
        return [
          {
            ...base,
            kind: 'subscription.charged',
            providerSubscriptionId: sub.id,
            providerPaymentId: payment!.id,
            amountMinor: Number(payment!.amount),
            feeMinor: fee(payment),
            periodStart: new Date(Number(sub.current_start) * 1000),
            periodEnd: new Date(Number(sub.current_end) * 1000),
          },
        ];
      }
      case 'subscription.cancelled':
      case 'subscription.halted':
      case 'subscription.completed':
        return [{ ...base, kind: 'subscription.ended', providerSubscriptionId: body.payload.subscription.entity.id, reason: rawType.split('.')[1] as 'cancelled' | 'halted' | 'completed' }];
      case 'refund.processed': {
        const refund = body.payload.refund.entity as Json;
        return [{ ...base, kind: 'refund.processed', providerPaymentId: refund.payment_id, providerRefundId: refund.id, amountMinor: Number(refund.amount) }];
      }
      case 'payment.dispute.created':
      case 'payment.dispute.won':
      case 'payment.dispute.lost': {
        const dispute = body.payload.dispute.entity as Json;
        const kind = rawType.endsWith('created') ? 'dispute.opened' : rawType.endsWith('won') ? 'dispute.won' : 'dispute.lost';
        return [{ ...base, kind, providerPaymentId: dispute.payment_id, amountMinor: Number(dispute.amount) }];
      }
      case 'payout.processed':
      case 'payout.failed':
      case 'payout.reversed': {
        const payout = body.payload.payout.entity as Json;
        return [{ ...base, kind: rawType as 'payout.processed', providerPayoutId: payout.id, referenceId: typeof payout.reference_id === 'string' ? payout.reference_id : undefined, utr: payout.utr ?? undefined, reason: payout.status_details?.description ?? payout.failure_reason ?? undefined }];
      }
      default:
        return [{ ...base, kind: 'ignored' }];
    }
  }
}
