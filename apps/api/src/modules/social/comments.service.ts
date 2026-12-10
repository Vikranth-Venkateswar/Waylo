import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AccessService } from '../../common/access/access.service.js';
import { toUserSummary, type UserSummaryDto, userSummarySelect } from '../../common/dto/shared.js';
import type { Page, PageQuery } from '../../common/http/pagination.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { slicePage, timeIdCursor } from '../users/paging.js';
import { PostsReader } from './posts.reader.js';
import { PostsService } from './posts.service.js';
import type { CommentsQuery, CreateCommentInput } from './social.schemas.js';

const commentSelect = {
  id: true,
  postId: true,
  authorId: true,
  parentId: true,
  text: true,
  likeCount: true,
  replyCount: true,
  createdAt: true,
  author: { select: userSummarySelect },
} satisfies Prisma.CommentSelect;
type CommentRow = Prisma.CommentGetPayload<{ select: typeof commentSelect }>;

/** Mirrors the mobile app's `Comment` model, plus reply count and the viewer's like. */
export interface CommentDto {
  id: string;
  postId: string;
  author: UserSummaryDto;
  text: string;
  createdAt: string;
  likeCount: number;
  /** Set for replies. */
  parentId?: string;
  replyCount: number;
  viewer: { liked: boolean };
}

@Injectable()
export class CommentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly posts: PostsReader,
    private readonly postsService: PostsService,
    private readonly notifications: NotificationsService,
  ) {}

  private async toDtos(rows: CommentRow[], viewerId: string | null): Promise<CommentDto[]> {
    const likes =
      viewerId && rows.length
        ? await this.prisma.commentLike.findMany({ where: { userId: viewerId, commentId: { in: rows.map((r) => r.id) } }, select: { commentId: true } })
        : [];
    const liked = new Set(likes.map((l) => l.commentId));
    return rows.map((r) => ({
      id: r.id,
      postId: r.postId,
      author: toUserSummary(r.author),
      text: r.text,
      createdAt: r.createdAt.toISOString(),
      likeCount: r.likeCount,
      parentId: r.parentId ?? undefined,
      replyCount: r.replyCount,
      viewer: { liked: liked.has(r.id) },
    }));
  }

  /** Oldest first (a conversation reads top to bottom). Comments by blocked or inactive users are left out. */
  private async page(where: Prisma.CommentWhereInput, viewerId: string | null, page: PageQuery): Promise<Page<CommentDto>> {
    const blocked = await this.access.blockedIds(viewerId);
    const c = timeIdCursor(page.cursor);
    const rows = await this.prisma.comment.findMany({
      where: {
        ...where,
        deletedAt: null,
        removedAt: null,
        author: { status: 'ACTIVE' },
        authorId: blocked.length ? { notIn: blocked } : undefined,
        ...(c ? { OR: [{ createdAt: { gt: c.t } }, { createdAt: c.t, id: { gt: c.id } }] } : {}),
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: page.limit + 1,
      select: commentSelect,
    });
    const { slice, nextCursor } = slicePage(rows, page.limit, (r) => ({ t: r.createdAt.toISOString(), id: r.id }));
    return { items: await this.toDtos(slice, viewerId), nextCursor };
  }

  async list(postId: string, viewerId: string | null, query: CommentsQuery): Promise<Page<CommentDto>> {
    await this.posts.requireVisible(postId, viewerId);
    return this.page(query.flat ? { postId } : { postId, parentId: null }, viewerId, query);
  }

  async replies(commentId: string, viewerId: string | null, page: PageQuery): Promise<Page<CommentDto>> {
    const parent = await this.prisma.comment.findFirst({ where: { id: commentId, deletedAt: null, removedAt: null }, select: { postId: true } });
    if (!parent) throw new NotFoundException('Comment not found');
    await this.posts.requireVisible(parent.postId, viewerId);
    return this.page({ parentId: commentId }, viewerId, page);
  }

  async create(authorId: string, postId: string, input: CreateCommentInput): Promise<CommentDto> {
    const post = await this.posts.requireVisible(postId, authorId);
    let parentId: string | null = null;
    let parentAuthorId: string | null = null;
    if (input.parentId) {
      const parent = await this.prisma.comment.findFirst({
        where: { id: input.parentId, postId, deletedAt: null, removedAt: null },
        select: { id: true, parentId: true, authorId: true },
      });
      if (!parent) throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'invalid_parent', message: 'The comment you are replying to no longer exists' });
      // Replies are one level deep: a reply to a reply joins the same thread.
      parentId = parent.parentId ?? parent.id;
      parentAuthorId = parent.authorId;
    }
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.comment.create({ data: { postId, authorId, parentId, text: input.text }, select: commentSelect });
      await tx.post.update({ where: { id: postId }, data: { commentCount: { increment: 1 } } });
      if (parentId) await tx.comment.update({ where: { id: parentId }, data: { replyCount: { increment: 1 } } });
      return created;
    });

    await this.notifications.notify({
      userId: post.authorId,
      type: 'COMMENT',
      actorId: authorId,
      text: 'commented on your post',
      target: { kind: 'post', id: postId },
      previewMediaId: post.firstMediaId ?? undefined,
      data: { commentId: row.id },
    });
    if (parentAuthorId && parentAuthorId !== post.authorId) {
      await this.notifications.notify({
        userId: parentAuthorId,
        type: 'COMMENT',
        actorId: authorId,
        text: 'replied to your comment',
        target: { kind: 'post', id: postId },
        previewMediaId: post.firstMediaId ?? undefined,
        data: { commentId: row.id },
      });
    }
    await this.postsService.notifyMentions(authorId, input.text, postId, post.firstMediaId ?? undefined, 'mentioned you in a comment');
    return (await this.toDtos([row], authorId))[0]!;
  }

  /** The comment's author or the post's author may delete it. Its replies go with it. */
  async remove(userId: string, commentId: string): Promise<void> {
    const comment = await this.prisma.comment.findFirst({
      where: { id: commentId, deletedAt: null },
      select: { id: true, authorId: true, postId: true, parentId: true, post: { select: { authorId: true } } },
    });
    if (!comment) throw new NotFoundException('Comment not found');
    if (comment.authorId !== userId && comment.post.authorId !== userId) throw new ForbiddenException('You cannot delete this comment');
    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const self = await tx.comment.updateMany({ where: { id: commentId, deletedAt: null }, data: { deletedAt: now } });
      if (self.count !== 1) return;
      const replies = comment.parentId ? { count: 0 } : await tx.comment.updateMany({ where: { parentId: commentId, deletedAt: null }, data: { deletedAt: now } });
      await tx.post.update({ where: { id: comment.postId }, data: { commentCount: { decrement: 1 + replies.count } } });
      if (comment.parentId) await tx.comment.updateMany({ where: { id: comment.parentId, replyCount: { gt: 0 } }, data: { replyCount: { decrement: 1 } } });
    });
  }

  private async requireVisibleComment(commentId: string, viewerId: string) {
    const comment = await this.prisma.comment.findFirst({ where: { id: commentId, deletedAt: null, removedAt: null }, select: { id: true, authorId: true, postId: true } });
    if (!comment) throw new NotFoundException('Comment not found');
    await this.posts.requireVisible(comment.postId, viewerId);
    return comment;
  }

  async like(userId: string, commentId: string): Promise<{ liked: boolean; likeCount: number }> {
    const comment = await this.requireVisibleComment(commentId, userId);
    const likeCount = await this.prisma.$transaction(async (tx) => {
      const created = await tx.commentLike.createMany({ data: [{ commentId, userId }], skipDuplicates: true });
      const row = await tx.comment.update({ where: { id: commentId }, data: { likeCount: { increment: created.count } }, select: { likeCount: true } });
      return row.likeCount;
    });
    await this.notifications.notify({
      userId: comment.authorId,
      type: 'LIKE',
      actorId: userId,
      text: 'liked your comment',
      target: { kind: 'post', id: comment.postId },
      data: { commentId },
      dedupe: true,
    });
    return { liked: true, likeCount };
  }

  async unlike(userId: string, commentId: string): Promise<{ liked: boolean; likeCount: number }> {
    const comment = await this.prisma.comment.findFirst({ where: { id: commentId, deletedAt: null }, select: { id: true } });
    if (!comment) throw new NotFoundException('Comment not found');
    const likeCount = await this.prisma.$transaction(async (tx) => {
      const removed = await tx.commentLike.deleteMany({ where: { commentId, userId } });
      const row = await tx.comment.update({ where: { id: commentId }, data: { likeCount: { decrement: removed.count } }, select: { likeCount: true } });
      return row.likeCount;
    });
    return { liked: false, likeCount };
  }
}
