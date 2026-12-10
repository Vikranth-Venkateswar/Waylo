import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { decodeCursor, type Page, type PageQuery, toPage } from '../../common/http/pagination.js';
import { apiToEnum, enumToApi } from '../../common/http/schemas.js';
import { PrismaService, type Tx } from '../../common/prisma/prisma.service.js';
import { type CreatorProfile, type EarningSource, type PayoutRequest, type PayoutStatus, Prisma } from '../../generated/prisma/client.js';
import { type CommissionRatesDto, CreatorsService, toCommissionRates } from '../monetisation/creators.service.js';
import { type BalancesDto, LedgerService } from '../monetisation/ledger.service.js';
import { bpsOf, financialYearOf } from '../monetisation/money.js';
import { type AfterCommit, PaymentsService } from '../monetisation/payments.service.js';
import { PAYOUT_PROVIDER, type PayoutEvent, type PayoutProvider } from '../monetisation/providers/payment-provider.js';
import { SettingsService } from '../monetisation/settings.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { KYC_VERIFIER, type KycVerifier } from './kyc-verifier.js';
import { assertPiiKeyAvailable, decryptPii, encryptPii, last4, maskGstin } from './pii.js';
import type { KycSubmitInput, LedgerQuery } from './wallet.schemas.js';

export interface KycDto {
  status: string;
  legalName?: string;
  /** Only ever the last four characters. */
  panLast4?: string;
  bankAccountLast4?: string;
  bankIfsc?: string;
  bankAccountName?: string;
  bankVerified: boolean;
  /** Masked: a GSTIN embeds the PAN. */
  gstin?: string;
  submittedAt?: string;
  reviewedAt?: string;
  rejectionReason?: string;
}

export function toKycDto(p: CreatorProfile): KycDto {
  return {
    status: enumToApi(p.kycStatus),
    legalName: p.legalName ?? undefined,
    panLast4: p.panLast4 ?? undefined,
    bankAccountLast4: p.bankAccountLast4 ?? undefined,
    bankIfsc: p.bankIfsc ?? undefined,
    bankAccountName: p.bankAccountName ?? undefined,
    bankVerified: p.bankVerifiedAt !== null,
    gstin: maskGstin(p.gstin),
    submittedAt: p.kycSubmittedAt?.toISOString(),
    reviewedAt: p.kycReviewedAt?.toISOString(),
    rejectionReason: p.kycStatus === 'REJECTED' ? (p.kycRejectionReason ?? undefined) : undefined,
  };
}

export interface CreatorStatusDto {
  eligibility: string;
  eligibilityNote?: string;
  approvedAt?: string;
  isFoundingCreator: boolean;
  /** The commission schedule that applies to this creator's earnings. */
  commission: CommissionRatesDto;
  /** False until the creator is attached to a programme: the rates shown are then the standard ones a new creator would get. */
  commissionConfirmed: boolean;
  kyc: KycDto;
}

export interface PayoutDto {
  id: string;
  amountMinor: number;
  tdsMinor: number;
  netMinor: number;
  currency: string;
  status: string;
  financialYear: string;
  failureReason?: string;
  reviewNote?: string;
  utr?: string;
  requestedAt: string;
  reviewedAt?: string;
  processedAt?: string;
}

type PayoutRow = PayoutRequest & { transactions?: { utr: string | null; status: string }[] };

export function toPayoutDto(p: PayoutRow): PayoutDto {
  return {
    id: p.id,
    amountMinor: p.amountMinor,
    tdsMinor: p.tdsMinor,
    netMinor: p.netMinor,
    currency: p.currency,
    status: enumToApi(p.status),
    financialYear: p.financialYear,
    failureReason: p.failureReason ?? undefined,
    reviewNote: p.reviewNote ?? undefined,
    utr: p.transactions?.find((t) => t.utr)?.utr ?? undefined,
    requestedAt: p.requestedAt.toISOString(),
    reviewedAt: p.reviewedAt?.toISOString(),
    processedAt: p.processedAt?.toISOString(),
  };
}

export type PayoutBlocker = 'notApproved' | 'kycRequired' | 'payoutInProgress' | 'belowMinimum';

export interface WalletDto {
  balances: BalancesDto;
  minWithdrawalMinor: number;
  /** Days an earning stays pending before it becomes available. */
  holdDays: number;
  canRequestPayout: boolean;
  /** Why a payout cannot be requested right now (empty when it can). */
  payoutBlockers: PayoutBlocker[];
  openPayout?: PayoutDto;
}

const OPEN: PayoutStatus[] = ['REQUESTED', 'APPROVED', 'PROCESSING'];
const requestedAtCursorOf = (r: { requestedAt: Date; id: string }) => ({ t: r.requestedAt.toISOString(), id: r.id });
export function requestedAtCursorWhere(cursor: string | undefined) {
  const c = decodeCursor<{ t: string; id: string }>(cursor);
  if (!c) return {};
  const t = new Date(c.t);
  if (Number.isNaN(t.getTime()) || typeof c.id !== 'string') throw new BadRequestException('Invalid cursor');
  return { OR: [{ requestedAt: { lt: t } }, { requestedAt: t, id: { lt: c.id } }] };
}

/**
 * The creator's side of monetisation: status and commission rate, wallet,
 * KYC and withdrawals; plus the payout state machine that administrators and
 * the payout provider's webhooks drive.
 *
 * A balance is never written. Requesting a payout inserts a hold in the
 * ledger; a rejected, cancelled, failed or reversed payout inserts the
 * release; a payout becomes PAID only from the provider's verified webhook.
 */
@Injectable()
export class WalletService implements OnModuleInit {
  private readonly logger = new Logger(WalletService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly creators: CreatorsService,
    private readonly ledger: LedgerService,
    private readonly settings: SettingsService,
    private readonly payments: PaymentsService,
    private readonly notifications: NotificationsService,
    @Inject(PAYOUT_PROVIDER) private readonly payoutProvider: PayoutProvider | null,
    @Inject(KYC_VERIFIER) private readonly kycVerifier: KycVerifier,
  ) {}

  onModuleInit(): void {
    this.payments.registerPayoutHandler((tx, event) => this.onPayoutEvent(tx, event));
  }

  get payoutProviderName(): string {
    return this.payoutProvider?.name ?? 'none';
  }

  /* ───────────── Status ───────────── */

  async apply(userId: string): Promise<CreatorStatusDto> {
    await this.creators.apply(userId);
    return this.status(userId);
  }

  async status(userId: string): Promise<CreatorStatusDto> {
    const profile = await this.creators.profile(userId);
    const { programme, joinedAt } = await this.creators.programmeOf(userId);
    return {
      eligibility: enumToApi(profile.eligibility),
      eligibilityNote: profile.eligibilityNote ?? undefined,
      approvedAt: profile.approvedAt?.toISOString(),
      isFoundingCreator: profile.programmeId !== null && programme.isFounding,
      commission: toCommissionRates(programme, joinedAt),
      commissionConfirmed: profile.programmeId !== null,
      kyc: toKycDto(profile),
    };
  }

  /* ───────────── Wallet ───────────── */

  async wallet(userId: string): Promise<WalletDto> {
    const [profile, balances, minWithdrawalMinor, holdDays, open] = await Promise.all([
      this.creators.profile(userId),
      this.ledger.balances(userId),
      this.settings.get('payout.minWithdrawalMinor'),
      this.settings.get('earnings.holdDays'),
      this.prisma.payoutRequest.findFirst({ where: { creatorId: userId, status: { in: OPEN } }, include: { transactions: { select: { utr: true, status: true } } } }),
    ]);
    const blockers: PayoutBlocker[] = [];
    if (profile.eligibility !== 'APPROVED') blockers.push('notApproved');
    if (profile.kycStatus !== 'VERIFIED') blockers.push('kycRequired');
    if (open) blockers.push('payoutInProgress');
    if (balances.availableMinor < minWithdrawalMinor || balances.availableMinor <= 0) blockers.push('belowMinimum');
    return { balances, minWithdrawalMinor, holdDays, canRequestPayout: blockers.length === 0, payoutBlockers: blockers, openPayout: open ? toPayoutDto(open) : undefined };
  }

  ledgerOf(userId: string, query: LedgerQuery) {
    const page: PageQuery = { limit: query.limit, cursor: query.cursor };
    return this.ledger.entries(userId, page, { source: query.source ? apiToEnum<EarningSource>(query.source) : undefined });
  }

  /* ───────────── KYC ───────────── */

  async kyc(userId: string): Promise<KycDto> {
    return toKycDto(await this.creators.profile(userId));
  }

  async submitKyc(userId: string, input: KycSubmitInput): Promise<KycDto> {
    assertPiiKeyAvailable();
    const profile = await this.creators.profile(userId);
    if (profile.eligibility === 'SUSPENDED') throw new ForbiddenException('Your creator account is suspended');
    if (await this.prisma.payoutRequest.count({ where: { creatorId: userId, status: { in: OPEN } } })) {
      throw new ConflictException('Payout details cannot be changed while a withdrawal is in progress');
    }
    const result = await this.kycVerifier.submit({ userId, legalName: input.legalName, pan: input.pan, bankAccountNumber: input.bankAccountNumber, bankIfsc: input.bankIfsc, bankAccountName: input.bankAccountName });
    const now = new Date();
    const updated = await this.prisma.creatorProfile.update({
      where: { userId },
      data: {
        legalName: input.legalName,
        panEncrypted: encryptPii(input.pan),
        panLast4: last4(input.pan),
        bankAccountEncrypted: encryptPii(input.bankAccountNumber),
        bankAccountLast4: last4(input.bankAccountNumber),
        bankIfsc: input.bankIfsc,
        bankAccountName: input.bankAccountName,
        gstin: input.gstin ? encryptPii(input.gstin) : null,
        // Any change puts the details back in front of a reviewer and drops the old bank beneficiary.
        kycStatus: result.status === 'verified' ? 'VERIFIED' : result.status === 'rejected' ? 'REJECTED' : 'PENDING',
        kycRejectionReason: result.status === 'rejected' ? (result.reason ?? 'Verification failed') : null,
        bankVerifiedAt: result.status === 'verified' && result.bankVerified ? now : null,
        kycSubmittedAt: now,
        kycReviewedAt: result.status === 'pending' ? null : now,
        kycReviewedById: null,
        payoutBeneficiaryId: null,
      },
    });
    return toKycDto(updated);
  }

  /** Admin decision on a pending submission. The caller writes the audit entry. */
  async reviewKyc(userId: string, adminId: string, decision: { verified: true } | { verified: false; reason: string }): Promise<{ before: string; kyc: KycDto }> {
    const profile = await this.prisma.creatorProfile.findUnique({ where: { userId } });
    if (!profile || profile.kycStatus === 'NOT_SUBMITTED' || !profile.panEncrypted || !profile.bankAccountEncrypted) throw new BadRequestException('This creator has not submitted KYC details');
    const now = new Date();
    const updated = await this.prisma.creatorProfile.update({
      where: { userId },
      data: decision.verified
        ? { kycStatus: 'VERIFIED', kycRejectionReason: null, bankVerifiedAt: now, kycReviewedAt: now, kycReviewedById: adminId }
        : { kycStatus: 'REJECTED', kycRejectionReason: decision.reason, bankVerifiedAt: null, kycReviewedAt: now, kycReviewedById: adminId },
    });
    await this.notifications.notify({
      userId,
      type: 'PAYOUT',
      text: decision.verified ? 'Your payout details were verified' : 'Your payout details were not accepted. Open your wallet to see why.',
      target: { kind: 'wallet' },
      force: true,
    });
    return { before: enumToApi(profile.kycStatus), kyc: toKycDto(updated) };
  }

  /* ───────────── Payouts: creator ───────────── */

  async payouts(userId: string, page: PageQuery): Promise<Page<PayoutDto>> {
    const rows = await this.prisma.payoutRequest.findMany({
      where: { creatorId: userId, ...requestedAtCursorWhere(page.cursor) },
      orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
      include: { transactions: { select: { utr: true, status: true } } },
    });
    return toPage(rows, page.limit, requestedAtCursorOf, toPayoutDto);
  }

  async requestPayout(userId: string, amountMinor: number): Promise<PayoutDto> {
    try {
      const payout = await this.prisma.$transaction(async (tx) => {
        // One money movement at a time per creator: the balance read below cannot go stale.
        await this.ledger.lock(tx, userId);
        const profile = await tx.creatorProfile.findUnique({ where: { userId } });
        if (!profile || profile.eligibility !== 'APPROVED') throw new ForbiddenException('Your account is not approved for creator monetisation');
        if (profile.kycStatus !== 'VERIFIED') throw new ForbiddenException('Verify your PAN and bank account before withdrawing');
        if (await tx.payoutRequest.count({ where: { creatorId: userId, status: { in: OPEN } } })) throw new ConflictException('You already have a withdrawal in progress');
        const min = await this.settings.get('payout.minWithdrawalMinor', tx);
        if (amountMinor < min) throw new BadRequestException(`The minimum withdrawal is ₹${(min / 100).toFixed(2)}`);
        const available = await this.ledger.availableMinor(userId, tx);
        if (amountMinor > available) throw new BadRequestException('The amount is more than your available balance');
        const row = await tx.payoutRequest.create({ data: { creatorId: userId, amountMinor, netMinor: amountMinor, financialYear: financialYearOf(new Date()) } });
        await this.ledger.holdForPayout(tx, { creatorId: userId, payoutRequestId: row.id, amountMinor });
        return row;
      });
      return toPayoutDto(payout);
    } catch (e) {
      // The partial unique index (one open payout per creator) is the last line of defence.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('You already have a withdrawal in progress');
      throw e;
    }
  }

  async cancelPayout(userId: string, payoutId: string): Promise<PayoutDto> {
    const row = await this.prisma.$transaction(async (tx) => {
      const payout = await this.lockPayout(tx, Prisma.sql`"id" = ${payoutId}::uuid`);
      if (!payout || payout.creatorId !== userId) throw new NotFoundException('Withdrawal not found');
      if (payout.status !== 'REQUESTED') throw new ConflictException('This withdrawal can no longer be cancelled');
      await this.ledger.lock(tx, userId);
      await this.ledger.releasePayoutHold(tx, { creatorId: userId, payoutRequestId: payout.id, amountMinor: payout.amountMinor, reason: 'Withdrawal cancelled' });
      return tx.payoutRequest.update({ where: { id: payout.id }, data: { status: 'CANCELLED', processedAt: new Date() } });
    });
    return toPayoutDto(row);
  }

  /* ───────────── Payouts: administrators ───────────── */

  private async lockPayout(tx: Tx, where: Prisma.Sql): Promise<PayoutRequest | null> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "payout_requests" WHERE ${where} FOR UPDATE`;
    return rows[0] ? tx.payoutRequest.findUnique({ where: { id: rows[0].id } }) : null;
  }

  /** Approves a request (recording TDS) and, when a payout provider is configured, starts the bank transfer. */
  async approvePayout(payoutId: string, adminId: string, note?: string): Promise<{ payout: PayoutDto; sent: boolean; message: string }> {
    await this.prisma.$transaction(async (tx) => {
      const payout = await this.lockPayout(tx, Prisma.sql`"id" = ${payoutId}::uuid`);
      if (!payout) throw new NotFoundException('Payout not found');
      if (payout.status !== 'REQUESTED') throw new ConflictException('Only a requested payout can be approved');
      const profile = await tx.creatorProfile.findUnique({ where: { userId: payout.creatorId } });
      if (!profile || profile.eligibility !== 'APPROVED' || profile.kycStatus !== 'VERIFIED') throw new ConflictException('The creator is not eligible for payouts (approval or KYC missing)');
      const tdsMinor = bpsOf(payout.amountMinor, await this.settings.get('payout.tdsBps', tx));
      await tx.payoutRequest.update({ where: { id: payout.id }, data: { status: 'APPROVED', tdsMinor, netMinor: payout.amountMinor - tdsMinor, reviewedById: adminId, reviewedAt: new Date(), reviewNote: note ?? null } });
    });
    return this.sendPayout(payoutId);
  }

  /**
   * Hands an APPROVED payout to the payout provider. Safe to call again after
   * a provider error: the provider request carries the payout id as its
   * idempotency key, and the row moves to PROCESSING only once.
   */
  async sendPayout(payoutId: string): Promise<{ payout: PayoutDto; sent: boolean; message: string }> {
    const payout = await this.prisma.payoutRequest.findUnique({ where: { id: payoutId } });
    if (!payout) throw new NotFoundException('Payout not found');
    if (payout.status !== 'APPROVED') throw new ConflictException('Only an approved payout can be sent');
    if (!this.payoutProvider) return { payout: toPayoutDto(payout), sent: false, message: 'Approved. No payout provider is configured, so the transfer cannot be sent yet.' };
    if (payout.netMinor <= 0) throw new ConflictException('Nothing to transfer after tax');

    const profile = await this.prisma.creatorProfile.findUniqueOrThrow({ where: { userId: payout.creatorId } });
    if (profile.kycStatus !== 'VERIFIED' || !profile.bankAccountEncrypted || !profile.bankIfsc) throw new ConflictException('The creator has no verified bank account');
    let created: Awaited<ReturnType<PayoutProvider['createPayout']>>;
    try {
      created = await this.payoutProvider.createPayout({
        payoutRequestId: payout.id,
        amountMinor: payout.netMinor,
        currency: payout.currency,
        beneficiary: { name: profile.bankAccountName ?? profile.legalName ?? '', accountNumber: decryptPii(profile.bankAccountEncrypted), ifsc: profile.bankIfsc, beneficiaryId: profile.payoutBeneficiaryId },
      });
    } catch (e) {
      this.logger.warn(`payout ${payout.id} could not be sent: ${e instanceof Error ? e.message : String(e)}`);
      return { payout: toPayoutDto(payout), sent: false, message: 'Approved, but the payout provider did not accept the transfer. Try sending it again.' };
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const locked = await this.lockPayout(tx, Prisma.sql`"id" = ${payoutId}::uuid`);
      if (!locked || locked.status !== 'APPROVED') return locked;
      await tx.payoutTransaction.create({ data: { payoutRequestId: payout.id, provider: this.payoutProvider!.name, providerRef: created.providerPayoutId, status: 'initiated', raw: (created.raw ?? undefined) as Prisma.InputJsonValue | undefined } });
      if (created.beneficiaryId && created.beneficiaryId !== profile.payoutBeneficiaryId) await tx.creatorProfile.update({ where: { userId: payout.creatorId }, data: { payoutBeneficiaryId: created.beneficiaryId } });
      return tx.payoutRequest.update({ where: { id: payout.id }, data: { status: 'PROCESSING', provider: this.payoutProvider!.name, providerPayoutId: created.providerPayoutId } });
    });
    return { payout: toPayoutDto(updated ?? payout), sent: true, message: 'Transfer started. It is marked paid when the payout provider confirms it.' };
  }

  async rejectPayout(payoutId: string, adminId: string, reason: string): Promise<PayoutDto> {
    const row = await this.prisma.$transaction(async (tx) => {
      const payout = await this.lockPayout(tx, Prisma.sql`"id" = ${payoutId}::uuid`);
      if (!payout) throw new NotFoundException('Payout not found');
      // An approved payout that was never handed to a provider can still be rejected.
      if (payout.status !== 'REQUESTED' && payout.status !== 'APPROVED') throw new ConflictException('This payout can no longer be rejected');
      await this.ledger.lock(tx, payout.creatorId);
      await this.ledger.releasePayoutHold(tx, { creatorId: payout.creatorId, payoutRequestId: payout.id, amountMinor: payout.amountMinor, reason: 'Withdrawal rejected' });
      return tx.payoutRequest.update({ where: { id: payout.id }, data: { status: 'REJECTED', reviewedById: adminId, reviewedAt: new Date(), reviewNote: reason, processedAt: new Date() } });
    });
    await this.notifications.notify({ userId: row.creatorId, type: 'PAYOUT', text: 'Your withdrawal request was not approved. The amount is back in your available balance.', target: { kind: 'wallet' }, force: true });
    return toPayoutDto(row);
  }

  /* ───────────── Payouts: provider webhooks ───────────── */

  /** Runs inside the transaction that records the (already verified, de-duplicated) provider event. */
  private async onPayoutEvent(tx: Tx, event: PayoutEvent): Promise<AfterCommit | void> {
    const isUuid = event.referenceId && /^[0-9a-f-]{36}$/i.test(event.referenceId);
    const payout =
      (await this.lockPayout(tx, Prisma.sql`"providerPayoutId" = ${event.providerPayoutId}`)) ??
      // The webhook can overtake our own write of the provider's id; the provider echoes our id back.
      (isUuid ? await this.lockPayout(tx, Prisma.sql`"id" = ${event.referenceId}::uuid AND "status" = 'APPROVED'`) : null);
    if (!payout) return;
    const provider = payout.provider ?? this.payoutProviderName;
    const record = (status: string) => tx.payoutTransaction.create({ data: { payoutRequestId: payout.id, provider, providerRef: event.providerPayoutId, status, utr: event.utr ?? null, raw: { kind: event.kind, reason: event.reason ?? null } } });
    const notify = (text: string): AfterCommit => () => this.notifications.notify({ userId: payout.creatorId, type: 'PAYOUT', text, target: { kind: 'wallet' }, force: true });

    if (event.kind === 'payout.processed') {
      if (payout.status !== 'PROCESSING' && payout.status !== 'APPROVED') return;
      await this.ledger.lock(tx, payout.creatorId);
      await this.ledger.recordPayoutPaid(tx, { creatorId: payout.creatorId, payoutRequestId: payout.id, amountMinor: payout.amountMinor });
      await record('processed');
      await tx.payoutRequest.update({ where: { id: payout.id }, data: { status: 'PAID', provider, providerPayoutId: event.providerPayoutId, processedAt: new Date(), failureReason: null } });
      return notify('Your withdrawal was paid to your bank account');
    }

    if (event.kind === 'payout.failed') {
      if (payout.status !== 'PROCESSING' && payout.status !== 'APPROVED') return;
      await this.ledger.lock(tx, payout.creatorId);
      await this.ledger.releasePayoutHold(tx, { creatorId: payout.creatorId, payoutRequestId: payout.id, amountMinor: payout.amountMinor, reason: 'Transfer failed' });
      await record('failed');
      await tx.payoutRequest.update({ where: { id: payout.id }, data: { status: 'FAILED', provider, providerPayoutId: event.providerPayoutId, processedAt: new Date(), failureReason: (event.reason ?? 'The bank transfer failed').slice(0, 300) } });
      return notify('Your withdrawal could not be completed. The amount is back in your available balance.');
    }

    // payout.reversed: the bank returned the money, before or after we heard it was paid.
    if (payout.status !== 'PAID' && payout.status !== 'PROCESSING') return;
    await this.ledger.lock(tx, payout.creatorId);
    if (payout.status === 'PAID') await this.ledger.recordPayoutPaid(tx, { creatorId: payout.creatorId, payoutRequestId: payout.id, amountMinor: payout.amountMinor, reversal: true });
    await this.ledger.releasePayoutHold(tx, { creatorId: payout.creatorId, payoutRequestId: payout.id, amountMinor: payout.amountMinor, reason: 'Transfer reversed by the bank' });
    await record('reversed');
    await tx.payoutRequest.update({ where: { id: payout.id }, data: { status: 'FAILED', processedAt: new Date(), failureReason: (event.reason ?? 'The bank reversed the transfer').slice(0, 300) } });
    return notify('Your bank returned the withdrawal. The amount is back in your available balance.');
  }
}
