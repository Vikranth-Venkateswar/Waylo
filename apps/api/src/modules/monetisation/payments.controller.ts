import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { z } from 'zod';
import { type PageQuery, pageQuerySchema } from '../../common/http/pagination.js';
import { apiToEnum, uuidSchema } from '../../common/http/schemas.js';
import type { PaymentPurpose } from '../../generated/prisma/client.js';
import { PaymentsService } from './payments.service.js';

const historyQuerySchema = pageQuerySchema.extend({ purpose: z.enum(['subscription', 'booking']).optional() });
const mockCompleteSchema = z.object({ outcome: z.enum(['paid', 'failed']).default('paid') });

@ApiTags('payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /** Which gateway the client should open. `testMode` means no money moves. */
  @Get('config')
  config() {
    return { provider: this.payments.providerName, enabled: this.payments.providerName !== 'none', testMode: this.payments.isMock };
  }

  /**
   * Provider webhooks. Unauthenticated by design: the provider's signature
   * over the raw body is the credential.
   */
  @Public()
  @SkipThrottle()
  @HttpCode(200)
  @Post('webhooks/:provider')
  webhook(@Param('provider') provider: string, @Req() req: RawBodyRequest<Request>, @Headers() headers: Record<string, string | string[] | undefined>) {
    return this.payments.handleWebhook(provider, req.rawBody, headers);
  }

  /** The caller's own payments. */
  @Get('mine')
  mine(@CurrentUser('id') userId: string, @Query({ schema: historyQuerySchema }) query: z.infer<typeof historyQuerySchema>) {
    const page: PageQuery = { limit: query.limit, cursor: query.cursor };
    return this.payments.history(userId, page, { purpose: query.purpose ? apiToEnum<PaymentPurpose>(query.purpose) : undefined });
  }

  @Get(':id')
  get(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.payments.getMine(id, userId);
  }

  /** Development / test only (404 unless PAYMENTS_PROVIDER=mock): stands in for the gateway's checkout. */
  @HttpCode(200)
  @Post(':id/mock-complete')
  mockComplete(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: mockCompleteSchema }) body: z.infer<typeof mockCompleteSchema>) {
    return this.payments.mockComplete(id, userId, body.outcome);
  }
}
