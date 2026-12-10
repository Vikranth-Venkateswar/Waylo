import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { z } from 'zod';
import { type PageQuery, pageQuerySchema } from '../../common/http/pagination.js';
import { uuidSchema } from '../../common/http/schemas.js';
import { isTest } from '../../config/env.js';
import { type KycSubmitInput, kycSubmitSchema, type LedgerQuery, ledgerQuerySchema, payoutRequestSchema } from './wallet.schemas.js';
import { WalletService } from './wallet.service.js';

/** Everything here is about the signed-in user's own creator account; nobody can read another creator's money. */
@ApiTags('creator')
@Controller('creator')
export class WalletController {
  constructor(private readonly wallet: WalletService) {}

  /** Ask to join creator monetisation. Idempotent. */
  @HttpCode(200)
  @Post('apply')
  apply(@CurrentUser('id') userId: string) {
    return this.wallet.apply(userId);
  }

  /** Eligibility, commission programme and rates ("your rate"), KYC status. */
  @Get('me')
  me(@CurrentUser('id') userId: string) {
    return this.wallet.status(userId);
  }

  @Get('wallet')
  balances(@CurrentUser('id') userId: string) {
    return this.wallet.wallet(userId);
  }

  /** Transaction history: every ledger entry, newest first. */
  @Get('wallet/ledger')
  ledger(@CurrentUser('id') userId: string, @Query({ schema: ledgerQuerySchema }) query: LedgerQuery) {
    return this.wallet.ledgerOf(userId, query);
  }

  @Get('kyc')
  kyc(@CurrentUser('id') userId: string) {
    return this.wallet.kyc(userId);
  }

  @Throttle({ default: { limit: isTest ? 100_000 : 10, ttl: 3_600_000 } })
  @Put('kyc')
  submitKyc(@CurrentUser('id') userId: string, @Body({ schema: kycSubmitSchema }) body: KycSubmitInput) {
    return this.wallet.submitKyc(userId, body);
  }

  @Get('payouts')
  payouts(@CurrentUser('id') userId: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.wallet.payouts(userId, page);
  }

  @Throttle({ default: { limit: isTest ? 100_000 : 20, ttl: 3_600_000 } })
  @Post('payouts')
  requestPayout(@CurrentUser('id') userId: string, @Body({ schema: payoutRequestSchema }) body: z.infer<typeof payoutRequestSchema>) {
    return this.wallet.requestPayout(userId, body.amountMinor);
  }

  @HttpCode(200)
  @Post('payouts/:id/cancel')
  cancelPayout(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.wallet.cancelPayout(userId, id);
  }
}
