import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AccessService } from '../../common/access/access.service.js';
import { type ActivityPreviewDto, activityPreviewSelect, type GroupPreviewDto, groupPreviewSelect, toActivityPreview, toGroupPreview } from '../../common/dto/previews.js';
import { type MediaDto, mediaSelect, toMediaDto, toUserSummary, type UserSummaryDto, userSummarySelect } from '../../common/dto/shared.js';
import type { Page, PageQuery } from '../../common/http/pagination.js';
import { enumToApi } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { toMediaDtoSigned } from '../media/protected-media.js';
import { StorageService } from '../media/storage.service.js';
import { EntitlementsService, type PlanPriceDto } from '../subscriptions/entitlements.service.js';
import { slicePage, timeIdCursor } from '../users/paging.js';

export const postSelect = {
  id: true,
  authorId: true,
  kind: true,
  caption: true,
  locationText: true,
  category: true,
  visibility: true,
  subscribersOnly: true,
  communityId: true,
  likeCount: true,
  commentCount: true,
  shareCount: true,
  saveCount: true,
  viewCount: true,
  createdAt: true,
  author: { select: userSummarySelect },
  media: { orderBy: { position: 'asc' }, select: { media: { select: mediaSelect } } },
  hashtags: { select: { hashtag: { select: { tag: true } } } },
  activity: { select: activityPreviewSelect },
  group: { select: groupPreviewSelect },
} satisfies Prisma.PostSelect;
export type PostRow = Prisma.PostGetPayload<{ select: typeof postSelect }>;

/** Mirrors the mobile app's `Post` model, plus the viewer's own state. */
export interface PostDto {
  id: string;
  author: UserSummaryDto;
  kind: string;
  media: MediaDto[];
  caption: string;
  hashtags: string[];
  location?: string;
  createdAt: string;
  likeCount: number;
  commentCount: number;
  shareCount: number;
  saveCount: number;
  viewCount: number;
  category: string;
  visibility: string;
  communityId?: string;
  /** Present when the post shares a completed activity. Other people get the privacy-trimmed route. */
  activity?: ActivityPreviewDto;
  /** Present when the post is a group ride update. */
  group?: GroupPreviewDto;
  /** True for "Suggested for you" posts in the home feed. */
  recommended?: boolean;
  viewer: { liked: boolean; saved: boolean };
  /** "subscribers": exclusive content for the author's subscribers. */
  audience: 'public' | 'subscribers';
  /**
   * True when this is exclusive content the viewer has not unlocked. A locked
   * post carries no caption, hashtags, location or media, only `lockedPreview`.
   */
  locked: boolean;
  lockedPreview?: {
    mediaCount: number;
    mediaTypes: ('image' | 'video')[];
    /** The author's current subscription price; absent when they are not accepting subscribers. */
    subscription?: PlanPriceDto;
  };
}

export const subscriptionRequired = () =>
  new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'subscription_required', message: 'Subscribe to this creator to see this post' });

/**
 * Read side of posts: the one visibility filter and the one row → DTO mapping
 * every list of posts goes through (feed, profile, hashtag, search, community).
 */
@Injectable()
export class PostsReader {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly entitlements: EntitlementsService,
    private readonly storage: StorageService,
  ) {}

  /**
   * Posts the viewer may see: not deleted or removed, author visible
   * (AccessService: blocks, private accounts, followers-only, inactive
   * authors), and not inside a private community the viewer is not in.
   */
  async visibleWhere(viewerId: string | null): Promise<Prisma.PostWhereInput> {
    const content = (await this.access.visibleContentWhere(viewerId, 'authorId', 'author')) as Prisma.PostWhereInput;
    const community: Prisma.PostWhereInput = {
      OR: [
        { communityId: null },
        { community: { isPrivate: false, removedAt: null } },
        ...(viewerId ? [{ community: { removedAt: null, members: { some: { userId: viewerId, approved: true } } } }] : []),
      ],
    };
    return { deletedAt: null, removedAt: null, AND: [content, community] };
  }

  /** Newest first, keyset-paginated on (createdAt, id). `where` narrows the visible set. */
  async list(where: Prisma.PostWhereInput, viewerId: string | null, page: PageQuery): Promise<Page<PostDto>> {
    const c = timeIdCursor(page.cursor);
    const rows = await this.prisma.post.findMany({
      where: {
        AND: [await this.visibleWhere(viewerId), where, c ? { OR: [{ createdAt: { lt: c.t } }, { createdAt: c.t, id: { lt: c.id } }] } : {}],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
      select: postSelect,
    });
    const { slice, nextCursor } = slicePage(rows, page.limit, (r) => ({ t: r.createdAt.toISOString(), id: r.id }));
    return { items: await this.toDtos(slice, viewerId), nextCursor };
  }

  /** One post, or 404 when it does not exist or the viewer may not see it. */
  async getOne(id: string, viewerId: string | null): Promise<PostDto> {
    const row = await this.prisma.post.findFirst({ where: { AND: [{ id }, await this.visibleWhere(viewerId)] }, select: postSelect });
    if (!row) throw new NotFoundException('Post not found');
    return (await this.toDtos([row], viewerId))[0]!;
  }

  /**
   * Throws 404 unless the viewer may see the post, and 403 `subscription_required`
   * when it is exclusive content they have not unlocked: nobody can like, save,
   * share, comment on or read the comments of a post they cannot open.
   * Returns the bits callers act on. `firstMediaId` is never set for exclusive
   * posts, so their media cannot travel in a notification preview.
   */
  async requireVisible(id: string, viewerId: string | null): Promise<{ id: string; authorId: string; kind: string; firstMediaId: string | null }> {
    const row = await this.prisma.post.findFirst({
      where: { AND: [{ id }, await this.visibleWhere(viewerId)] },
      select: { id: true, authorId: true, kind: true, subscribersOnly: true, media: { orderBy: { position: 'asc' }, take: 1, select: { mediaId: true } } },
    });
    if (!row) throw new NotFoundException('Post not found');
    if (row.subscribersOnly && !(await this.entitlements.canView(viewerId, row.authorId))) throw subscriptionRequired();
    return { id: row.id, authorId: row.authorId, kind: row.kind, firstMediaId: row.subscribersOnly ? null : (row.media[0]?.mediaId ?? null) };
  }

  /**
   * Narrows a text search to posts whose text the viewer is allowed to read, so
   * a search can never confirm what a locked caption says.
   */
  async readableTextWhere(viewerId: string | null): Promise<Prisma.PostWhereInput> {
    if (!viewerId) return { subscribersOnly: false };
    const subscribed = await this.entitlements.subscribedCreatorIds(viewerId);
    return { OR: [{ subscribersOnly: false }, { authorId: { in: [viewerId, ...subscribed] } }] };
  }

  /** Maps rows already known to be visible. Viewer state for the whole page costs three queries. */
  async toDtos(rows: PostRow[], viewerId: string | null, flags?: { recommendedIds?: Set<string> }): Promise<PostDto[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const privateGroupIds = [...new Set(rows.filter((r) => r.group && r.group.visibility === 'PRIVATE').map((r) => r.group!.id))];
    const [likes, saves, memberships] = await Promise.all([
      viewerId ? this.prisma.postLike.findMany({ where: { userId: viewerId, postId: { in: ids } }, select: { postId: true } }) : [],
      viewerId ? this.prisma.postSave.findMany({ where: { userId: viewerId, postId: { in: ids } }, select: { postId: true } }) : [],
      viewerId && privateGroupIds.length
        ? this.prisma.groupMember.findMany({ where: { userId: viewerId, groupId: { in: privateGroupIds }, status: 'JOINED' }, select: { groupId: true } })
        : [],
    ]);
    const liked = new Set(likes.map((l) => l.postId));
    const saved = new Set(saves.map((s) => s.postId));
    const myGroups = new Set(memberships.map((m) => m.groupId));

    // Exclusive content: one entitlement lookup for the page, decided on the server only.
    const exclusiveAuthors = rows.filter((r) => r.subscribersOnly).map((r) => r.authorId);
    const entitled = await this.entitlements.forViewer(viewerId, exclusiveAuthors);
    const lockedAuthors = exclusiveAuthors.filter((id) => !entitled.canView(id));
    const prices = await this.entitlements.planPrices(lockedAuthors);

    return Promise.all(rows.map(async (r) => {
      const usable = r.media.filter((m) => m.media.status !== 'DELETED' && m.media.status !== 'FAILED');
      if (r.subscribersOnly && !entitled.canView(r.authorId)) {
        // Built from scratch rather than by deleting fields, so nothing protected can ride along.
        return {
          id: r.id,
          author: toUserSummary(r.author),
          kind: enumToApi(r.kind),
          media: [],
          caption: '',
          hashtags: [],
          createdAt: r.createdAt.toISOString(),
          likeCount: r.likeCount,
          commentCount: r.commentCount,
          shareCount: r.shareCount,
          saveCount: r.saveCount,
          viewCount: r.viewCount,
          category: enumToApi(r.category),
          visibility: enumToApi(r.visibility),
          recommended: flags?.recommendedIds?.has(r.id) ? true : undefined,
          viewer: { liked: false, saved: false },
          audience: 'subscribers' as const,
          locked: true,
          lockedPreview: { mediaCount: usable.length, mediaTypes: usable.map((m) => (m.media.type === 'IMAGE' ? ('image' as const) : ('video' as const))), subscription: prices.get(r.authorId) },
        };
      }
      const a = r.activity;
      // A shared activity is shown unless it was deleted or made private afterwards.
      const activity = a && !a.deletedAt && a.status === 'COMPLETED' && (a.userId === viewerId || a.visibility !== 'PRIVATE') ? toActivityPreview(a, viewerId) : undefined;
      const g = r.group;
      const group = g && !g.removedAt && (g.visibility === 'PUBLIC' || myGroups.has(g.id)) ? toGroupPreview(g) : undefined;
      return {
        id: r.id,
        author: toUserSummary(r.author),
        kind: enumToApi(r.kind),
        media: r.subscribersOnly ? await Promise.all(usable.map((m) => toMediaDtoSigned(this.storage, m.media))) : usable.map((m) => toMediaDto(m.media)),
        caption: r.caption,
        hashtags: r.hashtags.map((h) => h.hashtag.tag),
        location: r.locationText ?? undefined,
        createdAt: r.createdAt.toISOString(),
        likeCount: r.likeCount,
        commentCount: r.commentCount,
        shareCount: r.shareCount,
        saveCount: r.saveCount,
        viewCount: r.viewCount,
        category: enumToApi(r.category),
        visibility: enumToApi(r.visibility),
        communityId: r.communityId ?? undefined,
        activity,
        group,
        recommended: flags?.recommendedIds?.has(r.id) ? true : undefined,
        viewer: { liked: liked.has(r.id), saved: saved.has(r.id) },
        audience: r.subscribersOnly ? ('subscribers' as const) : ('public' as const),
        locked: false,
      };
    }));
  }
}
