import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { toUserSummary, type UserSummaryDto, userSummarySelect } from '../../common/dto/shared.js';
import { createdAtCursorOf, createdAtCursorWhere, type Page, toPage } from '../../common/http/pagination.js';
import { enumToApi } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { adminContentQuery, CONTENT_KINDS } from './admin.schemas.js';
import { AuditService } from './audit.service.js';

export type ContentKind = (typeof CONTENT_KINDS)[number];
const SINGULAR: Record<ContentKind, string> = { posts: 'post', comments: 'comment', stories: 'story', groups: 'group', communities: 'community' };

export interface AdminContentDto {
  id: string;
  kind: string;
  /** Author, organiser or owner. */
  owner: UserSummaryDto;
  /** Caption, comment text, or name. */
  text: string;
  detail?: string;
  removed: boolean;
  removedAt?: string;
  removedReason?: string;
  createdAt: string;
}

type Query = z.infer<typeof adminContentQuery>;

/**
 * Moderation of user content. "Remove" sets `removedAt`: the row stays for
 * appeals and audit, and every user-facing query filters removed rows out.
 */
@Injectable()
export class AdminContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(kind: ContentKind, query: Query): Promise<Page<AdminContentDto>> {
    const removed = query.removed === 'true' ? { removedAt: { not: null } } : query.removed === 'false' ? { removedAt: null } : {};
    const paging = { orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }], take: query.limit + 1 };
    const cursor = createdAtCursorWhere(query.cursor);
    const contains = query.q ? { contains: query.q, mode: 'insensitive' as const } : undefined;
    const row = (kindName: string, r: { id: string; removedAt: Date | null; createdAt: Date }, owner: Parameters<typeof toUserSummary>[0], body: string, detail?: string, reason?: string | null): AdminContentDto => ({
      id: r.id,
      kind: kindName,
      owner: toUserSummary(owner),
      text: body,
      detail,
      removed: r.removedAt !== null,
      removedAt: r.removedAt?.toISOString(),
      removedReason: reason ?? undefined,
      createdAt: r.createdAt.toISOString(),
    });

    switch (kind) {
      case 'posts': {
        const rows = await this.prisma.post.findMany({ where: { deletedAt: null, authorId: query.userId, caption: contains, ...removed, ...cursor }, ...paging, include: { author: { select: userSummarySelect } } });
        return toPage(rows, query.limit, createdAtCursorOf, (r) => row('post', r, r.author, r.caption, `${enumToApi(r.kind)} · ${enumToApi(r.visibility)} · ${r.likeCount} likes · ${r.commentCount} comments`, r.removedReason));
      }
      case 'comments': {
        const rows = await this.prisma.comment.findMany({ where: { deletedAt: null, authorId: query.userId, text: contains, ...removed, ...cursor }, ...paging, include: { author: { select: userSummarySelect } } });
        return toPage(rows, query.limit, createdAtCursorOf, (r) => row('comment', r, r.author, r.text, `on post ${r.postId}`));
      }
      case 'stories': {
        const rows = await this.prisma.story.findMany({ where: { deletedAt: null, authorId: query.userId, caption: contains, ...removed, ...cursor }, ...paging, include: { author: { select: userSummarySelect } } });
        return toPage(rows, query.limit, createdAtCursorOf, (r) => row('story', r, r.author, r.caption ?? '', `${r.expiresAt > new Date() ? 'live' : 'expired'} · ${r.viewCount} views`));
      }
      case 'groups': {
        const rows = await this.prisma.group.findMany({ where: { organiserId: query.userId, name: contains, ...removed, ...cursor }, ...paging, include: { organiser: { select: userSummarySelect } } });
        return toPage(rows, query.limit, createdAtCursorOf, (r) => row('group', r, r.organiser, r.name, `${enumToApi(r.activityType)} · ${enumToApi(r.visibility)} · ${enumToApi(r.status)} · ${r.startName} → ${r.destinationName}`));
      }
      case 'communities': {
        const rows = await this.prisma.community.findMany({ where: { ownerId: query.userId, name: contains, ...removed, ...cursor }, ...paging, include: { owner: { select: userSummarySelect } } });
        return toPage(rows, query.limit, createdAtCursorOf, (r) => row('community', r, r.owner, r.name, `${r.memberCount} members${r.isPrivate ? ' · private' : ''}`));
      }
    }
  }

  async remove(actor: AuthUser, kind: ContentKind, id: string, reason: string, ip?: string): Promise<{ id: string; removed: true }> {
    const changed = await this.setRemoved(kind, id, new Date(), reason);
    if (changed === null) throw new NotFoundException('Content not found');
    if (!changed) throw new BadRequestException('This content has already been removed');
    await this.audit.log(actor.id, `${SINGULAR[kind]}.remove`, { type: SINGULAR[kind], id }, { reason }, ip);
    return { id, removed: true };
  }

  async restore(actor: AuthUser, kind: ContentKind, id: string, ip?: string): Promise<{ id: string; removed: false }> {
    const changed = await this.setRemoved(kind, id, null, null);
    if (changed === null) throw new NotFoundException('Content not found');
    if (!changed) throw new BadRequestException('This content is not removed');
    await this.audit.log(actor.id, `${SINGULAR[kind]}.restore`, { type: SINGULAR[kind], id }, undefined, ip);
    return { id, removed: false };
  }

  /**
   * Sets or clears `removedAt`. Returns null when the row does not exist and
   * false when it is already in the requested state. Counters that exclude
   * removed rows (a user's post count, a post's comment count) move with it.
   */
  async setRemoved(kind: ContentKind, id: string, at: Date | null, reason: string | null): Promise<boolean | null> {
    const from = at ? { removedAt: null } : { removedAt: { not: null } };
    const step = at ? -1 : 1;
    return this.prisma.$transaction(async (tx) => {
      switch (kind) {
        case 'posts': {
          const post = await tx.post.findUnique({ where: { id }, select: { authorId: true, deletedAt: true } });
          if (!post || post.deletedAt) return null;
          const { count } = await tx.post.updateMany({ where: { id, ...from }, data: { removedAt: at, removedReason: reason } });
          if (count) await tx.$executeRaw`UPDATE "users" SET "postCount" = GREATEST("postCount" + ${step}, 0) WHERE "id" = ${post.authorId}::uuid`;
          return count > 0;
        }
        case 'comments': {
          const comment = await tx.comment.findUnique({ where: { id }, select: { postId: true, parentId: true, deletedAt: true } });
          if (!comment || comment.deletedAt) return null;
          const { count } = await tx.comment.updateMany({ where: { id, ...from }, data: { removedAt: at } });
          if (count) {
            await tx.$executeRaw`UPDATE "posts" SET "commentCount" = GREATEST("commentCount" + ${step}, 0) WHERE "id" = ${comment.postId}::uuid`;
            if (comment.parentId) await tx.$executeRaw`UPDATE "comments" SET "replyCount" = GREATEST("replyCount" + ${step}, 0) WHERE "id" = ${comment.parentId}::uuid`;
          }
          return count > 0;
        }
        case 'stories': {
          const story = await tx.story.findUnique({ where: { id }, select: { deletedAt: true } });
          if (!story || story.deletedAt) return null;
          return (await tx.story.updateMany({ where: { id, ...from }, data: { removedAt: at } })).count > 0;
        }
        case 'groups': {
          if (!(await tx.group.findUnique({ where: { id }, select: { id: true } }))) return null;
          const { count } = await tx.group.updateMany({ where: { id, ...from }, data: { removedAt: at } });
          // Nobody may keep broadcasting their position into a group that has been taken down.
          if (count && at) await tx.groupMember.updateMany({ where: { groupId: id, sharingLocation: true }, data: { sharingLocation: false, sharingEndedAt: at } });
          return count > 0;
        }
        case 'communities': {
          if (!(await tx.community.findUnique({ where: { id }, select: { id: true } }))) return null;
          return (await tx.community.updateMany({ where: { id, ...from }, data: { removedAt: at } })).count > 0;
        }
      }
    });
  }
}
