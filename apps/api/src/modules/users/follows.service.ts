import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AccessService } from '../../common/access/access.service.js';
import type { Page, PageQuery } from '../../common/http/pagination.js';
import { PrismaService, type Tx } from '../../common/prisma/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { slicePage, timeIdCursor } from './paging.js';
import { userProfileSelect } from './users.reader.js';
import { type RelationshipDto, UsersService, type UserWithRelationshipDto } from './users.service.js';

/** Follows, follow requests and blocks. Counters only ever count ACCEPTED follows. */
@Injectable()
export class FollowsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly users: UsersService,
    private readonly notifications: NotificationsService,
  ) {}

  private async relationship(viewerId: string, targetId: string): Promise<RelationshipDto> {
    return (await this.users.relationships(viewerId, [targetId])).get(targetId)!;
  }

  /** Deletes a follow and fixes both counters. Returns the status the follow had, or null. */
  private async removeFollow(tx: Tx, followerId: string, followingId: string): Promise<'PENDING' | 'ACCEPTED' | null> {
    const rows = await tx.$queryRaw<{ status: 'PENDING' | 'ACCEPTED' }[]>`
      DELETE FROM "follows" WHERE "followerId" = ${followerId}::uuid AND "followingId" = ${followingId}::uuid RETURNING "status"::text AS "status"`;
    const status = rows[0]?.status ?? null;
    if (status === 'ACCEPTED') {
      await tx.user.update({ where: { id: followingId }, data: { followerCount: { decrement: 1 } } });
      await tx.user.update({ where: { id: followerId }, data: { followingCount: { decrement: 1 } } });
    }
    return status;
  }

  /** Idempotent. Private accounts get a request (`pending`) instead of a follow. */
  async follow(viewerId: string, targetId: string): Promise<RelationshipDto> {
    if (viewerId === targetId) throw new BadRequestException('You cannot follow yourself');
    const target = await this.users.requireVisibleUser(targetId, viewerId);
    if (await this.access.isBlockedEitherWay(viewerId, targetId)) {
      throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'blocked', message: 'Unblock this account to follow it' });
    }
    const status = target.isPrivate ? 'PENDING' : 'ACCEPTED';
    let created = false;
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.follow.create({ data: { followerId: viewerId, followingId: targetId, status } });
        if (status === 'ACCEPTED') {
          await tx.user.update({ where: { id: targetId }, data: { followerCount: { increment: 1 } } });
          await tx.user.update({ where: { id: viewerId }, data: { followingCount: { increment: 1 } } });
        }
      });
      created = true;
    } catch (e) {
      // Already following or already requested: nothing to do.
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
    }
    if (created) {
      await this.notifications.notify(
        status === 'ACCEPTED'
          ? { userId: targetId, type: 'FOLLOW', actorId: viewerId, text: 'started following you', target: { kind: 'user', id: viewerId }, dedupe: true }
          : { userId: targetId, type: 'FOLLOW_REQUEST', actorId: viewerId, text: 'requested to follow you', target: { kind: 'user', id: viewerId }, dedupe: true },
      );
    }
    return this.relationship(viewerId, targetId);
  }

  /** Idempotent. Also withdraws a pending request. */
  async unfollow(viewerId: string, targetId: string): Promise<RelationshipDto> {
    const removed = await this.prisma.$transaction((tx) => this.removeFollow(tx, viewerId, targetId));
    if (removed) {
      await this.notifications.retract({ userId: targetId, type: removed === 'ACCEPTED' ? 'FOLLOW' : 'FOLLOW_REQUEST', actorId: viewerId, target: { kind: 'user', id: viewerId } });
    }
    return this.relationship(viewerId, targetId);
  }

  /** Removes someone from the viewer's followers. */
  async removeFollower(viewerId: string, followerId: string): Promise<void> {
    const removed = await this.prisma.$transaction((tx) => this.removeFollow(tx, followerId, viewerId));
    if (!removed) throw new NotFoundException('This person does not follow you');
  }

  async listRequests(viewerId: string, page: PageQuery): Promise<Page<UserWithRelationshipDto & { requestedAt: string }>> {
    const c = timeIdCursor(page.cursor);
    const rows = await this.prisma.follow.findMany({
      where: {
        followingId: viewerId,
        status: 'PENDING',
        follower: { status: 'ACTIVE' },
        ...(c ? { OR: [{ createdAt: { lt: c.t } }, { createdAt: c.t, followerId: { lt: c.id } }] } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { followerId: 'desc' }],
      take: page.limit + 1,
      select: { createdAt: true, followerId: true, follower: { select: userProfileSelect } },
    });
    const { slice, nextCursor } = slicePage(rows, page.limit, (r) => ({ t: r.createdAt.toISOString(), id: r.followerId }));
    const dtos = await this.users.toDtos(slice.map((r) => r.follower), viewerId);
    return { items: dtos.map((d, i) => ({ ...d, requestedAt: slice[i]!.createdAt.toISOString() })), nextCursor };
  }

  async acceptRequest(viewerId: string, followerId: string): Promise<void> {
    const accepted = await this.prisma.$transaction(async (tx) => {
      const result = await tx.follow.updateMany({ where: { followerId, followingId: viewerId, status: 'PENDING' }, data: { status: 'ACCEPTED' } });
      if (result.count !== 1) return false;
      await tx.user.update({ where: { id: viewerId }, data: { followerCount: { increment: 1 } } });
      await tx.user.update({ where: { id: followerId }, data: { followingCount: { increment: 1 } } });
      return true;
    });
    if (!accepted) throw new NotFoundException('Follow request not found');
    await this.notifications.retract({ userId: viewerId, type: 'FOLLOW_REQUEST', actorId: followerId, target: { kind: 'user', id: followerId } });
    await this.notifications.notify({ userId: followerId, type: 'FOLLOW', actorId: viewerId, text: 'accepted your follow request', target: { kind: 'user', id: viewerId }, dedupe: true });
  }

  async declineRequest(viewerId: string, followerId: string): Promise<void> {
    const result = await this.prisma.follow.deleteMany({ where: { followerId, followingId: viewerId, status: 'PENDING' } });
    if (result.count !== 1) throw new NotFoundException('Follow request not found');
    await this.notifications.retract({ userId: viewerId, type: 'FOLLOW_REQUEST', actorId: followerId, target: { kind: 'user', id: followerId } });
  }

  /** People who follow `userId`. Private accounts only show this to their followers. */
  async followers(userId: string, viewerId: string | null, page: PageQuery): Promise<Page<UserWithRelationshipDto>> {
    const owner = await this.users.requireVisibleUser(userId, viewerId);
    await this.users.assertCanViewContent(viewerId, owner);
    const blocked = await this.access.blockedIds(viewerId);
    const c = timeIdCursor(page.cursor);
    const rows = await this.prisma.follow.findMany({
      where: {
        followingId: userId,
        status: 'ACCEPTED',
        follower: { status: 'ACTIVE' },
        followerId: blocked.length ? { notIn: blocked } : undefined,
        ...(c ? { OR: [{ createdAt: { lt: c.t } }, { createdAt: c.t, followerId: { lt: c.id } }] } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { followerId: 'desc' }],
      take: page.limit + 1,
      select: { createdAt: true, followerId: true, follower: { select: userProfileSelect } },
    });
    const { slice, nextCursor } = slicePage(rows, page.limit, (r) => ({ t: r.createdAt.toISOString(), id: r.followerId }));
    return { items: await this.users.toDtos(slice.map((r) => r.follower), viewerId), nextCursor };
  }

  /** People `userId` follows. */
  async following(userId: string, viewerId: string | null, page: PageQuery): Promise<Page<UserWithRelationshipDto>> {
    const owner = await this.users.requireVisibleUser(userId, viewerId);
    await this.users.assertCanViewContent(viewerId, owner);
    const blocked = await this.access.blockedIds(viewerId);
    const c = timeIdCursor(page.cursor);
    const rows = await this.prisma.follow.findMany({
      where: {
        followerId: userId,
        status: 'ACCEPTED',
        following: { status: 'ACTIVE' },
        followingId: blocked.length ? { notIn: blocked } : undefined,
        ...(c ? { OR: [{ createdAt: { lt: c.t } }, { createdAt: c.t, followingId: { lt: c.id } }] } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { followingId: 'desc' }],
      take: page.limit + 1,
      select: { createdAt: true, followingId: true, following: { select: userProfileSelect } },
    });
    const { slice, nextCursor } = slicePage(rows, page.limit, (r) => ({ t: r.createdAt.toISOString(), id: r.followingId }));
    return { items: await this.users.toDtos(slice.map((r) => r.following), viewerId), nextCursor };
  }

  /* ───────────── Blocks ───────────── */

  /** Idempotent. Blocking removes follows and follow requests in both directions. */
  async block(viewerId: string, targetId: string): Promise<RelationshipDto> {
    if (viewerId === targetId) throw new BadRequestException('You cannot block yourself');
    const target = await this.prisma.user.findUnique({ where: { id: targetId }, select: { id: true, status: true } });
    if (!target || target.status === 'DELETED') throw new NotFoundException('User not found');
    await this.prisma.$transaction(async (tx) => {
      await tx.block.createMany({ data: [{ blockerId: viewerId, blockedId: targetId }], skipDuplicates: true });
      await this.removeFollow(tx, viewerId, targetId);
      await this.removeFollow(tx, targetId, viewerId);
    });
    // Neither side should keep notifications about the other's follows.
    await this.notifications.retract({ userId: targetId, type: 'FOLLOW', actorId: viewerId, target: { kind: 'user', id: viewerId } });
    await this.notifications.retract({ userId: targetId, type: 'FOLLOW_REQUEST', actorId: viewerId, target: { kind: 'user', id: viewerId } });
    await this.notifications.retract({ userId: viewerId, type: 'FOLLOW_REQUEST', actorId: targetId, target: { kind: 'user', id: targetId } });
    return this.relationship(viewerId, targetId);
  }

  async unblock(viewerId: string, targetId: string): Promise<RelationshipDto> {
    await this.prisma.block.deleteMany({ where: { blockerId: viewerId, blockedId: targetId } });
    return this.relationship(viewerId, targetId);
  }

  async blockedUsers(viewerId: string, page: PageQuery): Promise<Page<UserWithRelationshipDto>> {
    const c = timeIdCursor(page.cursor);
    const rows = await this.prisma.block.findMany({
      where: {
        blockerId: viewerId,
        blocked: { status: { not: 'DELETED' } },
        ...(c ? { OR: [{ createdAt: { lt: c.t } }, { createdAt: c.t, blockedId: { lt: c.id } }] } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { blockedId: 'desc' }],
      take: page.limit + 1,
      select: { createdAt: true, blockedId: true, blocked: { select: userProfileSelect } },
    });
    const { slice, nextCursor } = slicePage(rows, page.limit, (r) => ({ t: r.createdAt.toISOString(), id: r.blockedId }));
    return { items: await this.users.toDtos(slice.map((r) => r.blocked), viewerId), nextCursor };
  }
}
