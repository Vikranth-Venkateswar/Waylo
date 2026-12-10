import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, type OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Interval } from '@nestjs/schedule';
import { AccessService } from '../../common/access/access.service.js';
import { toUserSummary, type UserSummaryDto, userSummarySelect } from '../../common/dto/shared.js';
import { decodeCursor, type Page, type PageQuery, toPage } from '../../common/http/pagination.js';
import { enumToApi } from '../../common/http/schemas.js';
import { PrismaService, type Tx } from '../../common/prisma/prisma.service.js';
import type { PaymentOrder, Prisma, Subscription, SubscriptionPlan, SubscriptionStatus } from '../../generated/prisma/client.js';
import { CreatorsService } from '../monetisation/creators.service.js';
import { LedgerService } from '../monetisation/ledger.service.js';
import { type AfterCommit, type CreatedOrder, type PaymentHandler, PaymentsService } from '../monetisation/payments.service.js';
import { SettingsService } from '../monetisation/settings.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { activeSubscriptionWhere, EntitlementsService, RENEWAL_GRACE_MS } from './entitlements.service.js';
import type { UpdatePlanInput } from './subscriptions.schemas.js';

type Db = Tx | PrismaService;

export interface PlanDto {
  creatorId: string;
  enabled: boolean;
  priceMinor: number;
  currency: string;
  period: 'month';
  benefits: string;
}

/** What a creator sees when managing their own plan. */
export interface OwnPlanDto extends PlanDto {
  /** False until the creator has saved a plan. */
  configured: boolean;
  /** May this account offer subscriptions at all (creator approval + platform switch)? */
  eligible: boolean;
  limits: { minPriceMinor: number; maxPriceMinor: number };
  /** Shown beside the price field. */
  priceChangeRule: string;
}

/** The viewer's own relationship to a creator's plan. */
export interface ViewerSubscriptionDto {
  id: string;
  status: string;
  /** True while exclusive content is unlocked. */
  active: boolean;
  priceMinor: number;
  currency: string;
  currentPeriodEnd?: string;
  /** When true the subscription will not renew; access lasts until `currentPeriodEnd`. */
  cancelAtPeriodEnd: boolean;
}

/** What anyone sees on a creator's profile. `plan` is absent when the creator is not accepting subscribers. */
export interface PlanSummaryDto {
  creatorId: string;
  plan?: PlanDto;
  subscription?: ViewerSubscriptionDto;
  /** Should the profile show a Subscribe button to this viewer? */
  canSubscribe: boolean;
}

export interface SubscriptionDto extends ViewerSubscriptionDto {
  creator: UserSummaryDto;
  startedAt?: string;
  cancelledAt?: string;
  endedAt?: string;
  /** Next charge date when renewing, otherwise undefined. */
  renewsAt?: string;
  /** Price a new subscriber pays today; differs from `priceMinor` after the creator changed the price. */
  currentPlanPriceMinor?: number;
}

export interface SubscriberDto {
  id: string;
  subscriber: UserSummaryDto;
  status: string;
  active: boolean;
  priceMinor: number;
  currency: string;
  startedAt?: string;
  currentPeriodEnd?: string;
  cancelAtPeriodEnd: boolean;
  endedAt?: string;
}

export interface SubscriberStatsDto {
  currency: string;
  /** Everyone who has ever paid. */
  totalSubscribers: number;
  activeSubscribers: number;
  newSubscribers30d: number;
  /** Gross monthly price of active subscriptions that will renew, before tax and commission. */
  monthlyRecurringRevenueMinor: number;
  /** Still active but will not renew. */
  cancellingSubscribers: number;
  cancelledSubscriptions: number;
  expiredSubscriptions: number;
}

export const PRICE_CHANGE_RULE = 'A new price applies to new subscribers only. Existing subscribers keep the price they joined at until they cancel and subscribe again.';

const conflict = (code: string, message: string, extra: Record<string, unknown> = {}) => new ConflictException({ statusCode: 409, error: 'Conflict', code, message, ...extra });
const forbidden = (code: string, message: string) => new ForbiddenException({ statusCode: 403, error: 'Forbidden', code, message });
const bad = (code: string, message: string, extra: Record<string, unknown> = {}) => new BadRequestException({ statusCode: 400, error: 'Bad Request', code, message, ...extra });

const subscriptionInclude = { creator: { select: userSummarySelect }, subscriber: { select: userSummarySelect }, plan: { select: { priceMinor: true, enabled: true } } } satisfies Prisma.SubscriptionInclude;
type SubscriptionRow = Prisma.SubscriptionGetPayload<{ include: typeof subscriptionInclude }>;

/** Same rule as `activeSubscriptionWhere`, for a row already in memory. */
export function hasAccess(s: Pick<Subscription, 'status' | 'currentPeriodEnd' | 'cancelAtPeriodEnd'>, now = new Date()): boolean {
  if (!s.currentPeriodEnd) return false;
  const end = s.currentPeriodEnd.getTime();
  if ((s.status === 'ACTIVE' || s.status === 'PAST_DUE') && end > now.getTime()) return true;
  return s.status === 'ACTIVE' && !s.cancelAtPeriodEnd && end > now.getTime() - RENEWAL_GRACE_MS;
}

function toPlanDto(p: SubscriptionPlan): PlanDto {
  return { creatorId: p.creatorId, enabled: p.enabled, priceMinor: p.priceMinor, currency: p.currency, period: 'month', benefits: p.benefits };
}

function toViewerSubscription(s: Subscription): ViewerSubscriptionDto {
  return {
    id: s.id,
    status: enumToApi(s.status),
    active: hasAccess(s),
    priceMinor: s.priceMinor,
    currency: s.currency,
    currentPeriodEnd: s.currentPeriodEnd?.toISOString(),
    cancelAtPeriodEnd: s.cancelAtPeriodEnd,
  };
}

function toSubscriptionDto(s: SubscriptionRow): SubscriptionDto {
  const active = hasAccess(s);
  return {
    ...toViewerSubscription(s),
    creator: toUserSummary(s.creator),
    startedAt: s.startedAt?.toISOString(),
    cancelledAt: s.cancelledAt?.toISOString(),
    endedAt: s.endedAt?.toISOString(),
    renewsAt: active && s.status === 'ACTIVE' && !s.cancelAtPeriodEnd ? s.currentPeriodEnd?.toISOString() : undefined,
    currentPlanPriceMinor: s.plan.enabled ? s.plan.priceMinor : undefined,
  };
}

function toSubscriberDto(s: SubscriptionRow): SubscriberDto {
  return {
    id: s.id,
    subscriber: toUserSummary(s.subscriber),
    status: enumToApi(s.status),
    active: hasAccess(s),
    priceMinor: s.priceMinor,
    currency: s.currency,
    startedAt: s.startedAt?.toISOString(),
    currentPeriodEnd: s.currentPeriodEnd?.toISOString(),
    cancelAtPeriodEnd: s.cancelAtPeriodEnd,
    endedAt: s.endedAt?.toISOString(),
  };
}

const updatedCursorOf = (r: { updatedAt: Date; id: string }) => ({ t: r.updatedAt.toISOString(), id: r.id });
function updatedCursorWhere(cursor: string | undefined): Prisma.SubscriptionWhereInput {
  const c = decodeCursor<{ t: string; id: string }>(cursor);
  if (!c) return {};
  const t = new Date(c.t);
  if (Number.isNaN(t.getTime()) || typeof c.id !== 'string') throw new BadRequestException('Invalid cursor');
  return { OR: [{ updatedAt: { lt: t } }, { updatedAt: t, id: { lt: c.id } }] };
}

/**
 * Creator subscriptions. A subscription row is created PENDING by `subscribe`
 * and becomes ACTIVE only in `onPaid`, which the payments core calls inside
 * the transaction of a verified provider webhook. Nothing a client reports
 * about a payment changes access.
 */
@Injectable()
export class SubscriptionsService implements OnModuleInit, PaymentHandler {
  private readonly logger = new Logger(SubscriptionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly payments: PaymentsService,
    private readonly ledger: LedgerService,
    private readonly creators: CreatorsService,
    private readonly settings: SettingsService,
    private readonly entitlements: EntitlementsService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.payments.registerHandler('SUBSCRIPTION', this);
  }

  /* ───────────── The creator's plan ───────────── */

  async ownPlan(creatorId: string): Promise<OwnPlanDto> {
    const [plan, min, max, platformOn, approved] = await Promise.all([
      this.prisma.subscriptionPlan.findUnique({ where: { creatorId } }),
      this.settings.get('subscription.minPriceMinor'),
      this.settings.get('subscription.maxPriceMinor'),
      this.settings.get('monetisation.subscriptionsEnabled'),
      this.creators.isApproved(creatorId),
    ]);
    const base: PlanDto = plan ? toPlanDto(plan) : { creatorId, enabled: false, priceMinor: Math.max(min, Math.min(max, 9_900)), currency: 'INR', period: 'month', benefits: '' };
    return { ...base, configured: !!plan, eligible: platformOn && approved, limits: { minPriceMinor: min, maxPriceMinor: max }, priceChangeRule: PRICE_CHANGE_RULE };
  }

  async updatePlan(creatorId: string, input: UpdatePlanInput): Promise<OwnPlanDto> {
    const existing = await this.prisma.subscriptionPlan.findUnique({ where: { creatorId } });
    const enabling = input.enabled === true || (input.enabled === undefined && !existing);
    // Turning subscriptions off, or editing the text, never needs approval; offering them does.
    if (enabling || input.priceMinor !== undefined) {
      if (!(await this.settings.get('monetisation.subscriptionsEnabled'))) throw forbidden('subscriptions_unavailable', 'Subscriptions are not available right now');
      await this.creators.requireApproved(creatorId);
    }
    if (input.priceMinor !== undefined) {
      const [min, max] = await Promise.all([this.settings.get('subscription.minPriceMinor'), this.settings.get('subscription.maxPriceMinor')]);
      if (input.priceMinor < min || input.priceMinor > max) {
        throw bad('invalid_price', `The monthly price must be between ₹${min / 100} and ₹${max / 100}`, { minPriceMinor: min, maxPriceMinor: max });
      }
    }
    if (!existing && input.priceMinor === undefined) throw bad('price_required', 'Set a monthly price first');

    const plan = existing
      ? await this.prisma.subscriptionPlan.update({ where: { creatorId }, data: { enabled: input.enabled, priceMinor: input.priceMinor, benefits: input.benefits } })
      : await this.prisma.subscriptionPlan.create({ data: { creatorId, enabled: input.enabled ?? true, priceMinor: input.priceMinor!, benefits: input.benefits ?? '' } });

    if (existing?.enabled && !plan.enabled) await this.stopRenewalsFor(creatorId, 'The creator stopped offering subscriptions');
    return this.ownPlan(creatorId);
  }

  /**
   * The creator stopped offering subscriptions (or was suspended): nobody is
   * charged again, and every period already paid for is honoured to its end.
   */
  /** A suspended creator's subscribers are not charged again; periods already paid are honoured. */
  @OnEvent('creator.suspended')
  async onCreatorSuspended(event: { userId: string }): Promise<void> {
    try {
      await this.stopRenewalsFor(event.userId, 'The creator is no longer offering subscriptions');
    } catch (e) {
      this.logger.warn(`could not stop renewals for a suspended creator: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async stopRenewalsFor(creatorId: string, reason: string): Promise<number> {
    const subs = await this.prisma.subscription.findMany({ where: { creatorId, status: { in: ['ACTIVE', 'PAST_DUE'] }, cancelAtPeriodEnd: false } });
    let stopped = 0;
    for (const s of subs) {
      try {
        await this.stopRenewal(s, reason);
        stopped++;
      } catch (e) {
        this.logger.warn(`could not stop renewal of subscription ${s.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return stopped;
  }

  /** Cancels the mandate at the provider FIRST, so a row marked as not renewing is never charged again. */
  private async stopRenewal(s: Subscription, _reason: string): Promise<Subscription> {
    if (s.providerSubscriptionId && s.provider === this.payments.providerName) await this.payments.cancelProviderSubscription(s.providerSubscriptionId);
    return this.prisma.subscription.update({ where: { id: s.id }, data: { cancelAtPeriodEnd: true, cancelledAt: s.cancelledAt ?? new Date() } });
  }

  /* ───────────── What a profile shows ───────────── */

  /** Plan + the viewer's own status. For the profile screen (call it from the users module). */
  async planSummaryFor(creatorId: string, viewerId: string | null): Promise<PlanSummaryDto> {
    const [plan, sub] = await Promise.all([
      this.prisma.subscriptionPlan.findUnique({ where: { creatorId } }),
      viewerId && viewerId !== creatorId ? this.prisma.subscription.findUnique({ where: { subscriberId_creatorId: { subscriberId: viewerId, creatorId } } }) : null,
    ]);
    const offered = !!plan?.enabled && (await this.offering(creatorId));
    const subscription = sub && sub.status !== 'PENDING' ? toViewerSubscription(sub) : undefined;
    return {
      creatorId,
      plan: offered ? toPlanDto(plan!) : undefined,
      subscription,
      canSubscribe: offered && viewerId !== null && viewerId !== creatorId && !subscription?.active,
    };
  }

  /** Batch form for lists of profiles: which of these creators offer a plan, and which the viewer has unlocked. */
  async planSummariesFor(creatorIds: string[], viewerId: string | null): Promise<Map<string, { priceMinor: number; currency: string; subscribed: boolean }>> {
    const [prices, mine] = await Promise.all([this.entitlements.planPrices(creatorIds), viewerId ? this.entitlements.activeSubscriptionsOf(viewerId, creatorIds) : new Set<string>()]);
    return new Map([...prices].map(([id, p]) => [id, { priceMinor: p.priceMinor, currency: p.currency, subscribed: mine.has(id) }]));
  }

  /** Platform switch on and the creator still approved. */
  private async offering(creatorId: string): Promise<boolean> {
    return (await this.settings.get('monetisation.subscriptionsEnabled')) && (await this.creators.isApproved(creatorId));
  }

  /* ───────────── Subscribing ───────────── */

  /**
   * Starts a subscription: creates (or reuses) the PENDING row and the first
   * payment order. Access begins when the provider's webhook confirms the charge.
   */
  async subscribe(subscriberId: string, creatorId: string, idempotencyKey: string): Promise<{ subscription: ViewerSubscriptionDto; payment: CreatedOrder['order']; checkout: Record<string, unknown> }> {
    if (subscriberId === creatorId) throw bad('cannot_subscribe_to_self', 'You cannot subscribe to yourself');
    if (this.payments.providerName === 'none') throw new ServiceUnavailableException('Payments are not available yet');

    const creator = await this.prisma.user.findUnique({ where: { id: creatorId }, select: { id: true, status: true, username: true } });
    // A blocked pair cannot see each other at all, so the answer is the same as for an account that does not exist.
    if (!creator || creator.status !== 'ACTIVE' || (await this.access.isBlockedEitherWay(subscriberId, creatorId))) throw new NotFoundException('Creator not found');
    const plan = await this.prisma.subscriptionPlan.findUnique({ where: { creatorId } });
    if (!plan?.enabled || !(await this.offering(creatorId))) throw conflict('subscriptions_not_offered', 'This creator is not accepting subscribers');

    // Serialise this subscriber's attempts for this creator: two taps never create two mandates.
    const prepared = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`sub:${subscriberId}:${creatorId}`}, 0))`;
      const existing = await tx.subscription.findUnique({ where: { subscriberId_creatorId: { subscriberId, creatorId } } });
      if (existing && hasAccess(existing)) {
        throw conflict(
          'already_subscribed',
          existing.cancelAtPeriodEnd ? 'Your subscription is still active until the end of the paid period. You can subscribe again after it ends.' : 'You are already subscribed to this creator',
          { currentPeriodEnd: existing.currentPeriodEnd?.toISOString() },
        );
      }
      // A retry of the same request must come back to the same pending attempt.
      const sameAttempt = existing?.status === 'PENDING' ? await tx.paymentOrder.findUnique({ where: { payerId_idempotencyKey: { payerId: subscriberId, idempotencyKey } }, select: { referenceId: true } }) : null;
      if (existing && sameAttempt?.referenceId === existing.id) return { sub: existing, staleMandate: null as string | null };
      const data = { planId: plan.id, priceMinor: plan.priceMinor, currency: plan.currency, status: 'PENDING' as const, cancelAtPeriodEnd: false, cancelledAt: null, endedAt: null, currentPeriodStart: null, currentPeriodEnd: null };
      const sub = existing
        ? await tx.subscription.update({ where: { id: existing.id }, data: { ...data, provider: null, providerSubscriptionId: null } })
        : await tx.subscription.create({ data: { subscriberId, creatorId, ...data } });
      return { sub, staleMandate: existing?.status === 'PENDING' || existing?.status === 'PAST_DUE' ? existing.providerSubscriptionId : null };
    });

    // An abandoned earlier checkout must not be able to charge later.
    if (prepared.staleMandate) await this.payments.cancelProviderSubscription(prepared.staleMandate).catch(() => undefined);

    const created = await this.payments.createOrder({
      payerId: subscriberId,
      creatorId,
      purpose: 'SUBSCRIPTION',
      referenceType: 'subscription',
      referenceId: prepared.sub.id,
      amountMinor: prepared.sub.priceMinor,
      idempotencyKey,
      description: `Monthly subscription to @${creator.username}`,
      recurring: { subscriptionId: prepared.sub.id },
    });
    let sub = prepared.sub;
    if (created.providerSubscriptionId && sub.providerSubscriptionId !== created.providerSubscriptionId && sub.status === 'PENDING') {
      sub = await this.prisma.subscription.update({ where: { id: sub.id }, data: { provider: created.order.provider, providerSubscriptionId: created.providerSubscriptionId } });
    } else if (created.reused) {
      sub = await this.prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    }
    return { subscription: toViewerSubscription(sub), payment: created.order, checkout: created.checkout };
  }

  /* ───────────── Payment handler (runs inside the webhook's transaction) ───────────── */

  async onPaid(tx: Tx, order: PaymentOrder, info: { renewal: boolean; period?: { start: Date; end: Date } }): Promise<AfterCommit | void> {
    const sub = await tx.subscription.findUnique({ where: { id: order.referenceId }, include: { subscriber: { select: { username: true } } } });
    if (!sub) throw new Error(`payment ${order.id} refers to a subscription that does not exist`);
    const now = new Date();
    const start = info.period?.start ?? now;
    let end = info.period?.end;
    if (!end) {
      end = new Date(start);
      end.setUTCMonth(end.getUTCMonth() + 1);
    }
    // A renewal confirmed late never shortens what is already paid for.
    if (info.renewal && sub.currentPeriodEnd && sub.currentPeriodEnd > end) end = sub.currentPeriodEnd;
    const fresh = !info.renewal || !hasAccess(sub, now);
    await tx.subscription.update({
      where: { id: sub.id },
      data: {
        status: 'ACTIVE',
        currentPeriodStart: start,
        currentPeriodEnd: end,
        endedAt: null,
        startedAt: fresh ? now : (sub.startedAt ?? now),
        // A first charge starts a renewing subscription; a renewal keeps whatever the subscriber chose.
        ...(info.renewal ? {} : { cancelAtPeriodEnd: false, cancelledAt: null }),
      },
    });
    await this.ledger.recordEarning(tx, { order, source: 'SUBSCRIPTION', description: info.renewal ? `Subscription renewal from @${sub.subscriber.username}` : `New subscription from @${sub.subscriber.username}` });

    if (info.renewal) return;
    return async () => {
      await this.notifications.notify({ userId: sub.creatorId, type: 'SUBSCRIPTION', actorId: sub.subscriberId, text: 'subscribed to you', target: { kind: 'user', id: sub.subscriberId }, dedupe: true });
      await this.notifications.notify({ userId: sub.subscriberId, type: 'SUBSCRIPTION', actorId: sub.creatorId, text: 'Your subscription is active', target: { kind: 'user', id: sub.creatorId } });
    };
  }

  /** A full refund or a chargeback takes the access back at once; a partial refund changes nothing. */
  async onRefunded(tx: Tx, order: PaymentOrder, info: { amountMinor: number; full: boolean; chargeback: boolean }): Promise<AfterCommit | void> {
    if (!info.full) return;
    const sub = await tx.subscription.findUnique({ where: { id: order.referenceId } });
    if (!sub || sub.status === 'REVOKED') return;
    // Only the payment that covers the current period revokes current access.
    const latest = await tx.paymentOrder.findFirst({ where: { referenceType: 'subscription', referenceId: sub.id, paidAt: { not: null } }, orderBy: { paidAt: 'desc' }, select: { id: true } });
    if (latest && latest.id !== order.id && !info.chargeback) return;
    await tx.subscription.update({ where: { id: sub.id }, data: { status: 'REVOKED', endedAt: new Date(), cancelAtPeriodEnd: true, cancelledAt: sub.cancelledAt ?? new Date() } });
    return async () => {
      if (sub.providerSubscriptionId) await this.payments.cancelProviderSubscription(sub.providerSubscriptionId).catch(() => undefined);
      await this.notifications.notify({ userId: sub.subscriberId, type: 'SUBSCRIPTION', actorId: sub.creatorId, text: info.chargeback ? 'Your subscription ended because the payment was disputed' : 'Your subscription was refunded and has ended', target: { kind: 'subscriptions' } });
    };
  }

  async onFailed(): Promise<void> {
    // The row stays PENDING: nothing was unlocked, and the subscriber can try again.
  }

  async onSubscriptionEnded(tx: Tx, subscriptionId: string, reason: 'cancelled' | 'halted' | 'completed'): Promise<AfterCommit | void> {
    const sub = await tx.subscription.findUnique({ where: { id: subscriptionId } });
    if (!sub || (sub.status !== 'ACTIVE' && sub.status !== 'PAST_DUE')) return;
    if (reason === 'halted') {
      // Renewal charges keep failing: the paid period is honoured, with no grace beyond it.
      await tx.subscription.update({ where: { id: sub.id }, data: { status: 'PAST_DUE' } });
      return async () => {
        await this.notifications.notify({ userId: sub.subscriberId, type: 'SUBSCRIPTION', actorId: sub.creatorId, text: 'Your subscription could not be renewed', target: { kind: 'subscriptions' } });
      };
    }
    await tx.subscription.update({ where: { id: sub.id }, data: { cancelAtPeriodEnd: true, cancelledAt: sub.cancelledAt ?? new Date() } });
  }

  /* ───────────── Ending ───────────── */

  /** The subscriber stops renewal. Access continues until the end of the period already paid for. */
  async cancel(subscriberId: string, subscriptionId: string): Promise<SubscriptionDto> {
    const sub = await this.prisma.subscription.findUnique({ where: { id: subscriptionId } });
    if (!sub || sub.subscriberId !== subscriberId) throw new NotFoundException('Subscription not found');
    if (sub.status === 'PENDING') {
      if (sub.providerSubscriptionId) await this.payments.cancelProviderSubscription(sub.providerSubscriptionId).catch(() => undefined);
      await this.prisma.subscription.update({ where: { id: sub.id }, data: { status: 'CANCELLED', cancelAtPeriodEnd: true, cancelledAt: new Date(), endedAt: new Date() } });
    } else if ((sub.status === 'ACTIVE' || sub.status === 'PAST_DUE') && !sub.cancelAtPeriodEnd) {
      await this.stopRenewal(sub, 'Cancelled by the subscriber');
    }
    return this.one(subscriptionId);
  }

  async cancelForCreator(subscriberId: string, creatorId: string): Promise<SubscriptionDto> {
    const sub = await this.prisma.subscription.findUnique({ where: { subscriberId_creatorId: { subscriberId, creatorId } }, select: { id: true } });
    if (!sub) throw new NotFoundException('Subscription not found');
    return this.cancel(subscriberId, sub.id);
  }

  /**
   * The creator removes a subscriber: no further charges, and the period that
   * was paid for is honoured (a creator cannot take away what someone paid
   * for; blocking the person hides the content immediately, as for anyone).
   */
  async removeSubscriber(creatorId: string, subscriptionId: string): Promise<SubscriberDto> {
    const sub = await this.prisma.subscription.findUnique({ where: { id: subscriptionId } });
    if (!sub || sub.creatorId !== creatorId) throw new NotFoundException('Subscription not found');
    if ((sub.status === 'ACTIVE' || sub.status === 'PAST_DUE') && !sub.cancelAtPeriodEnd) {
      await this.stopRenewal(sub, 'Removed by the creator');
      await this.notifications.notify({ userId: sub.subscriberId, type: 'SUBSCRIPTION', actorId: creatorId, text: 'Your subscription will not renew', target: { kind: 'subscriptions' } });
    }
    return toSubscriberDto(await this.prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId }, include: subscriptionInclude }));
  }

  /** Immediate end of access by staff (fraud, abuse). The caller writes the audit entry; refunds are a separate action. */
  async revoke(subscriptionId: string, db: Db = this.prisma): Promise<Subscription> {
    const sub = await db.subscription.findUnique({ where: { id: subscriptionId } });
    if (!sub) throw new NotFoundException('Subscription not found');
    if (sub.providerSubscriptionId && sub.provider === this.payments.providerName) await this.payments.cancelProviderSubscription(sub.providerSubscriptionId).catch(() => undefined);
    return db.subscription.update({ where: { id: sub.id }, data: { status: 'REVOKED', endedAt: new Date(), cancelAtPeriodEnd: true, cancelledAt: sub.cancelledAt ?? new Date() } });
  }

  /** Closes subscriptions whose paid time is over. Idempotent; safe on every instance. */
  @Interval(10 * 60_000)
  async expireCron(): Promise<void> {
    try {
      await this.expireDue();
    } catch (e) {
      this.logger.warn(`subscription expiry run failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async expireDue(now = new Date()): Promise<{ cancelled: number; expired: number }> {
    const cancelled = await this.prisma.subscription.updateMany({
      where: { status: { in: ['ACTIVE', 'PAST_DUE'] }, cancelAtPeriodEnd: true, currentPeriodEnd: { lte: now } },
      data: { status: 'CANCELLED', endedAt: now },
    });
    const lapsing = await this.prisma.subscription.findMany({
      where: {
        OR: [
          { status: 'PAST_DUE', cancelAtPeriodEnd: false, currentPeriodEnd: { lte: now } },
          // An auto-renewing subscription gets a few hours for the renewal webhook to arrive.
          { status: 'ACTIVE', cancelAtPeriodEnd: false, currentPeriodEnd: { lte: new Date(now.getTime() - RENEWAL_GRACE_MS) } },
        ],
      },
      select: { id: true, subscriberId: true, creatorId: true },
      take: 1000,
    });
    let expired = 0;
    for (const s of lapsing) {
      const res = await this.prisma.subscription.updateMany({ where: { id: s.id, status: { in: ['ACTIVE', 'PAST_DUE'] }, currentPeriodEnd: { lte: now } }, data: { status: 'EXPIRED', endedAt: now } });
      if (res.count === 0) continue; // renewed in the meantime
      expired++;
      await this.notifications.notify({ userId: s.subscriberId, type: 'SUBSCRIPTION', actorId: s.creatorId, text: 'Your subscription has expired', target: { kind: 'user', id: s.creatorId } });
    }
    return { cancelled: cancelled.count, expired };
  }

  /* ───────────── Reading ───────────── */

  private async one(id: string): Promise<SubscriptionDto> {
    return toSubscriptionDto(await this.prisma.subscription.findUniqueOrThrow({ where: { id }, include: subscriptionInclude }));
  }

  /** The caller's own subscriptions (never anyone else's). */
  async mine(subscriberId: string, page: PageQuery, filter: { active?: boolean } = {}): Promise<Page<SubscriptionDto>> {
    const rows = await this.prisma.subscription.findMany({
      where: {
        subscriberId,
        // Only subscriptions that were paid for at least once; abandoned checkouts are not history.
        status: { not: 'PENDING' },
        startedAt: { not: null },
        AND: [filter.active === true ? activeSubscriptionWhere() : filter.active === false ? { NOT: activeSubscriptionWhere() } : {}, updatedCursorWhere(page.cursor)],
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
      include: subscriptionInclude,
    });
    return toPage(rows, page.limit, updatedCursorOf, toSubscriptionDto);
  }

  async subscribers(creatorId: string, page: PageQuery, filter: { status?: 'active' | 'cancelling' | 'ended' } = {}): Promise<Page<SubscriberDto>> {
    const now = new Date();
    const by: Prisma.SubscriptionWhereInput =
      filter.status === 'active' ? activeSubscriptionWhere(now) : filter.status === 'cancelling' ? { AND: [activeSubscriptionWhere(now), { cancelAtPeriodEnd: true }] } : filter.status === 'ended' ? { status: { in: ['CANCELLED', 'EXPIRED', 'REVOKED'] } } : {};
    const rows = await this.prisma.subscription.findMany({
      where: { creatorId, status: { not: 'PENDING' }, startedAt: { not: null }, AND: [by, updatedCursorWhere(page.cursor)] },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
      include: subscriptionInclude,
    });
    return toPage(rows, page.limit, updatedCursorOf, toSubscriberDto);
  }

  async stats(creatorId: string): Promise<SubscriberStatsDto> {
    const now = new Date();
    const active = activeSubscriptionWhere(now);
    const [total, activeCount, fresh, mrr, cancelling, cancelled, expired] = await Promise.all([
      this.prisma.subscription.count({ where: { creatorId, startedAt: { not: null } } }),
      this.prisma.subscription.count({ where: { creatorId, AND: [active] } }),
      this.prisma.subscription.count({ where: { creatorId, startedAt: { gte: new Date(now.getTime() - 30 * 86_400_000) }, AND: [active] } }),
      this.prisma.subscription.aggregate({ where: { creatorId, status: 'ACTIVE', cancelAtPeriodEnd: false, AND: [active] }, _sum: { priceMinor: true } }),
      this.prisma.subscription.count({ where: { creatorId, cancelAtPeriodEnd: true, AND: [active] } }),
      this.prisma.subscription.count({ where: { creatorId, startedAt: { not: null }, status: { in: ['CANCELLED', 'REVOKED'] } } }),
      this.prisma.subscription.count({ where: { creatorId, status: 'EXPIRED' } }),
    ]);
    return {
      currency: 'INR',
      totalSubscribers: total,
      activeSubscribers: activeCount,
      newSubscribers30d: fresh,
      monthlyRecurringRevenueMinor: mrr._sum.priceMinor ?? 0,
      cancellingSubscribers: cancelling,
      cancelledSubscriptions: cancelled,
      expiredSubscriptions: expired,
    };
  }

  /* ───────────── Administration ───────────── */

  async adminPlans(page: PageQuery, filter: { enabled?: boolean }) {
    const c = decodeCursor<{ t: string; id: string }>(page.cursor);
    const rows = await this.prisma.subscriptionPlan.findMany({
      where: { enabled: filter.enabled, ...(c ? { OR: [{ createdAt: { lt: new Date(c.t) } }, { createdAt: new Date(c.t), id: { lt: c.id } }] } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
      include: { creator: { select: userSummarySelect } },
    });
    const slice = rows.slice(0, page.limit);
    const counts = slice.length
      ? await this.prisma.subscription.groupBy({ by: ['creatorId'], where: { creatorId: { in: slice.map((r) => r.creatorId) }, AND: [activeSubscriptionWhere()] }, _count: { _all: true } })
      : [];
    const active = new Map(counts.map((r) => [r.creatorId, r._count._all]));
    return toPage(
      rows,
      page.limit,
      (r) => ({ t: r.createdAt.toISOString(), id: r.id }),
      (r) => ({ ...toPlanDto(r), creator: toUserSummary(r.creator), activeSubscribers: active.get(r.creatorId) ?? 0, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() }),
    );
  }

  async adminList(page: PageQuery, filter: { status?: SubscriptionStatus; creatorId?: string; subscriberId?: string }) {
    const rows = await this.prisma.subscription.findMany({
      where: { status: filter.status, creatorId: filter.creatorId, subscriberId: filter.subscriberId, AND: [updatedCursorWhere(page.cursor)] },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
      include: subscriptionInclude,
    });
    return toPage(rows, page.limit, updatedCursorOf, (r) => ({ ...toSubscriberDto(r), creator: toUserSummary(r.creator), provider: r.provider ?? undefined }));
  }

  async adminTransactions(page: PageQuery, filter: { creatorId?: string; subscriberId?: string }) {
    const c = decodeCursor<{ t: string; id: string }>(page.cursor);
    const rows = await this.prisma.paymentOrder.findMany({
      where: {
        purpose: 'SUBSCRIPTION',
        status: { not: 'CREATED' },
        creatorId: filter.creatorId,
        payerId: filter.subscriberId,
        ...(c ? { OR: [{ createdAt: { lt: new Date(c.t) } }, { createdAt: new Date(c.t), id: { lt: c.id } }] } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
      include: { creator: { select: userSummarySelect }, payer: { select: userSummarySelect } },
    });
    return toPage(
      rows,
      page.limit,
      (r) => ({ t: r.createdAt.toISOString(), id: r.id }),
      (r) => ({
        id: r.id,
        subscriptionId: r.referenceId,
        payer: toUserSummary(r.payer),
        creator: r.creator ? toUserSummary(r.creator) : undefined,
        amountMinor: r.amountMinor,
        taxMinor: r.taxMinor,
        feeMinor: r.feeMinor,
        refundedMinor: r.refundedMinor,
        currency: r.currency,
        status: enumToApi(r.status),
        provider: r.provider,
        renewal: (r.metadata as Record<string, unknown>)?.renewal === true,
        paidAt: r.paidAt?.toISOString(),
        createdAt: r.createdAt.toISOString(),
      }),
    );
  }
}
