import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { bunnyVideoId, storageKeysOfVariants } from '../media/bunny-stream.service.js';
import { ACCOUNT_DELETION_GRACE_DAYS } from './auth.service.js';

/**
 * Erases deleted accounts after the grace period: every row the user owns
 * (posts, comments, messages, activities and their GPS points, tokens …)
 * goes with the user through ON DELETE CASCADE. Media files are removed from
 * object storage by the media module, which listens for `account.purging`.
 */
@Injectable()
export class AccountPurgeService {
  private readonly logger = new Logger(AccountPurgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventEmitter2,
  ) {}

  @Cron('17 3 * * *', { timeZone: 'UTC' })
  async purgeDue(): Promise<number> {
    // A Postgres advisory lock keeps this to one instance when several run.
    const [lock] = await this.prisma.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_lock(7310001) AS locked`;
    if (!lock?.locked) return 0;
    try {
      const cutoff = new Date(Date.now() - ACCOUNT_DELETION_GRACE_DAYS * 86_400_000);
      const due = await this.prisma.user.findMany({
        where: { status: 'DELETED', deletedAt: { lt: cutoff }, NOT: { email: { endsWith: ANONYMISED_EMAIL_DOMAIN } } },
        select: { id: true },
        take: 200,
      });
      let done = 0;
      for (const { id } of due) {
        // One account that cannot be erased must not stop the rest of the batch.
        try {
          await this.purge(id);
          done++;
        } catch (e) {
          this.logger.error(`Could not purge account ${id}: ${(e as Error).message}`);
        }
      }
      if (done) this.logger.log(`Purged ${done} deleted account(s)`);
      return done;
    } finally {
      await this.prisma.$queryRaw`SELECT pg_advisory_unlock(7310001)`;
    }
  }

  /**
   * Permanently erases one account and everything it owns. Returns 'anonymised'
   * when the account holds records that must be retained (payments, ledger
   * entries, payouts, contracts reference users with ON DELETE RESTRICT): the
   * row is kept as an anonymous, sign-in-disabled shell so those records stay
   * auditable, and its personal details are removed.
   */
  async purge(userId: string): Promise<'deleted' | 'anonymised'> {
    const keys = await this.prisma.media.findMany({ where: { ownerId: userId }, select: { storageKey: true, thumbnailKey: true, variants: true } });
    const objectKeys = keys.flatMap((m) => [m.storageKey, m.thumbnailKey, ...storageKeysOfVariants(m.variants)]).filter((k): k is string => !!k);
    const bunnyVideos = keys.map((m) => bunnyVideoId(m.variants)).filter((g): g is string => !!g);
    await this.events.emitAsync('account.purging', { userId, objectKeys, bunnyVideos });
    try {
      await this.prisma.user.delete({ where: { id: userId } });
      return 'deleted';
    } catch (e) {
      if ((e as { code?: string }).code !== 'P2003') throw e;
    }
    const tag = userId.replace(/-/g, '').slice(0, 12);
    await this.prisma.refreshToken.deleteMany({ where: { userId } });
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        email: `deleted-${userId}${ANONYMISED_EMAIL_DOMAIN}`,
        emailVerifiedAt: null,
        phone: null,
        phoneVerifiedAt: null,
        passwordHash: null,
        username: `deleted_${tag}`,
        name: 'Deleted user',
        bio: '',
        locationText: '',
        website: null,
        vehicle: null,
        avatarMediaId: null,
        coverMediaId: null,
        status: 'DELETED',
        isVerified: false,
        notificationPrefs: {},
        lastSeenAt: null,
      },
    });
    this.logger.log(`Account ${userId} has retained financial records; anonymised instead of deleted`);
    return 'anonymised';
  }
}

/** Marks an account row kept only for retained records (never a real mailbox). */
export const ANONYMISED_EMAIL_DOMAIN = '@purged.invalid';
