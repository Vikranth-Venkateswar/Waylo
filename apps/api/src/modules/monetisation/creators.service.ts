import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService, type Tx } from '../../common/prisma/prisma.service.js';
import type { CommissionProgramme, CreatorProfile } from '../../generated/prisma/client.js';
import { platformBpsFor, type RevenueSource } from './money.js';
import { SettingsService } from './settings.service.js';

type Db = Tx | PrismaService;

/** Emitted after a creator is suspended from monetisation. Features stop taking money for them. */
export const CREATOR_SUSPENDED = 'creator.suspended';

export interface CommissionRatesDto {
  programmeKey: string;
  programmeName: string;
  isFounding: boolean;
  joinedAt?: string;
  /** Platform / creator shares in percent, e.g. { platform: 20, creator: 80 }. */
  subscriptions: { platform: number; creator: number };
}

const pct = (platformBps: number) => ({ platform: platformBps / 100, creator: (10_000 - platformBps) / 100 });

export function toCommissionRates(p: CommissionProgramme, joinedAt?: Date | null): CommissionRatesDto {
  return {
    programmeKey: p.key,
    programmeName: p.name,
    isFounding: p.isFounding,
    joinedAt: joinedAt?.toISOString(),
    subscriptions: pct(p.subscriptionPlatformBps),
  };
}

/**
 * Creator eligibility and commission programmes. The single place that
 * decides which commission schedule applies to a creator; nothing a client
 * sends is ever used for it.
 */
@Injectable()
export class CreatorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly events: EventEmitter2,
  ) {}

  async profile(userId: string, db: Db = this.prisma): Promise<CreatorProfile> {
    return db.creatorProfile.upsert({ where: { userId }, create: { userId }, update: {} });
  }

  async defaultProgramme(db: Db = this.prisma): Promise<CommissionProgramme> {
    const p = await db.commissionProgramme.findFirst({ where: { isDefault: true } });
    if (!p) throw new Error('No default commission programme is configured');
    return p;
  }

  /** The programme a creator approved at `at` joins: one whose enrolment window is open, else the default. */
  async programmeForEnrolment(at: Date, db: Db = this.prisma): Promise<CommissionProgramme> {
    const open = await db.commissionProgramme.findFirst({
      where: { active: true, isDefault: false, opensAt: { lte: at }, closesAt: { gt: at } },
      orderBy: { opensAt: 'desc' },
    });
    return open ?? this.defaultProgramme(db);
  }

  /** The programme attached to a creator (the default one until they are attached). */
  async programmeOf(creatorId: string, db: Db = this.prisma): Promise<{ programme: CommissionProgramme; joinedAt: Date | null }> {
    const profile = await db.creatorProfile.findUnique({ where: { userId: creatorId }, include: { programme: true } });
    if (profile?.programme) return { programme: profile.programme, joinedAt: profile.joinedProgrammeAt };
    return { programme: await this.defaultProgramme(db), joinedAt: null };
  }

  /** Platform share in basis points for this creator and kind of revenue. */
  async platformBps(creatorId: string, source: RevenueSource, db: Db = this.prisma): Promise<{ bps: number; programmeId: string }> {
    const { programme } = await this.programmeOf(creatorId, db);
    return { bps: platformBpsFor(programme, source), programmeId: programme.id };
  }

  async isApproved(userId: string, db: Db = this.prisma): Promise<boolean> {
    if (!(await this.settings.get('monetisation.requireCreatorApproval', db))) {
      const p = await db.creatorProfile.findUnique({ where: { userId }, select: { eligibility: true } });
      return p?.eligibility !== 'SUSPENDED';
    }
    const p = await db.creatorProfile.findUnique({ where: { userId }, select: { eligibility: true } });
    return p?.eligibility === 'APPROVED';
  }

  /** Throws 403 unless the user may use monetisation features as a creator. */
  async requireApproved(userId: string, db: Db = this.prisma): Promise<void> {
    if (!(await this.isApproved(userId, db))) throw new ForbiddenException('Your account is not approved for creator monetisation yet');
  }

  /** A user asks to join creator monetisation. */
  async apply(userId: string): Promise<CreatorProfile> {
    const profile = await this.profile(userId);
    if (profile.eligibility !== 'NOT_APPLIED') return profile;
    return this.prisma.creatorProfile.update({ where: { userId }, data: { eligibility: 'PENDING' } });
  }

  /**
   * Approves a creator and attaches the commission programme that is open at
   * that moment. A programme, once attached, is never replaced here: founding
   * rates stay with the account.
   */
  async approve(userId: string, adminId: string | null, now = new Date()): Promise<CreatorProfile> {
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!user) throw new NotFoundException('User not found');
      const profile = await this.profile(userId, tx);
      const programme = profile.programmeId ? null : await this.programmeForEnrolment(now, tx);
      const updated = await tx.creatorProfile.update({
        where: { userId },
        data: {
          eligibility: 'APPROVED',
          eligibilityNote: null,
          approvedAt: profile.approvedAt ?? now,
          approvedById: adminId,
          ...(programme ? { programmeId: programme.id, joinedProgrammeAt: now } : {}),
        },
      });
      await tx.user.update({ where: { id: userId }, data: { isCreator: true } });
      return updated;
    });
  }

  async setEligibility(userId: string, eligibility: 'PENDING' | 'SUSPENDED' | 'NOT_APPLIED', note: string | null): Promise<CreatorProfile> {
    await this.profile(userId);
    const updated = await this.prisma.creatorProfile.update({ where: { userId }, data: { eligibility, eligibilityNote: note } });
    if (eligibility === 'SUSPENDED') await this.events.emitAsync(CREATOR_SUSPENDED, { userId });
    return updated;
  }

  /** Moves a creator to another programme. Admin only; the caller writes the audit entry. */
  async setProgramme(userId: string, programmeId: string, now = new Date()): Promise<CreatorProfile> {
    const programme = await this.prisma.commissionProgramme.findUnique({ where: { id: programmeId } });
    if (!programme) throw new NotFoundException('Programme not found');
    await this.profile(userId);
    return this.prisma.creatorProfile.update({ where: { userId }, data: { programmeId, joinedProgrammeAt: now } });
  }
}
