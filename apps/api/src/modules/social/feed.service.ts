import { BadRequestException, Injectable } from '@nestjs/common';
import { AccessService } from '../../common/access/access.service.js';
import { decodeCursor, encodeCursor, type Page, type PageQuery } from '../../common/http/pagination.js';
import { apiToEnum } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { ContentCategory, Prisma } from '../../generated/prisma/client.js';
import { type PostDto, type PostRow, postSelect, PostsReader } from './posts.reader.js';
import type { ExploreQuery } from './social.schemas.js';

/** Recommended posts are drawn from this many days back. */
const RECOMMENDED_WINDOW_DAYS = 30;
/** One recommended post after every N posts from followed accounts. */
const RECOMMENDED_EVERY = 4;

interface HomeCursor extends Record<string, unknown> {
  /** Keyset position in the followed stream (last post served). */
  t?: string;
  id?: string;
  /** True once the followed stream is exhausted. */
  d?: boolean;
  /** How many recommended posts have been served. */
  r: number;
  /** Snapshot time of the first page: recommended posts newer than this are ignored, so pages do not shift. */
  s: string;
}

/**
 * Feeds. Deliberately simple and predictable:
 * - home: posts from accounts you follow plus your own, newest first, with a
 *   few popular recent public posts from accounts you do not follow mixed in
 *   and flagged `recommended`. When you follow nobody, the feed is all
 *   recommended posts rather than empty.
 * - following / explore / reels: plain newest-first lists.
 * No machine learning, no personal data beyond the follow graph.
 */
@Injectable()
export class FeedService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly reader: PostsReader,
  ) {}

  async home(viewerId: string, page: PageQuery): Promise<Page<PostDto>> {
    const cursor = this.parseHomeCursor(page.cursor);
    const snapshot = cursor ? new Date(cursor.s) : new Date();
    const servedRecommended = cursor?.r ?? 0;
    const following = await this.access.followingIds(viewerId);
    const visible = await this.reader.visibleWhere(viewerId);
    const authors = [viewerId, ...following];

    // 1. Followed stream (keyset on createdAt, id).
    const recQuota = Math.floor(page.limit / (RECOMMENDED_EVERY + 1));
    const mainTake = page.limit - recQuota;
    let main: PostRow[] = [];
    let mainHasMore = false;
    if (!cursor?.d) {
      const after = cursor?.t && cursor.id ? { OR: [{ createdAt: { lt: new Date(cursor.t) } }, { createdAt: new Date(cursor.t), id: { lt: cursor.id } }] } : {};
      const rows = await this.prisma.post.findMany({
        where: { AND: [visible, { authorId: { in: authors }, communityId: null }, after] },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: mainTake + 1,
        select: postSelect,
      });
      mainHasMore = rows.length > mainTake;
      main = rows.slice(0, mainTake);
    }

    // 2. Recommended: popular recent public posts from accounts not followed.
    //    Ordered by engagement then recency; paged by offset inside the snapshot.
    const recTake = page.limit - main.length;
    const since = new Date(snapshot.getTime() - RECOMMENDED_WINDOW_DAYS * 86_400_000);
    const recRows = await this.prisma.post.findMany({
      where: {
        AND: [
          visible,
          { visibility: 'PUBLIC', communityId: null, authorId: { notIn: authors }, author: { isPrivate: false }, createdAt: { lte: snapshot, gte: since } },
        ],
      },
      orderBy: [{ likeCount: 'desc' }, { commentCount: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      skip: servedRecommended,
      take: recTake + 1,
      select: postSelect,
    });
    const recHasMore = recRows.length > recTake;
    const recommended = recRows.slice(0, recTake);

    // 3. Interleave: one recommended post after every RECOMMENDED_EVERY followed posts; the rest at the end.
    const ordered: PostRow[] = [];
    let ri = 0;
    main.forEach((p, i) => {
      ordered.push(p);
      if ((i + 1) % RECOMMENDED_EVERY === 0 && ri < recommended.length) ordered.push(recommended[ri++]!);
    });
    while (ri < recommended.length) ordered.push(recommended[ri++]!);

    const lastMain = main[main.length - 1];
    const next: HomeCursor = {
      t: lastMain ? lastMain.createdAt.toISOString() : cursor?.t,
      id: lastMain ? lastMain.id : cursor?.id,
      d: cursor?.d || !mainHasMore,
      r: servedRecommended + recommended.length,
      s: snapshot.toISOString(),
    };
    const items = await this.reader.toDtos(ordered, viewerId, { recommendedIds: new Set(recommended.map((r) => r.id)) });
    return { items, nextCursor: mainHasMore || recHasMore ? encodeCursor(next) : null };
  }

  private parseHomeCursor(raw: string | undefined): HomeCursor | undefined {
    const c = decodeCursor<HomeCursor>(raw);
    if (!c) return undefined;
    const okTime = (v: unknown) => typeof v === 'string' && !Number.isNaN(new Date(v).getTime());
    if (!okTime(c.s) || !Number.isInteger(c.r) || c.r < 0 || c.r > 5000 || (c.t !== undefined && !okTime(c.t)) || (c.id !== undefined && typeof c.id !== 'string')) {
      throw new BadRequestException('Invalid cursor');
    }
    return c;
  }

  /** Only accounts you follow (and you), newest first. */
  async following(viewerId: string, page: PageQuery): Promise<Page<PostDto>> {
    const following = await this.access.followingIds(viewerId);
    return this.reader.list({ authorId: { in: [viewerId, ...following] }, communityId: null }, viewerId, page);
  }

  /** Public posts from everyone, newest first, optionally one category. */
  async explore(viewerId: string | null, query: ExploreQuery): Promise<Page<PostDto>> {
    const where: Prisma.PostWhereInput = { visibility: 'PUBLIC', communityId: null, author: { isPrivate: false } };
    if (query.category !== 'all') where.category = apiToEnum<ContentCategory>(query.category);
    return this.reader.list(where, viewerId, query);
  }

  /** Short videos, newest first. */
  async reels(viewerId: string | null, page: PageQuery): Promise<Page<PostDto>> {
    return this.reader.list({ kind: 'REEL', communityId: null }, viewerId, page);
  }
}
