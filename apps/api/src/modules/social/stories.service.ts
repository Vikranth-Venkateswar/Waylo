import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AccessService } from '../../common/access/access.service.js';
import { type ActivityPreviewDto, activityPreviewSelect, toActivityPreview } from '../../common/dto/previews.js';
import { type MediaDto, mediaSelect, toMediaDto, toUserSummary, type UserSummaryDto, userSummarySelect } from '../../common/dto/shared.js';
import type { Page, PageQuery } from '../../common/http/pagination.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { slicePage, timeIdCursor } from '../users/paging.js';
import { UsersService } from '../users/users.service.js';
import type { CreateStoryInput } from './social.schemas.js';

export const STORY_LIFETIME_MS = 24 * 3600 * 1000;

const storySelect = {
  id: true,
  authorId: true,
  caption: true,
  viewCount: true,
  createdAt: true,
  expiresAt: true,
  media: { select: mediaSelect },
  activity: { select: activityPreviewSelect },
} satisfies Prisma.StorySelect;
type StoryRow = Prisma.StoryGetPayload<{ select: typeof storySelect }>;

/** Mirrors the mobile app's `StoryItem`. */
export interface StoryItemDto {
  id: string;
  media: MediaDto;
  createdAt: string;
  expiresAt: string;
  caption?: string;
  activity?: ActivityPreviewDto;
  /** Whether the viewer has opened this item. */
  seen: boolean;
  /** Only on your own stories. */
  viewCount?: number;
}

/** Mirrors the mobile app's `Story`: one entry per author with their live items, oldest first. */
export interface StoryDto {
  /** The author's id (one story ring per person). */
  id: string;
  user: UserSummaryDto;
  items: StoryItemDto[];
  /** True when every item has been seen. */
  seen: boolean;
}

@Injectable()
export class StoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly users: UsersService,
  ) {}

  private liveWhere(now = new Date()): Prisma.StoryWhereInput {
    return { expiresAt: { gt: now }, deletedAt: null, removedAt: null, media: { status: { notIn: ['DELETED', 'FAILED'] } } };
  }

  private item(row: StoryRow, viewerId: string | null, seen: Set<string>): StoryItemDto {
    const a = row.activity;
    const own = row.authorId === viewerId;
    return {
      id: row.id,
      media: toMediaDto(row.media),
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      caption: row.caption ?? undefined,
      activity: a && !a.deletedAt && a.status === 'COMPLETED' && (own || a.visibility !== 'PRIVATE') ? toActivityPreview(a, viewerId) : undefined,
      seen: own || seen.has(row.id),
      viewCount: own ? row.viewCount : undefined,
    };
  }

  private async seenSet(viewerId: string | null, storyIds: string[]): Promise<Set<string>> {
    if (!viewerId || storyIds.length === 0) return new Set();
    const views = await this.prisma.storyView.findMany({ where: { viewerId, storyId: { in: storyIds } }, select: { storyId: true } });
    return new Set(views.map((v) => v.storyId));
  }

  async create(authorId: string, input: CreateStoryInput): Promise<StoryItemDto> {
    const media = await this.prisma.media.findFirst({
      where: { id: input.mediaId, ownerId: authorId, status: { in: ['UPLOADED', 'PROCESSING', 'READY'] }, deletedAt: null },
      select: { id: true },
    });
    if (!media) throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'invalid_media', message: 'mediaId must be one of your own uploads' });
    if (input.activityId) {
      const activity = await this.prisma.activity.findFirst({ where: { id: input.activityId, userId: authorId, status: 'COMPLETED', deletedAt: null }, select: { id: true } });
      if (!activity) throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'invalid_activity', message: 'You can only share your own completed activities' });
    }
    const row = await this.prisma.story.create({
      data: { authorId, mediaId: input.mediaId, caption: input.caption || null, activityId: input.activityId ?? null, expiresAt: new Date(Date.now() + STORY_LIFETIME_MS) },
      select: storySelect,
    });
    return this.item(row, authorId, new Set());
  }

  /**
   * The story tray: your own stories first, then people you follow with
   * something you have not seen (newest first), then the ones you have seen.
   */
  async tray(viewerId: string): Promise<{ items: StoryDto[] }> {
    const following = await this.access.followingIds(viewerId);
    const rows = await this.prisma.story.findMany({
      where: { ...this.liveWhere(), authorId: { in: [viewerId, ...following] }, author: { status: 'ACTIVE' } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 500,
      select: { ...storySelect, author: { select: userSummarySelect } },
    });
    const seen = await this.seenSet(viewerId, rows.map((r) => r.id));
    const byAuthor = new Map<string, { user: UserSummaryDto; items: StoryItemDto[]; latest: number }>();
    for (const r of rows) {
      const entry = byAuthor.get(r.authorId) ?? { user: toUserSummary(r.author), items: [], latest: 0 };
      entry.items.push(this.item(r, viewerId, seen));
      entry.latest = Math.max(entry.latest, r.createdAt.getTime());
      byAuthor.set(r.authorId, entry);
    }
    const stories = [...byAuthor.entries()].map(([id, e]) => ({ id, user: e.user, items: e.items, seen: e.items.every((i) => i.seen), latest: e.latest }));
    const rank = (s: (typeof stories)[number]) => (s.id === viewerId ? 0 : s.seen ? 2 : 1);
    stories.sort((a, b) => rank(a) - rank(b) || b.latest - a.latest || a.id.localeCompare(b.id));
    return { items: stories.map(({ latest: _latest, ...s }) => s) };
  }

  /** One person's live stories (profile ring). 404 when there are none or they are not visible. */
  async byUser(userId: string, viewerId: string): Promise<StoryDto> {
    const owner = await this.prisma.user.findUnique({ where: { id: userId }, select: { ...userSummarySelect, isPrivate: true, status: true } });
    if (!owner || !(await this.access.canView(viewerId, owner))) throw new NotFoundException('No stories');
    const rows = await this.prisma.story.findMany({ where: { ...this.liveWhere(), authorId: userId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: storySelect });
    if (rows.length === 0) throw new NotFoundException('No stories');
    const seen = await this.seenSet(viewerId, rows.map((r) => r.id));
    const items = rows.map((r) => this.item(r, viewerId, seen));
    return { id: userId, user: toUserSummary(owner), items, seen: items.every((i) => i.seen) };
  }

  private async requireViewable(storyId: string, viewerId: string): Promise<{ id: string; authorId: string }> {
    const story = await this.prisma.story.findFirst({
      where: { id: storyId, ...this.liveWhere() },
      select: { id: true, authorId: true, author: { select: { id: true, isPrivate: true, status: true } } },
    });
    if (!story || !(await this.access.canView(viewerId, story.author))) throw new NotFoundException('Story not found');
    return story;
  }

  /** Idempotent; the author's own views are not counted. */
  async markViewed(viewerId: string, storyId: string): Promise<{ seen: true }> {
    const story = await this.requireViewable(storyId, viewerId);
    if (story.authorId !== viewerId) {
      await this.prisma.$transaction(async (tx) => {
        const created = await tx.storyView.createMany({ data: [{ storyId, viewerId }], skipDuplicates: true });
        if (created.count) await tx.story.update({ where: { id: storyId }, data: { viewCount: { increment: 1 } } });
      });
    }
    return { seen: true };
  }

  /** Who viewed a story. Author only. */
  async viewers(userId: string, storyId: string, page: PageQuery): Promise<Page<UserSummaryDto & { viewedAt: string }>> {
    const story = await this.prisma.story.findFirst({ where: { id: storyId, deletedAt: null }, select: { authorId: true } });
    if (!story) throw new NotFoundException('Story not found');
    if (story.authorId !== userId) throw new ForbiddenException('Only the author can see who viewed a story');
    const blocked = await this.access.blockedIds(userId);
    const c = timeIdCursor(page.cursor);
    const rows = await this.prisma.storyView.findMany({
      where: {
        storyId,
        viewer: { status: 'ACTIVE' },
        viewerId: blocked.length ? { notIn: blocked } : undefined,
        ...(c ? { OR: [{ viewedAt: { lt: c.t } }, { viewedAt: c.t, viewerId: { lt: c.id } }] } : {}),
      },
      orderBy: [{ viewedAt: 'desc' }, { viewerId: 'desc' }],
      take: page.limit + 1,
      select: { viewedAt: true, viewerId: true, viewer: { select: userSummarySelect } },
    });
    const { slice, nextCursor } = slicePage(rows, page.limit, (r) => ({ t: r.viewedAt.toISOString(), id: r.viewerId }));
    return { items: slice.map((r) => ({ ...toUserSummary(r.viewer), viewedAt: r.viewedAt.toISOString() })), nextCursor };
  }

  async remove(userId: string, storyId: string): Promise<void> {
    const story = await this.prisma.story.findFirst({ where: { id: storyId, deletedAt: null }, select: { authorId: true } });
    if (!story) throw new NotFoundException('Story not found');
    if (story.authorId !== userId) throw new ForbiddenException('Only the author can delete a story');
    await this.prisma.story.update({ where: { id: storyId }, data: { deletedAt: new Date() } });
  }
}
