import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { toUserSummary, type UserSummaryDto, userSummarySelect } from '../../common/dto/shared.js';
import { createdAtCursorOf, createdAtCursorWhere, type Page, type PageQuery, toPage } from '../../common/http/pagination.js';
import { enumToApi } from '../../common/http/schemas.js';
import { PrismaService, type Tx } from '../../common/prisma/prisma.service.js';
import { type PaymentOrder, type PaymentPurpose, Prisma, type Refund } from '../../generated/prisma/client.js';
import { LedgerService } from './ledger.service.js';
import { includedTax } from './money.js';
import { buildMockWebhook } from './providers/mock.provider.js';
import { PAYMENT_PROVIDER, type PaymentProvider, type PayoutEvent, type ProviderEvent, WebhookSignatureError } from './providers/payment-provider.js';
import { SettingsService } from './settings.service.js';

/** Runs after the transaction commits: notifications, realtime. Never money. */
export type AfterCommit = () => void | Promise<void>;

/**
 * What a feature does when the money for one of its orders moves. Every
 * method runs INSIDE the transaction that records the payment, so the
 * feature's state and the ledger change together or not at all.
 */
export interface PaymentHandler {
  onPaid(tx: Tx, order: PaymentOrder, info: { renewal: boolean; period?: { start: Date; end: Date } }): Promise<AfterCommit | void>;
  /** The creator's ledger reversal is already written when this runs. */
  onRefunded?(tx: Tx, order: PaymentOrder, info: { amountMinor: number; full: boolean; chargeback: boolean }): Promise<AfterCommit | void>;
  onFailed?(tx: Tx, order: PaymentOrder): Promise<AfterCommit | void>;
  /** Recurring mandate ended at the provider (SUBSCRIPTION purpose only). */
  onSubscriptionEnded?(tx: Tx, subscriptionId: string, reason: 'cancelled' | 'halted' | 'completed'): Promise<AfterCommit | void>;
}

export type PayoutEventHandler = (tx: Tx, event: PayoutEvent) => Promise<AfterCommit | void>;

export interface PaymentOrderDto {
  id: string;
  purpose: string;
  referenceType: string;
  referenceId: string;
  amountMinor: number;
  taxMinor: number;
  refundedMinor: number;
  currency: string;
  status: string;
  provider: string;
  creator?: UserSummaryDto;
  paidAt?: string;
  createdAt: string;
}

type OrderWithCreator = PaymentOrder & { creator?: Prisma.UserGetPayload<{ select: typeof userSummarySelect }> | null };

export function toPaymentOrderDto(o: OrderWithCreator): PaymentOrderDto {
  return {
    id: o.id,
    purpose: enumToApi(o.purpose),
    referenceType: o.referenceType,
    referenceId: o.referenceId,
    amountMinor: o.amountMinor,
    taxMinor: o.taxMinor,
    refundedMinor: o.refundedMinor,
    currency: o.currency,
    status: enumToApi(o.status),
    provider: o.provider,
    creator: o.creator ? toUserSummary(o.creator) : undefined,
    paidAt: o.paidAt?.toISOString(),
    createdAt: o.createdAt.toISOString(),
  };
}

export interface CreateOrderInput {
  payerId: string;
  creatorId: string;
  purpose: PaymentPurpose;
  referenceType: string;
  referenceId: string;
  amountMinor: number;
  /** From the client's `Idempotency-Key`; retries with the same key return the same order. */
  idempotencyKey: string;
  description: string;
  /** Set for the first charge of a monthly subscription. */
  recurring?: { subscriptionId: string };
  /** When false no GST is carved out of the amount (default: the `tax.gstBps` setting applies). */
  taxInclusive?: boolean;
  metadata?: Record<string, unknown>;
}

export interface CreatedOrder {
  order: PaymentOrderDto;
  /** Parameters for the gateway's checkout on the client. */
  checkout: Record<string, unknown>;
  providerSubscriptionId?: string;
  /** True when this call returned an order created by an earlier call with the same key. */
  reused: boolean;
}

/**
 * Collecting money. An order becomes PAID only here, only from a provider
 * webhook whose signature was verified, at most once per provider event, and
 * in one database transaction with the feature's own state change and the
 * creator's ledger entry.
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly handlers = new Map<PaymentPurpose, PaymentHandler>();
  private payoutHandler?: PayoutEventHandler;

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly settings: SettingsService,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider | null,
  ) {}

  /** Feature modules call this in `onModuleInit`. */
  registerHandler(purpose: PaymentPurpose, handler: PaymentHandler): void {
    this.handlers.set(purpose, handler);
  }

  registerPayoutHandler(handler: PayoutEventHandler): void {
    this.payoutHandler = handler;
  }

  get providerName(): string {
    return this.provider?.name ?? 'none';
  }

  get isMock(): boolean {
    return this.provider?.name === 'mock';
  }

  private requireProvider(): PaymentProvider {
    if (!this.provider) throw new ServiceUnavailableException('Payments are not available yet');
    return this.provider;
  }

  /* ───────────── Creating orders ───────────── */

  async createOrder(input: CreateOrderInput): Promise<CreatedOrder> {
    const provider = this.requireProvider();
    if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) throw new BadRequestException('Invalid amount');
    if (input.payerId === input.creatorId) throw new BadRequestException('You cannot pay yourself');

    const existing = await this.prisma.paymentOrder.findUnique({ where: { payerId_idempotencyKey: { payerId: input.payerId, idempotencyKey: input.idempotencyKey } } });
    if (existing) {
      if (existing.referenceType !== input.referenceType || existing.referenceId !== input.referenceId || existing.amountMinor !== input.amountMinor) {
        throw new ConflictException('This Idempotency-Key was already used for a different payment');
      }
      const meta = existing.metadata as Record<string, unknown>;
      return { order: toPaymentOrderDto(existing), checkout: (meta.checkout as Record<string, unknown>) ?? {}, providerSubscriptionId: meta.providerSubscriptionId as string | undefined, reused: true };
    }

    const gstBps = input.taxInclusive === false ? 0 : await this.settings.get('tax.gstBps');
    let order: PaymentOrder;
    try {
      order = await this.prisma.paymentOrder.create({
        data: {
          payerId: input.payerId,
          creatorId: input.creatorId,
          purpose: input.purpose,
          referenceType: input.referenceType,
          referenceId: input.referenceId,
          amountMinor: input.amountMinor,
          taxMinor: includedTax(input.amountMinor, gstBps),
          provider: provider.name,
          idempotencyKey: input.idempotencyKey,
          metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
        },
      });
    } catch (e) {
      // Two identical requests raced: the other one created the order.
      if ((e as { code?: string }).code === 'P2002') return this.createOrder(input);
      throw e;
    }

    try {
      const args = { orderId: order.id, amountMinor: order.amountMinor, currency: order.currency, description: input.description };
      const created = input.recurring ? await provider.createSubscription({ ...args, subscriptionId: input.recurring.subscriptionId }) : await provider.createOrder(args);
      const providerSubscriptionId = 'providerSubscriptionId' in created ? (created.providerSubscriptionId as string) : undefined;
      order = await this.prisma.paymentOrder.update({
        where: { id: order.id },
        data: { providerOrderId: created.providerOrderId, metadata: { ...(input.metadata ?? {}), checkout: created.checkout, providerSubscriptionId } as Prisma.InputJsonValue },
      });
      return { order: toPaymentOrderDto(order), checkout: created.checkout, providerSubscriptionId, reused: false };
    } catch (e) {
      await this.prisma.paymentOrder.update({ where: { id: order.id }, data: { status: 'FAILED', failureReason: 'The payment provider did not accept the order' } }).catch(() => undefined);
      throw e;
    }
  }

  async cancelProviderSubscription(providerSubscriptionId: string): Promise<void> {
    await this.requireProvider().cancelSubscription(providerSubscriptionId);
  }

  /* ───────────── Webhooks ───────────── */

  /** Entry point for `POST /payments/webhooks/:provider`. Returns how many events changed something. */
  async handleWebhook(providerName: string, rawBody: Buffer | undefined, headers: Record<string, string | string[] | undefined>): Promise<{ received: number; processed: number }> {
    if (!this.provider || this.provider.name !== providerName) throw new NotFoundException();
    if (!rawBody || rawBody.length === 0) throw new BadRequestException('Empty body');
    let events: ProviderEvent[];
    try {
      events = this.provider.parseWebhook(rawBody, headers);
    } catch (e) {
      if (e instanceof WebhookSignatureError) throw new UnauthorizedException('Invalid webhook signature');
      throw new BadRequestException('Malformed webhook');
    }
    let processed = 0;
    // Any failure propagates as a 5xx so the provider retries; the event row rolls back with its transaction.
    for (const event of events) if (await this.processEvent(event)) processed++;
    return { received: events.length, processed };
  }

  /** Applies one verified provider event exactly once. Returns false for duplicates and events that change nothing. */
  async processEvent(event: ProviderEvent): Promise<boolean> {
    const provider = this.requireProvider();
    const after: AfterCommit[] = [];
    const push = (cb: AfterCommit | void) => {
      if (cb) after.push(cb);
    };

    const outcome = await this.prisma.$transaction(
      async (tx) => {
        const inserted = await tx.$executeRaw`
          INSERT INTO "payment_webhook_events" ("id", "provider", "eventId", "type", "payload")
          VALUES (gen_random_uuid(), ${provider.name}, ${event.eventId}, ${event.rawType}, ${JSON.stringify(event)}::jsonb)
          ON CONFLICT ("provider", "eventId") DO NOTHING`;
        if (inserted === 0) return 'duplicate' as const;
        const changed = await this.apply(tx, provider.name, event, push);
        if (!changed) await tx.paymentWebhookEvent.update({ where: { provider_eventId: { provider: provider.name, eventId: event.eventId } }, data: { outcome: 'ignored' } });
        return changed ? ('processed' as const) : ('ignored' as const);
      },
      { timeout: 20_000 },
    );

    if (outcome !== 'processed') return false;
    for (const cb of after) {
      try {
        await cb();
      } catch (e) {
        this.logger.warn(`after-payment hook failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return true;
  }

  private async lockOrder(tx: Tx, where: Prisma.Sql): Promise<PaymentOrder | null> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "payment_orders" WHERE ${where} FOR UPDATE`;
    return rows[0] ? tx.paymentOrder.findUnique({ where: { id: rows[0].id } }) : null;
  }

  private async apply(tx: Tx, providerName: string, event: ProviderEvent, push: (cb: AfterCommit | void) => void): Promise<boolean> {
    const P = Prisma;
    switch (event.kind) {
      case 'ignored':
        return false;

      case 'payment.captured': {
        const order = await this.lockOrder(tx, P.sql`"provider" = ${providerName} AND "providerOrderId" = ${event.providerOrderId}`);
        if (!order || order.status !== 'CREATED') return false;
        if (event.amountMinor !== order.amountMinor) {
          this.logger.warn(`payment for order ${order.id} has the wrong amount; not fulfilled`);
          await tx.paymentOrder.update({ where: { id: order.id }, data: { status: 'FAILED', failureReason: 'Captured amount does not match the order' } });
          return true;
        }
        const paid = await tx.paymentOrder.update({ where: { id: order.id }, data: { status: 'PAID', providerPaymentId: event.providerPaymentId, feeMinor: Math.min(event.feeMinor, order.amountMinor), paidAt: new Date() } });
        push(await this.handlerFor(paid.purpose).onPaid(tx, paid, { renewal: false }));
        return true;
      }

      case 'payment.failed': {
        const order = await this.lockOrder(tx, P.sql`"provider" = ${providerName} AND "providerOrderId" = ${event.providerOrderId}`);
        if (!order || order.status !== 'CREATED') return false;
        const failed = await tx.paymentOrder.update({ where: { id: order.id }, data: { status: 'FAILED', failureReason: event.reason.slice(0, 300) } });
        push(await this.handlerFor(failed.purpose).onFailed?.(tx, failed));
        return true;
      }

      case 'subscription.charged': {
        const sub = await tx.subscription.findUnique({ where: { provider_providerSubscriptionId: { provider: providerName, providerSubscriptionId: event.providerSubscriptionId } } });
        if (!sub) return false;
        if (await tx.paymentOrder.findUnique({ where: { provider_providerPaymentId: { provider: providerName, providerPaymentId: event.providerPaymentId } } })) return false;
        if (event.amountMinor !== sub.priceMinor) {
          this.logger.warn(`charge for subscription ${sub.id} has the wrong amount; not fulfilled`);
          return false;
        }
        const period = { start: event.periodStart, end: event.periodEnd };
        const first = await this.lockOrder(tx, P.sql`"referenceType" = 'subscription' AND "referenceId" = ${sub.id} AND "status" = 'CREATED' AND "provider" = ${providerName} AND "metadata"->>'providerSubscriptionId' = ${event.providerSubscriptionId}`);
        const fee = Math.min(event.feeMinor, event.amountMinor);
        let paid: PaymentOrder;
        if (first) {
          paid = await tx.paymentOrder.update({ where: { id: first.id }, data: { status: 'PAID', providerPaymentId: event.providerPaymentId, feeMinor: fee, paidAt: new Date() } });
        } else {
          const gstBps = await this.settings.get('tax.gstBps', tx);
          paid = await tx.paymentOrder.create({
            data: {
              payerId: sub.subscriberId,
              creatorId: sub.creatorId,
              purpose: 'SUBSCRIPTION',
              referenceType: 'subscription',
              referenceId: sub.id,
              amountMinor: event.amountMinor,
              taxMinor: includedTax(event.amountMinor, gstBps),
              currency: sub.currency,
              status: 'PAID',
              provider: providerName,
              providerPaymentId: event.providerPaymentId,
              feeMinor: fee,
              idempotencyKey: `renewal:${event.providerPaymentId}`,
              metadata: { renewal: true, providerSubscriptionId: event.providerSubscriptionId },
              paidAt: new Date(),
            },
          });
        }
        push(await this.handlerFor('SUBSCRIPTION').onPaid(tx, paid, { renewal: !first, period }));
        return true;
      }

      case 'subscription.ended': {
        const sub = await tx.subscription.findUnique({ where: { provider_providerSubscriptionId: { provider: providerName, providerSubscriptionId: event.providerSubscriptionId } } });
        if (!sub) return false;
        push(await this.handlerFor('SUBSCRIPTION').onSubscriptionEnded?.(tx, sub.id, event.reason));
        return true;
      }

      case 'refund.processed': {
        const order = await this.lockOrder(tx, P.sql`"provider" = ${providerName} AND "providerPaymentId" = ${event.providerPaymentId}`);
        if (!order) return false;
        const known = await tx.refund.findFirst({ where: { paymentOrderId: order.id, providerRefundId: event.providerRefundId } });
        if (known?.status === 'PROCESSED') return false;
        const amount = Math.min(event.amountMinor, order.amountMinor - order.refundedMinor);
        if (amount <= 0) return false;
        await this.ledger.reverseForOrder(tx, { order, refundMinor: amount, kind: 'REFUND_REVERSAL', dedupeKey: `refund:${providerName}:${event.providerRefundId}`, description: 'Payment refunded' });
        const refunded = order.refundedMinor + amount;
        const updated = await tx.paymentOrder.update({ where: { id: order.id }, data: { refundedMinor: refunded, status: refunded >= order.amountMinor ? 'REFUNDED' : 'PARTIALLY_REFUNDED' } });
        if (known) await tx.refund.update({ where: { id: known.id }, data: { status: 'PROCESSED', processedAt: new Date() } });
        else await tx.refund.create({ data: { paymentOrderId: order.id, amountMinor: amount, reason: 'Refunded at the payment provider', status: 'PROCESSED', providerRefundId: event.providerRefundId, processedAt: new Date() } });
        push(await this.handlerFor(updated.purpose).onRefunded?.(tx, updated, { amountMinor: amount, full: refunded >= order.amountMinor, chargeback: false }));
        return true;
      }

      case 'dispute.opened': {
        const order = await this.lockOrder(tx, P.sql`"provider" = ${providerName} AND "providerPaymentId" = ${event.providerPaymentId}`);
        if (!order || (order.status !== 'PAID' && order.status !== 'PARTIALLY_REFUNDED')) return false;
        await tx.paymentOrder.update({ where: { id: order.id }, data: { status: 'DISPUTED' } });
        return true;
      }

      case 'dispute.won': {
        const order = await this.lockOrder(tx, P.sql`"provider" = ${providerName} AND "providerPaymentId" = ${event.providerPaymentId}`);
        if (!order || order.status !== 'DISPUTED') return false;
        await tx.paymentOrder.update({ where: { id: order.id }, data: { status: order.refundedMinor > 0 ? 'PARTIALLY_REFUNDED' : 'PAID' } });
        return true;
      }

      case 'dispute.lost': {
        const order = await this.lockOrder(tx, P.sql`"provider" = ${providerName} AND "providerPaymentId" = ${event.providerPaymentId}`);
        if (!order || order.status === 'CHARGEBACK' || order.status === 'REFUNDED' || order.status === 'CREATED' || order.status === 'FAILED') return false;
        const amount = order.amountMinor - order.refundedMinor;
        await this.ledger.reverseForOrder(tx, { order, refundMinor: amount, kind: 'CHARGEBACK_REVERSAL', dedupeKey: `chargeback:${order.id}`, description: 'Chargeback: the payer disputed this payment' });
        const updated = await tx.paymentOrder.update({ where: { id: order.id }, data: { refundedMinor: order.amountMinor, status: 'CHARGEBACK' } });
        push(await this.handlerFor(updated.purpose).onRefunded?.(tx, updated, { amountMinor: amount, full: true, chargeback: true }));
        return true;
      }

      case 'payout.processed':
      case 'payout.failed':
      case 'payout.reversed': {
        if (!this.payoutHandler) return false;
        push(await this.payoutHandler(tx, event));
        return true;
      }
    }
  }

  private handlerFor(purpose: PaymentPurpose): PaymentHandler {
    const h = this.handlers.get(purpose);
    if (!h) throw new Error(`No payment handler is registered for ${purpose}`);
    return h;
  }

  /* ───────────── Refunds ───────────── */

  /**
   * Asks the provider to refund part or all of a paid order. The creator's
   * earning is reversed when the provider confirms it (`refund.processed`).
   */
  async refund(input: { orderId: string; amountMinor?: number; reason: string; requestedById: string | null }): Promise<Refund> {
    const provider = this.requireProvider();
    const refund = await this.prisma.$transaction(async (tx) => {
      const P = Prisma;
      const order = await this.lockOrder(tx, P.sql`"id" = ${input.orderId}::uuid`);
      if (!order) throw new NotFoundException('Payment not found');
      if ((order.status !== 'PAID' && order.status !== 'PARTIALLY_REFUNDED') || !order.providerPaymentId) throw new ConflictException('This payment cannot be refunded');
      const pending = await tx.refund.aggregate({ where: { paymentOrderId: order.id, status: 'PENDING' }, _sum: { amountMinor: true } });
      const refundable = order.amountMinor - order.refundedMinor - (pending._sum.amountMinor ?? 0);
      const amount = input.amountMinor ?? refundable;
      if (amount <= 0 || amount > refundable) throw new BadRequestException('Refund amount exceeds what is left to refund');
      const row = await tx.refund.create({ data: { paymentOrderId: order.id, amountMinor: amount, reason: input.reason, requestedById: input.requestedById } });
      return { row, providerPaymentId: order.providerPaymentId };
    });

    try {
      const { providerRefundId } = await provider.refund({ providerPaymentId: refund.providerPaymentId, amountMinor: refund.row.amountMinor, refundId: refund.row.id });
      const updated = await this.prisma.refund.update({ where: { id: refund.row.id }, data: { providerRefundId } });
      if (this.isMock) {
        // The mock gateway confirms at once, through the same signed-webhook path as a real one.
        await this.deliverMock([{ kind: 'refund.processed', providerPaymentId: refund.providerPaymentId, providerRefundId, amountMinor: updated.amountMinor }]);
        return this.prisma.refund.findUniqueOrThrow({ where: { id: updated.id } });
      }
      return updated;
    } catch (e) {
      await this.prisma.refund.update({ where: { id: refund.row.id }, data: { status: 'FAILED' } }).catch(() => undefined);
      throw e;
    }
  }

  /* ───────────── Mock provider helpers (development and tests only) ───────────── */

  /** Sends events through the real webhook path, signed as the mock provider signs them. */
  async deliverMock(events: Record<string, unknown>[]): Promise<{ received: number; processed: number }> {
    if (!this.isMock) throw new NotFoundException();
    const { body, headers } = buildMockWebhook(events);
    return this.handleWebhook('mock', Buffer.from(body), headers);
  }

  /** Simulates the payer completing (or failing) checkout for one of their own orders. */
  async mockComplete(orderId: string, payerId: string, outcome: 'paid' | 'failed'): Promise<PaymentOrderDto> {
    if (!this.isMock) throw new NotFoundException();
    const order = await this.prisma.paymentOrder.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Payment not found');
    if (order.payerId !== payerId) throw new ForbiddenException();
    if (order.status === 'CREATED' && order.providerOrderId) {
      const meta = order.metadata as Record<string, unknown>;
      const fee = Math.round(order.amountMinor * 0.02);
      const providerPaymentId = `mock_pay_${order.id}`;
      if (outcome === 'failed') await this.deliverMock([{ kind: 'payment.failed', providerOrderId: order.providerOrderId, reason: 'Declined (test)' }]);
      else if (typeof meta.providerSubscriptionId === 'string') {
        const start = new Date();
        const end = new Date(start);
        end.setUTCMonth(end.getUTCMonth() + 1);
        await this.deliverMock([{ kind: 'subscription.charged', providerSubscriptionId: meta.providerSubscriptionId, providerPaymentId, amountMinor: order.amountMinor, feeMinor: fee, periodStart: start.toISOString(), periodEnd: end.toISOString() }]);
      } else await this.deliverMock([{ kind: 'payment.captured', providerOrderId: order.providerOrderId, providerPaymentId, amountMinor: order.amountMinor, feeMinor: fee }]);
    }
    return toPaymentOrderDto(await this.prisma.paymentOrder.findUniqueOrThrow({ where: { id: orderId } }));
  }

  /* ───────────── Reading ───────────── */

  async getMine(orderId: string, userId: string): Promise<PaymentOrderDto> {
    const order = await this.prisma.paymentOrder.findUnique({ where: { id: orderId }, include: { creator: { select: userSummarySelect } } });
    if (!order || order.payerId !== userId) throw new NotFoundException('Payment not found');
    return toPaymentOrderDto(order);
  }

  /** The caller's own payment history (never anyone else's). */
  async history(userId: string, page: PageQuery, filter: { purpose?: PaymentPurpose } = {}): Promise<Page<PaymentOrderDto>> {
    const rows = await this.prisma.paymentOrder.findMany({
      where: { payerId: userId, purpose: filter.purpose, status: { not: 'CREATED' }, ...createdAtCursorWhere(page.cursor) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
      include: { creator: { select: userSummarySelect } },
    });
    return toPage(rows, page.limit, createdAtCursorOf, toPaymentOrderDto);
  }
}
