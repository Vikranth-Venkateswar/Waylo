import { Injectable } from '@nestjs/common';
import type { Prisma, Visibility } from '../../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * The one place that answers "may this viewer see that person's content?".
 * Every module that returns user-generated content goes through it, so
 * blocking, private accounts and followers-only visibility behave the same
 * everywhere (feed, search, profiles, activities, live maps, messages).
 *
 * `viewerId` is null for an anonymous caller.
 */
@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService) {}

  /** Ids of users the viewer has blocked or who have blocked the viewer. */
  async blockedIds(viewerId: string | null): Promise<string[]> {
    if (!viewerId) return [];
    const rows = await this.prisma.block.findMany({
      where: { OR: [{ blockerId: viewerId }, { blockedId: viewerId }] },
      select: { blockerId: true, blockedId: true },
    });
    return [...new Set(rows.map((r) => (r.blockerId === viewerId ? r.blockedId : r.blockerId)))];
  }

  async isBlockedEitherWay(a: string, b: string): Promise<boolean> {
    if (a === b) return false;
    const row = await this.prisma.block.findFirst({
      where: { OR: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] },
      select: { blockerId: true },
    });
    return row !== null;
  }

  /** True when `viewerId` follows `targetId` with an accepted follow. */
  async follows(viewerId: string | null, targetId: string): Promise<boolean> {
    if (!viewerId) return false;
    if (viewerId === targetId) return true;
    const row = await this.prisma.follow.findUnique({
      where: { followerId_followingId: { followerId: viewerId, followingId: targetId } },
      select: { status: true },
    });
    return row?.status === 'ACCEPTED';
  }

  /** Ids the viewer follows (accepted only). */
  async followingIds(viewerId: string | null): Promise<string[]> {
    if (!viewerId) return [];
    const rows = await this.prisma.follow.findMany({
      where: { followerId: viewerId, status: 'ACCEPTED' },
      select: { followingId: true },
    });
    return rows.map((r) => r.followingId);
  }

  /**
   * Whether the viewer may see one item with the given visibility owned by `owner`.
   * Rules: the owner always can; a block either way hides everything; PRIVATE is
   * owner-only; FOLLOWERS needs an accepted follow; PUBLIC content of a private
   * account also needs an accepted follow. Non-active owners are hidden.
   */
  async canView(
    viewerId: string | null,
    owner: { id: string; isPrivate: boolean; status?: string },
    visibility: Visibility = 'PUBLIC',
  ): Promise<boolean> {
    if (viewerId === owner.id) return true;
    if (owner.status && owner.status !== 'ACTIVE') return false;
    if (visibility === 'PRIVATE') return false;
    if (viewerId && (await this.isBlockedEitherWay(viewerId, owner.id))) return false;
    if (visibility === 'FOLLOWERS' || owner.isPrivate) return this.follows(viewerId, owner.id);
    return true;
  }

  /**
   * Prisma `where` fragment selecting the users whose PUBLIC content the viewer
   * may see in a list: active, not blocked either way, and either a public
   * account, the viewer themself, or someone the viewer follows.
   */
  async visibleAuthorWhere(viewerId: string | null): Promise<Prisma.UserWhereInput> {
    const [blocked, following] = await Promise.all([this.blockedIds(viewerId), this.followingIds(viewerId)]);
    const allowedPrivate = viewerId ? [viewerId, ...following] : [];
    return {
      status: 'ACTIVE',
      id: blocked.length ? { notIn: blocked } : undefined,
      OR: [{ isPrivate: false }, { id: { in: allowedPrivate } }],
    };
  }

  /**
   * `where` fragment for any model that has `visibility` and an owner relation
   * (posts via `author`, activities via `user`). Pass the name of the owner
   * id column and of the owner relation.
   */
  async visibleContentWhere<IdField extends string, Rel extends string>(
    viewerId: string | null,
    ownerIdField: IdField,
    ownerRelation: Rel,
  ): Promise<Record<string, unknown>> {
    const [blocked, following] = await Promise.all([this.blockedIds(viewerId), this.followingIds(viewerId)]);
    const mine = viewerId ? [{ [ownerIdField]: viewerId }] : [];
    return {
      OR: [
        ...mine,
        {
          [ownerIdField]: blocked.length ? { notIn: blocked } : undefined,
          [ownerRelation]: { status: 'ACTIVE' },
          OR: [
            { visibility: 'PUBLIC', [ownerRelation]: { isPrivate: false, status: 'ACTIVE' } },
            { visibility: { in: ['PUBLIC', 'FOLLOWERS'] }, [ownerIdField]: { in: following } },
          ],
        },
      ],
    };
  }
}
