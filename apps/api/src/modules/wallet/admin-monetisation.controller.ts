import { Body, Controller, Get, HttpCode, Ip, Param, Patch, Post, Put, Query, Res } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { Roles } from '../../common/auth/roles.js';
import { type PageQuery, pageQuerySchema } from '../../common/http/pagination.js';
import { enumToApi, uuidSchema } from '../../common/http/schemas.js';
import { AuditService } from '../admin/audit.service.js';
import { CreatorsService } from '../monetisation/creators.service.js';
import { SettingsService } from '../monetisation/settings.service.js';
import { AdminMonetisationService } from './admin-monetisation.service.js';
import {
  adjustmentSchema,
  adminCreatorsQuery,
  adminPaymentsQuery,
  adminPayoutsQuery,
  noteSchema,
  type ProgrammeCreateInput,
  programmeCreateSchema,
  type ProgrammeUpdateInput,
  programmeUpdateSchema,
  reasonSchema,
  refundSchema,
  setProgrammeSchema,
  settingUpdateSchema,
  suspiciousQuery,
  taxReportQuery,
  webhookEventsQuery,
} from './wallet.schemas.js';
import { WalletService } from './wallet.service.js';

const id = { schema: uuidSchema };
const page = (q: { limit: number; cursor?: string }): PageQuery => ({ limit: q.limit, cursor: q.cursor });

/**
 * Staff routes for creator monetisation. Moderators may look; everything
 * that changes money, eligibility, programmes, settings, KYC or payouts is
 * for administrators only and writes an audit entry. PAN and bank account
 * numbers never appear here beyond their last four characters.
 */
@ApiTags('admin')
@Roles('ADMIN', 'MODERATOR')
@Controller('admin/monetisation')
export class AdminMonetisationController {
  constructor(
    private readonly service: AdminMonetisationService,
    private readonly wallet: WalletService,
    private readonly creators: CreatorsService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  @Get('overview')
  overview() {
    return this.service.overview();
  }

  /* ───────────── Programmes ───────────── */

  @Get('programmes')
  programmes() {
    return this.service.programmes();
  }

  @Roles('ADMIN')
  @Post('programmes')
  async createProgramme(@CurrentUser() actor: AuthUser, @Body({ schema: programmeCreateSchema }) body: ProgrammeCreateInput, @Ip() ip: string) {
    const { programme, snapshot } = await this.service.createProgramme(body);
    await this.audit.log(actor.id, 'monetisation.programme.create', { type: 'commissionProgramme', id: programme.id }, { key: programme.key, after: snapshot }, ip);
    return programme;
  }

  @Roles('ADMIN')
  @Patch('programmes/:id')
  async updateProgramme(@CurrentUser() actor: AuthUser, @Param('id', id) programmeId: string, @Body({ schema: programmeUpdateSchema }) body: ProgrammeUpdateInput, @Ip() ip: string) {
    const { programme, before, after } = await this.service.updateProgramme(programmeId, body);
    await this.audit.log(actor.id, 'monetisation.programme.update', { type: 'commissionProgramme', id: programmeId }, { key: programme.key, before, after }, ip);
    return programme;
  }

  /* ───────────── Settings ───────────── */

  @Get('settings')
  settingsList() {
    return this.service.settingsList();
  }

  @Roles('ADMIN')
  @Put('settings/:key')
  async setSetting(@CurrentUser() actor: AuthUser, @Param('key') key: string, @Body({ schema: settingUpdateSchema }) body: z.infer<typeof settingUpdateSchema>, @Ip() ip: string) {
    const result = await this.settings.set(key, body.value, actor.id);
    await this.audit.log(actor.id, 'monetisation.setting.update', { type: 'platformSetting', id: result.key }, { before: result.previous, after: result.value }, ip);
    return { key: result.key, value: result.value };
  }

  /* ───────────── Creators ───────────── */

  @Get('creators')
  creatorsList(@Query({ schema: adminCreatorsQuery }) q: z.infer<typeof adminCreatorsQuery>) {
    return this.service.creatorsList(q, page(q));
  }

  @Get('creators/:userId')
  creator(@Param('userId', id) userId: string) {
    return this.service.creatorDetail(userId);
  }

  @Get('creators/:userId/ledger')
  creatorLedger(@Param('userId', id) userId: string, @Query({ schema: pageQuerySchema }) q: PageQuery) {
    return this.service.creatorLedger(userId, q);
  }

  /** Approves (or reinstates) a creator. A first approval attaches the commission programme open at this moment. */
  @Roles('ADMIN')
  @HttpCode(200)
  @Post('creators/:userId/approve')
  async approve(@CurrentUser() actor: AuthUser, @Param('userId', id) userId: string, @Ip() ip: string) {
    await this.service.requireUser(userId);
    const before = await this.creators.profile(userId);
    const after = await this.creators.approve(userId, actor.id);
    const { programme } = await this.creators.programmeOf(userId);
    await this.audit.log(actor.id, before.eligibility === 'SUSPENDED' ? 'monetisation.creator.reinstate' : 'monetisation.creator.approve', { type: 'user', id: userId }, { before: enumToApi(before.eligibility), after: enumToApi(after.eligibility), programme: programme.key }, ip);
    return this.service.creatorDetail(userId);
  }

  @Roles('ADMIN')
  @HttpCode(200)
  @Post('creators/:userId/suspend')
  async suspend(@CurrentUser() actor: AuthUser, @Param('userId', id) userId: string, @Body({ schema: reasonSchema }) body: z.infer<typeof reasonSchema>, @Ip() ip: string) {
    await this.service.requireUser(userId);
    const before = await this.creators.profile(userId);
    await this.creators.setEligibility(userId, 'SUSPENDED', body.reason);
    await this.audit.log(actor.id, 'monetisation.creator.suspend', { type: 'user', id: userId }, { before: enumToApi(before.eligibility), after: 'suspended', reason: body.reason }, ip);
    return this.service.creatorDetail(userId);
  }

  /** Explicitly moves a creator to another commission programme. Applies to earnings from now on. */
  @Roles('ADMIN')
  @HttpCode(200)
  @Post('creators/:userId/programme')
  async setProgramme(@CurrentUser() actor: AuthUser, @Param('userId', id) userId: string, @Body({ schema: setProgrammeSchema }) body: z.infer<typeof setProgrammeSchema>, @Ip() ip: string) {
    await this.service.requireUser(userId);
    const before = await this.creators.programmeOf(userId);
    await this.creators.setProgramme(userId, body.programmeId);
    const after = await this.creators.programmeOf(userId);
    await this.audit.log(actor.id, 'monetisation.creator.programme', { type: 'user', id: userId }, { before: before.programme.key, after: after.programme.key, reason: body.reason }, ip);
    return this.service.creatorDetail(userId);
  }

  @Roles('ADMIN')
  @HttpCode(200)
  @Post('creators/:userId/kyc/verify')
  async verifyKyc(@CurrentUser() actor: AuthUser, @Param('userId', id) userId: string, @Ip() ip: string) {
    const { before, kyc } = await this.wallet.reviewKyc(userId, actor.id, { verified: true });
    await this.audit.log(actor.id, 'monetisation.kyc.verify', { type: 'user', id: userId }, { before, after: kyc.status }, ip);
    return kyc;
  }

  @Roles('ADMIN')
  @HttpCode(200)
  @Post('creators/:userId/kyc/reject')
  async rejectKyc(@CurrentUser() actor: AuthUser, @Param('userId', id) userId: string, @Body({ schema: reasonSchema }) body: z.infer<typeof reasonSchema>, @Ip() ip: string) {
    const { before, kyc } = await this.wallet.reviewKyc(userId, actor.id, { verified: false, reason: body.reason });
    await this.audit.log(actor.id, 'monetisation.kyc.reject', { type: 'user', id: userId }, { before, after: kyc.status, reason: body.reason }, ip);
    return kyc;
  }

  /** Manual ledger correction. 201 when written, 200 when the idempotency key had already been used. */
  @Roles('ADMIN')
  @Post('creators/:userId/adjustments')
  async adjust(@CurrentUser() actor: AuthUser, @Param('userId', id) userId: string, @Body({ schema: adjustmentSchema }) body: z.infer<typeof adjustmentSchema>, @Ip() ip: string, @Res({ passthrough: true }) res: Response) {
    const result = await this.service.adjust(userId, actor.id, body);
    if (result.created) await this.audit.log(actor.id, 'monetisation.ledger.adjust', { type: 'user', id: userId }, { entryId: result.entry.id, amountMinor: body.amountMinor, bucket: body.bucket, reason: body.reason }, ip);
    res.status(result.created ? 201 : 200);
    return result;
  }

  /* ───────────── Payouts ───────────── */

  @Get('payouts')
  payouts(@Query({ schema: adminPayoutsQuery }) q: z.infer<typeof adminPayoutsQuery>) {
    return this.service.payoutsList(q, page(q));
  }

  @Get('payouts/:id')
  payout(@Param('id', id) payoutId: string) {
    return this.service.payoutDetail(payoutId);
  }

  /** Approves the request and starts the bank transfer. It becomes "paid" only when the payout provider confirms. */
  @Roles('ADMIN')
  @HttpCode(200)
  @Post('payouts/:id/approve')
  async approvePayout(@CurrentUser() actor: AuthUser, @Param('id', id) payoutId: string, @Body({ schema: noteSchema }) body: z.infer<typeof noteSchema>, @Ip() ip: string) {
    const result = await this.wallet.approvePayout(payoutId, actor.id, body.note);
    await this.audit.log(actor.id, 'monetisation.payout.approve', { type: 'payoutRequest', id: payoutId }, { before: 'requested', after: result.payout.status, amountMinor: result.payout.amountMinor, tdsMinor: result.payout.tdsMinor, sent: result.sent }, ip);
    return result;
  }

  /** Retries handing an approved payout to the provider. */
  @Roles('ADMIN')
  @HttpCode(200)
  @Post('payouts/:id/send')
  async sendPayout(@CurrentUser() actor: AuthUser, @Param('id', id) payoutId: string, @Ip() ip: string) {
    const result = await this.wallet.sendPayout(payoutId);
    await this.audit.log(actor.id, 'monetisation.payout.send', { type: 'payoutRequest', id: payoutId }, { before: 'approved', after: result.payout.status, sent: result.sent }, ip);
    return result;
  }

  @Roles('ADMIN')
  @HttpCode(200)
  @Post('payouts/:id/reject')
  async rejectPayout(@CurrentUser() actor: AuthUser, @Param('id', id) payoutId: string, @Body({ schema: reasonSchema }) body: z.infer<typeof reasonSchema>, @Ip() ip: string) {
    const payout = await this.wallet.rejectPayout(payoutId, actor.id, body.reason);
    await this.audit.log(actor.id, 'monetisation.payout.reject', { type: 'payoutRequest', id: payoutId }, { after: payout.status, amountMinor: payout.amountMinor, reason: body.reason }, ip);
    return payout;
  }

  /* ───────────── Payments ───────────── */

  @Get('payments')
  payments(@Query({ schema: adminPaymentsQuery }) q: z.infer<typeof adminPaymentsQuery>) {
    return this.service.paymentsList(q, page(q));
  }

  @Get('payments/:id')
  payment(@Param('id', id) orderId: string) {
    return this.service.paymentDetail(orderId);
  }

  @Roles('ADMIN')
  @HttpCode(200)
  @Post('payments/:id/refund')
  async refund(@CurrentUser() actor: AuthUser, @Param('id', id) orderId: string, @Body({ schema: refundSchema }) body: z.infer<typeof refundSchema>, @Ip() ip: string) {
    const result = await this.service.refund(orderId, actor.id, body);
    await this.audit.log(actor.id, 'monetisation.payment.refund', { type: 'paymentOrder', id: orderId }, { refundId: result.refund.id, amountMinor: result.refund.amountMinor, reason: body.reason, status: result.refund.status }, ip);
    return result;
  }

  @Get('webhook-events')
  webhookEvents(@Query({ schema: webhookEventsQuery }) q: z.infer<typeof webhookEventsQuery>) {
    return this.service.webhookEvents(q, page(q));
  }

  @Get('suspicious')
  suspicious(@Query({ schema: suspiciousQuery }) q: z.infer<typeof suspiciousQuery>) {
    return this.service.suspicious(q.days, q.rapidCount);
  }

  /** Per-creator payouts and TDS for one financial year. `?format=csv` downloads a spreadsheet. */
  @Roles('ADMIN')
  @Get('reports/payouts')
  async taxReport(@CurrentUser() actor: AuthUser, @Query({ schema: taxReportQuery }) q: z.infer<typeof taxReportQuery>, @Res({ passthrough: true }) res: Response, @Ip() ip: string) {
    const report = await this.service.taxReport(q.financialYear);
    if (q.format !== 'csv') return report;
    await this.audit.log(actor.id, 'monetisation.report.export', { type: 'report', id: `payouts-${report.financialYear}` }, { rows: report.rows.length }, ip);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="waylo-payouts-${report.financialYear}.csv"`);
    return this.service.taxReportCsv(report);
  }
}
