import { Body, Controller, Get, HttpCode, Ip, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { Roles } from '../../common/auth/roles.js';
import { apiToEnum, uuidSchema } from '../../common/http/schemas.js';
import type { SubscriptionStatus } from '../../generated/prisma/client.js';
import { AuditService } from '../admin/audit.service.js';
import { adminPlansQuerySchema, adminRevokeSchema, adminSubscriptionsQuerySchema, adminTransactionsQuerySchema } from './subscriptions.schemas.js';
import { SubscriptionsService } from './subscriptions.service.js';

@ApiTags('admin')
@Roles('ADMIN', 'MODERATOR')
@Controller('admin/subscriptions')
export class AdminSubscriptionsController {
  constructor(
    private readonly subscriptions: SubscriptionsService,
    private readonly audit: AuditService,
  ) {}

  /** Creators who have set up a subscription plan. */
  @Get('plans')
  plans(@Query({ schema: adminPlansQuerySchema }) q: z.infer<typeof adminPlansQuerySchema>) {
    return this.subscriptions.adminPlans({ limit: q.limit, cursor: q.cursor }, { enabled: q.enabled });
  }

  /** Payments for subscriptions (first charges and renewals). */
  @Get('transactions')
  transactions(@Query({ schema: adminTransactionsQuerySchema }) q: z.infer<typeof adminTransactionsQuerySchema>) {
    return this.subscriptions.adminTransactions({ limit: q.limit, cursor: q.cursor }, { creatorId: q.creatorId, subscriberId: q.subscriberId });
  }

  @Get()
  list(@Query({ schema: adminSubscriptionsQuerySchema }) q: z.infer<typeof adminSubscriptionsQuerySchema>) {
    return this.subscriptions.adminList({ limit: q.limit, cursor: q.cursor }, { status: q.status ? apiToEnum<SubscriptionStatus>(q.status) : undefined, creatorId: q.creatorId, subscriberId: q.subscriberId });
  }

  /** Ends a subscription's access immediately and stops renewal. Refunding is a separate action. */
  @Roles('ADMIN')
  @Post(':id/revoke')
  @HttpCode(200)
  async revoke(@CurrentUser() actor: AuthUser, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: adminRevokeSchema }) body: z.infer<typeof adminRevokeSchema>, @Ip() ip: string) {
    const sub = await this.subscriptions.revoke(id);
    await this.audit.log(actor.id, 'subscription.revoke', { type: 'subscription', id }, { reason: body.reason, creatorId: sub.creatorId, subscriberId: sub.subscriberId }, ip);
    return { id: sub.id, status: 'revoked' };
  }
}
