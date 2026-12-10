import { BadRequestException, Body, Controller, Delete, Get, Headers, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { z } from 'zod';
import { type PageQuery, pageQuerySchema } from '../../common/http/pagination.js';
import { uuidSchema } from '../../common/http/schemas.js';
import { LedgerService } from '../monetisation/ledger.service.js';
import { PaymentsService } from '../monetisation/payments.service.js';
import { idempotencyKeySchema, mySubscriptionsQuerySchema, subscribersQuerySchema, type UpdatePlanInput, updatePlanSchema } from './subscriptions.schemas.js';
import { SubscriptionsService } from './subscriptions.service.js';

function requireKey(raw: string | undefined): string {
  const parsed = idempotencyKeySchema.safeParse(raw);
  if (!parsed.success) throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'idempotency_key_required', message: 'Send an Idempotency-Key header (8–200 characters) with this request' });
  return parsed.data;
}

/** The creator's side: their plan, their subscribers, their subscription earnings. */
@ApiTags('subscriptions')
@Controller('creator')
export class CreatorSubscriptionsController {
  constructor(
    private readonly subscriptions: SubscriptionsService,
    private readonly ledger: LedgerService,
  ) {}

  @Get('subscription-plan')
  plan(@CurrentUser('id') userId: string) {
    return this.subscriptions.ownPlan(userId);
  }

  @Put('subscription-plan')
  updatePlan(@CurrentUser('id') userId: string, @Body({ schema: updatePlanSchema }) body: UpdatePlanInput) {
    return this.subscriptions.updatePlan(userId, body);
  }

  @Get('subscribers')
  subscribers(@CurrentUser('id') userId: string, @Query({ schema: subscribersQuerySchema }) query: z.infer<typeof subscribersQuerySchema>) {
    return this.subscriptions.subscribers(userId, { limit: query.limit, cursor: query.cursor }, { status: query.status });
  }

  @Get('subscribers/stats')
  stats(@CurrentUser('id') userId: string) {
    return this.subscriptions.stats(userId);
  }

  /** Stops the subscriber's renewal; the period they paid for is honoured. */
  @Post('subscribers/:id/remove')
  @HttpCode(200)
  remove(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.subscriptions.removeSubscriber(userId, id);
  }

  /** Ledger entries for subscription revenue (earnings, refunds, releases), newest first. */
  @Get('subscription-earnings')
  earnings(@CurrentUser('id') userId: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.ledger.entries(userId, page, { source: 'SUBSCRIPTION' });
  }
}

/** The subscriber's side. */
@ApiTags('subscriptions')
@Controller()
export class SubscriptionsController {
  constructor(
    private readonly subscriptions: SubscriptionsService,
    private readonly payments: PaymentsService,
  ) {}

  /** A creator's plan as shown on their profile, plus the caller's own subscription status. */
  @Get('users/:id/subscription-plan')
  planFor(@CurrentUser('id') viewerId: string, @Param('id', { schema: uuidSchema }) creatorId: string) {
    return this.subscriptions.planSummaryFor(creatorId, viewerId);
  }

  /**
   * Starts a subscription and returns the checkout parameters. 201 does NOT
   * mean subscribed: access starts when the payment provider confirms the charge.
   */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('users/:id/subscribe')
  subscribe(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) creatorId: string, @Headers('idempotency-key') key: string | undefined) {
    return this.subscriptions.subscribe(userId, creatorId, requireKey(key));
  }

  /** Stops renewal of the caller's subscription to this creator. */
  @Delete('users/:id/subscription')
  @HttpCode(200)
  cancelFor(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) creatorId: string) {
    return this.subscriptions.cancelForCreator(userId, creatorId);
  }

  @Get('subscriptions/mine')
  mine(@CurrentUser('id') userId: string, @Query({ schema: mySubscriptionsQuerySchema }) query: z.infer<typeof mySubscriptionsQuerySchema>) {
    return this.subscriptions.mine(userId, { limit: query.limit, cursor: query.cursor }, { active: query.active });
  }

  /** The caller's subscription payments (first charges and renewals). */
  @Get('subscriptions/mine/payments')
  payments_(@CurrentUser('id') userId: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.payments.history(userId, page, { purpose: 'SUBSCRIPTION' });
  }

  @Post('subscriptions/:id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.subscriptions.cancel(userId, id);
  }
}
