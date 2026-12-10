import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Page, PageQuery } from '../../common/http/pagination.js';
import { apiToEnum } from '../../common/http/schemas.js';
import { PrismaService, type Tx } from '../../common/prisma/prisma.service.js';
import type { ContentCategory, PostKind, Prisma, Visibility } from '../../generated/prisma/client.js';
import { MediaService } from '../media/media.service.js';
import { EntitlementsService } from '../subscriptions/entitlements.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { slicePage, timeIdCursor } from '../users/paging.js';
import { UsersService } from '../users/users.service.js';
import { type PostDto, postSelect, PostsReader } from './posts.reader.js';
import { type CreatePostInput, extractHashtags, extractMentions, type UpdatePostInput, type UserPostsQuery } from './social.schemas.js';

const bad = (code: string, message: string) => new BadRequestException({ statusCode: 400, error: 'Bad Request', code, message });

@Injectable()
export class PostsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reader: PostsReader,
    private readonly users: UsersService,
    private readonly notifications: NotificationsService,
    private readonly entitlements: EntitlementsService,
    private readonly media: MediaService,
  ) {}

  /* ───────────── Create / edit / delete ───────────── */

  async create(authorId: string, input: CreatePostInput): Promise<PostDto> {
    const kind = apiToEnum<PostKind>(input.kind);
    const mediaIds = [...new Set(input.mediaIds)];

    // Media must be the author's own finished (or still processing) uploads.
    const media = mediaIds.length
      ? await this.prisma.media.findMany({
          where: { id: { in: mediaIds }, ownerId: authorId, status: { in: ['UPLOADED', 'PROCESSING', 'READY'] }, deletedAt: null },
          select: { id: true, type: true },
        })
      : [];
    if (media.length !== mediaIds.length) throw bad('invalid_media', 'Every media item must be one of your own uploads');
    const images = media.filter((m) => m.type === 'IMAGE').length;
    const videos = media.length - images;
    if (kind === 'PHOTO' && !(media.length === 1 && images === 1)) throw bad('invalid_media', 'A photo post needs exactly one image');
    if (kind === 'CAROUSEL' && media.length < 2) throw bad('invalid_media', 'A carousel needs at least two items');
    if ((kind === 'VIDEO' || kind === 'REEL') && !(media.length === 1 && videos === 1)) throw bad('invalid_media', 'A video post needs exactly one video');

    let category = input.category ? apiToEnum<ContentCategory>(input.category) : undefined;

    if (kind === 'ACTIVITY' && !input.activityId) throw bad('activity_required', 'An activity post needs activityId');
    if (input.activityId) {
      const activity = await this.prisma.activity.findFirst({
        where: { id: input.activityId, userId: authorId, status: 'COMPLETED', deletedAt: null },
        select: { type: true },
      });
      if (!activity) throw bad('invalid_activity', 'You can only share your own completed activities');
      category ??= activity.type as ContentCategory;
    }

    if (kind === 'GROUP_UPDATE' && !input.groupId) throw bad('group_required', 'A group update needs groupId');
    if (input.groupId) {
      const member = await this.prisma.groupMember.findFirst({
        where: { groupId: input.groupId, userId: authorId, status: 'JOINED', group: { removedAt: null } },
        select: { group: { select: { activityType: true } } },
      });
      if (!member) throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'not_group_member', message: 'Only members of the group can post updates for it' });
      category ??= member.group.activityType as ContentCategory;
    }

    if (input.communityId) {
      const member = await this.prisma.communityMember.findFirst({
        where: { communityId: input.communityId, userId: authorId, approved: true, community: { removedAt: null } },
        select: { userId: true },
      });
      if (!member) throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'not_community_member', message: 'Join the community to post in it' });
    }

    const exclusive = input.audience === 'subscribers';
    if (exclusive) {
      if (kind === 'ACTIVITY' || kind === 'GROUP_UPDATE' || input.communityId || input.activityId || input.groupId) {
        throw bad('exclusive_not_supported', 'Subscribers-only posts can be photos, carousels, videos or reels on your own profile');
      }
      await this.requirePlan(authorId);
    }
    // Exclusive media lives under the private storage prefix before the post exists; public media never does.
    await this.assertMediaFree(mediaIds, exclusive, null);
    await this.media.ensurePlacement(authorId, mediaIds, exclusive);

    // Exclusive posts are not indexed under hashtags: a tag page must not reveal what they contain.
    const tags = exclusive ? [] : [...new Set([...extractHashtags(input.caption), ...input.hashtags])].slice(0, 30);
    const finalCategory: ContentCategory = category ?? 'GENERAL';

    const postId = await this.prisma.$transaction(async (tx) => {
      const post = await tx.post.create({
        data: {
          authorId,
          kind,
          caption: input.caption,
          locationText: input.location || null,
          category: finalCategory,
          visibility: apiToEnum<Visibility>(input.visibility),
          subscribersOnly: exclusive,
          activityId: input.activityId ?? null,
          groupId: input.groupId ?? null,
          communityId: input.communityId ?? null,
          media: { create: mediaIds.map((mediaId, position) => ({ mediaId, position })) },
        },
        select: { id: true },
      });
      await this.attachHashtags(tx, post.id, tags, finalCategory);
      await tx.user.update({ where: { id: authorId }, data: { postCount: { increment: 1 } } });
      return post.id;
    });

    await this.notifyMentions(authorId, input.caption, postId, exclusive ? undefined : mediaIds[0], 'mentioned you in a post');
    return this.reader.getOne(postId, authorId);
  }

  async update(authorId: string, postId: string, input: UpdatePostInput): Promise<PostDto> {
    const post = await this.requireOwn(authorId, postId);
    const exclusive = input.audience === undefined ? post.subscribersOnly : input.audience === 'subscribers';
    const audienceChanged = exclusive !== post.subscribersOnly;
    if (audienceChanged) {
      if (exclusive) {
        if (post.kind === 'ACTIVITY' || post.kind === 'GROUP_UPDATE' || post.communityId || post.activityId || post.groupId) {
          throw bad('exclusive_not_supported', 'Subscribers-only posts can be photos, carousels, videos or reels on your own profile');
        }
        await this.requirePlan(authorId);
      }
      const mediaIds = (await this.prisma.postMedia.findMany({ where: { postId }, select: { mediaId: true } })).map((m) => m.mediaId);
      await this.assertMediaFree(mediaIds, exclusive, postId);
      if (exclusive) {
        // Lock first, then move the files: the post is never public while its files are private-only, or the reverse.
        await this.prisma.post.update({ where: { id: postId }, data: { subscribersOnly: true } });
        await this.media.ensurePlacement(authorId, mediaIds, true);
      } else {
        await this.media.ensurePlacement(authorId, mediaIds, false);
      }
    }
    await this.prisma.$transaction(async (tx) => {
      const category = input.category ? apiToEnum<ContentCategory>(input.category) : undefined;
      await tx.post.update({
        where: { id: postId },
        data: {
          caption: input.caption,
          visibility: input.visibility ? apiToEnum<Visibility>(input.visibility) : undefined,
          subscribersOnly: exclusive,
          locationText: input.location === undefined ? undefined : input.location || null,
          category,
        },
      });
      if (audienceChanged || (input.caption !== undefined && input.caption !== post.caption)) {
        // Re-derive the hashtags from the caption. Exclusive posts carry none.
        await this.detachHashtags(tx, postId);
        if (!exclusive) await this.attachHashtags(tx, postId, extractHashtags(input.caption ?? post.caption).slice(0, 30), category ?? post.category);
      }
    });
    if (input.caption !== undefined && input.caption !== post.caption) {
      const before = new Set(extractMentions(post.caption));
      const fresh = extractMentions(input.caption).filter((u) => !before.has(u));
      if (fresh.length) await this.notifyMentions(authorId, fresh.map((u) => `@${u}`).join(' '), postId, undefined, 'mentioned you in a post');
    }
    return this.reader.getOne(postId, authorId);
  }

  /** Soft delete: the post disappears everywhere at once. */
  async remove(authorId: string, postId: string): Promise<void> {
    await this.requireOwn(authorId, postId);
    await this.prisma.$transaction(async (tx) => {
      const result = await tx.post.updateMany({ where: { id: postId, deletedAt: null }, data: { deletedAt: new Date() } });
      if (result.count !== 1) return;
      await this.detachHashtags(tx, postId);
      await tx.user.update({ where: { id: authorId }, data: { postCount: { decrement: 1 } } });
    });
  }

  /** Exclusive posts need a plan people can subscribe to. */
  private async requirePlan(authorId: string): Promise<void> {
    if (!(await this.entitlements.hasEnabledPlan(authorId))) {
      throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'subscriptions_not_enabled', message: 'Turn on subscriptions before publishing subscribers-only posts' });
    }
  }

  /**
   * One stored file cannot be both public and private: media going into a
   * subscribers-only post must not be in a public post (or used as a story or
   * profile picture), and the reverse.
   */
  private async assertMediaFree(mediaIds: string[], exclusive: boolean, exceptPostId: string | null): Promise<void> {
    if (mediaIds.length === 0) return;
    const clash = await this.prisma.postMedia.count({
      where: { mediaId: { in: mediaIds }, post: { deletedAt: null, subscribersOnly: !exclusive, ...(exceptPostId ? { id: { not: exceptPostId } } : {}) } },
    });
    const elsewhere = exclusive
      ? await this.prisma.media.count({
          where: { id: { in: mediaIds }, OR: [{ avatarOf: { some: {} } }, { coverOf: { some: {} } }, { stories: { some: { deletedAt: null } } }, { messages: { some: {} } }, { activityMedia: { some: {} } }] },
        })
      : 0;
    if (clash + elsewhere > 0) {
      throw bad('media_in_use', exclusive ? 'This media is already used publicly. Upload it again for the subscribers-only post.' : 'This media belongs to a subscribers-only post. Upload it again for a public post.');
    }
  }

  private async requireOwn(authorId: string, postId: string): Promise<{ id: string; caption: string; category: ContentCategory; kind: PostKind; subscribersOnly: boolean; communityId: string | null; activityId: string | null; groupId: string | null }> {
    const post = await this.prisma.post.findFirst({
      where: { id: postId, deletedAt: null },
      select: { id: true, authorId: true, caption: true, category: true, kind: true, subscribersOnly: true, communityId: true, activityId: true, groupId: true },
    });
    if (!post) throw new NotFoundException('Post not found');
    if (post.authorId !== authorId) throw new ForbiddenException('Only the author can change this post');
    return post;
  }

  private async attachHashtags(tx: Tx, postId: string, tags: string[], category: ContentCategory): Promise<void> {
    if (tags.length === 0) return;
    await tx.hashtag.createMany({ data: tags.map((tag) => ({ tag, category })), skipDuplicates: true });
    const rows = await tx.hashtag.findMany({ where: { tag: { in: tags } }, select: { id: true } });
    const linked = await tx.postHashtag.createMany({ data: rows.map((h) => ({ postId, hashtagId: h.id })), skipDuplicates: true });
    if (linked.count) await tx.hashtag.updateMany({ where: { id: { in: rows.map((h) => h.id) } }, data: { postCount: { increment: 1 } } });
  }

  private async detachHashtags(tx: Tx, postId: string): Promise<void> {
    const links = await tx.postHashtag.findMany({ where: { postId }, select: { hashtagId: true } });
    if (links.length === 0) return;
    await tx.postHashtag.deleteMany({ where: { postId } });
    await tx.hashtag.updateMany({ where: { id: { in: links.map((l) => l.hashtagId) }, postCount: { gt: 0 } }, data: { postCount: { decrement: 1 } } });
  }

  /** MENTION notifications for every @username in `text` (the notification service drops blocked pairs). */
  async notifyMentions(actorId: string, text: string, postId: string, previewMediaId: string | undefined, phrase: string): Promise<void> {
    const usernames = extractMentions(text);
    if (usernames.length === 0) return;
    const users = await this.prisma.user.findMany({ where: { username: { in: usernames }, status: 'ACTIVE' }, select: { id: true } });
    for (const u of users) {
      await this.notifications.notify({ userId: u.id, type: 'MENTION', actorId, text: phrase, target: { kind: 'post', id: postId }, previewMediaId, dedupe: true });
    }
  }

  /* ───────────── Reactions ───────────── */

  async like(userId: string, postId: string): Promise<{ liked: boolean; likeCount: number }> {
    const post = await this.reader.requireVisible(postId, userId);
    const likeCount = await this.prisma.$transaction(async (tx) => {
      const created = await tx.postLike.createMany({ data: [{ postId, userId }], skipDuplicates: true });
      const row = await tx.post.update({ where: { id: postId }, data: { likeCount: { increment: created.count } }, select: { likeCount: true } });
      return row.likeCount;
    });
    await this.notifications.notify({
      userId: post.authorId,
      type: 'LIKE',
      actorId: userId,
      text: 'liked your post',
      target: { kind: 'post', id: postId },
      previewMediaId: post.firstMediaId ?? undefined,
      dedupe: true,
    });
    return { liked: true, likeCount };
  }

  async unlike(userId: string, postId: string): Promise<{ liked: boolean; likeCount: number }> {
    const existing = await this.prisma.post.findFirst({ where: { id: postId, deletedAt: null }, select: { authorId: true } });
    if (!existing) throw new NotFoundException('Post not found');
    const likeCount = await this.prisma.$transaction(async (tx) => {
      const removed = await tx.postLike.deleteMany({ where: { postId, userId } });
      const row = await tx.post.update({ where: { id: postId }, data: { likeCount: { decrement: removed.count } }, select: { likeCount: true } });
      return row.likeCount;
    });
    await this.notifications.retract({ userId: existing.authorId, type: 'LIKE', actorId: userId, target: { kind: 'post', id: postId } });
    return { liked: false, likeCount };
  }

  async save(userId: string, postId: string): Promise<{ saved: boolean; saveCount: number }> {
    await this.reader.requireVisible(postId, userId);
    const saveCount = await this.prisma.$transaction(async (tx) => {
      const created = await tx.postSave.createMany({ data: [{ postId, userId }], skipDuplicates: true });
      const row = await tx.post.update({ where: { id: postId }, data: { saveCount: { increment: created.count } }, select: { saveCount: true } });
      return row.saveCount;
    });
    return { saved: true, saveCount };
  }

  async unsave(userId: string, postId: string): Promise<{ saved: boolean; saveCount: number }> {
    const existing = await this.prisma.post.findUnique({ where: { id: postId }, select: { id: true } });
    if (!existing) throw new NotFoundException('Post not found');
    const saveCount = await this.prisma.$transaction(async (tx) => {
      const removed = await tx.postSave.deleteMany({ where: { postId, userId } });
      const row = await tx.post.update({ where: { id: postId }, data: { saveCount: { decrement: removed.count } }, select: { saveCount: true } });
      return row.saveCount;
    });
    return { saved: false, saveCount };
  }

  async share(userId: string, postId: string, channel: string): Promise<{ shareCount: number }> {
    await this.reader.requireVisible(postId, userId);
    const [, row] = await this.prisma.$transaction([
      this.prisma.postShare.create({ data: { postId, userId, channel } }),
      this.prisma.post.update({ where: { id: postId }, data: { shareCount: { increment: 1 } }, select: { shareCount: true } }),
    ]);
    return { shareCount: row.shareCount };
  }

  /** Counts one play of a reel / video. */
  async view(userId: string, postId: string): Promise<{ viewCount: number }> {
    await this.reader.requireVisible(postId, userId);
    const row = await this.prisma.post.update({ where: { id: postId }, data: { viewCount: { increment: 1 } }, select: { viewCount: true } });
    return { viewCount: row.viewCount };
  }

  /* ───────────── Lists ───────────── */

  /** The viewer's saved posts, most recently saved first. Posts that became invisible drop out. */
  async saved(userId: string, page: PageQuery): Promise<Page<PostDto>> {
    const c = timeIdCursor(page.cursor);
    const rows = await this.prisma.postSave.findMany({
      where: {
        userId,
        post: await this.reader.visibleWhere(userId),
        ...(c ? { OR: [{ createdAt: { lt: c.t } }, { createdAt: c.t, postId: { lt: c.id } }] } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { postId: 'desc' }],
      take: page.limit + 1,
      select: { createdAt: true, postId: true, post: { select: postSelect } },
    });
    const { slice, nextCursor } = slicePage(rows, page.limit, (r) => ({ t: r.createdAt.toISOString(), id: r.postId }));
    return { items: await this.reader.toDtos(slice.map((r) => r.post), userId), nextCursor };
  }

  /** A user's posts (profile grid). 403 `private_account` for a private account the viewer does not follow. */
  async byUser(userId: string, viewerId: string | null, query: UserPostsQuery): Promise<Page<PostDto>> {
    const owner = await this.users.requireVisibleUser(userId, viewerId);
    await this.users.assertCanViewContent(viewerId, owner);
    const where: Prisma.PostWhereInput = { authorId: userId, communityId: null };
    if (query.kind) where.kind = apiToEnum<PostKind>(query.kind);
    return this.reader.list(where, viewerId, query);
  }
}
