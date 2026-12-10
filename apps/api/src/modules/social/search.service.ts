import { Injectable } from '@nestjs/common';
import type { Page } from '../../common/http/pagination.js';
import { enumToApi } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { UsersService, type UserWithRelationshipDto } from '../users/users.service.js';
import { type PostDto, PostsReader } from './posts.reader.js';
import type { HashtagListQuery, PostSearchQuery, SearchQuery } from './social.schemas.js';
import type { PageQuery } from '../../common/http/pagination.js';

/** Mirrors the mobile app's `Hashtag`. */
export interface HashtagDto {
  tag: string;
  postCount: number;
  category: string;
}

@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly posts: PostsReader,
  ) {}

  /** Hashtags by popularity; `q` narrows by substring. */
  async hashtags(query: HashtagListQuery): Promise<{ items: HashtagDto[] }> {
    const q = query.q?.replace(/^#/, '').toLowerCase();
    const rows = await this.prisma.hashtag.findMany({
      where: { postCount: { gt: 0 }, ...(q ? { tag: { contains: q } } : {}) },
      orderBy: [{ postCount: 'desc' }, { tag: 'asc' }],
      take: query.limit,
      select: { tag: true, postCount: true, category: true },
    });
    return { items: rows.map((h) => ({ tag: h.tag, postCount: h.postCount, category: enumToApi(h.category) })) };
  }

  async hashtag(tag: string): Promise<HashtagDto> {
    const h = await this.prisma.hashtag.findUnique({ where: { tag }, select: { tag: true, postCount: true, category: true } });
    return h ? { tag: h.tag, postCount: h.postCount, category: enumToApi(h.category) } : { tag, postCount: 0, category: 'general' };
  }

  postsByHashtag(tag: string, viewerId: string | null, page: PageQuery): Promise<Page<PostDto>> {
    return this.posts.list({ hashtags: { some: { hashtag: { tag } } } }, viewerId, page);
  }

  /** Caption search (trigram index), newest first. A leading '#' searches by hashtag. */
  async searchPosts(viewerId: string | null, query: PostSearchQuery): Promise<Page<PostDto>> {
    const q = query.q;
    if (q.startsWith('#') && q.length > 1) return this.postsByHashtag(q.slice(1).toLowerCase(), viewerId, query);
    return this.posts.list({ AND: [{ caption: { contains: q, mode: 'insensitive' } }, await this.posts.readableTextWhere(viewerId)] }, viewerId, query);
  }

  /** One round trip for the search screen: top people, posts and hashtags. */
  async all(viewerId: string, query: SearchQuery): Promise<{ users: UserWithRelationshipDto[]; posts: PostDto[]; hashtags: HashtagDto[] }> {
    const [users, posts, hashtags] = await Promise.all([
      this.users.search(viewerId, { q: query.q, limit: query.limit }),
      this.searchPosts(viewerId, { q: query.q, limit: query.limit }),
      this.hashtags({ q: query.q, limit: query.limit }),
    ]);
    return { users: users.items, posts: posts.items, hashtags: hashtags.items };
  }
}
