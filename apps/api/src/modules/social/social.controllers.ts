import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { pageQuerySchema, type PageQuery } from '../../common/http/pagination.js';
import { uuidSchema } from '../../common/http/schemas.js';
import { CommentsService } from './comments.service.js';
import { FeedService } from './feed.service.js';
import { PostsReader } from './posts.reader.js';
import { PostsService } from './posts.service.js';
import { SearchService } from './search.service.js';
import {
  commentsQuerySchema,
  type CommentsQuery,
  createCommentSchema,
  type CreateCommentInput,
  createPostSchema,
  type CreatePostInput,
  createStorySchema,
  type CreateStoryInput,
  exploreQuerySchema,
  type ExploreQuery,
  hashtagListQuerySchema,
  type HashtagListQuery,
  postSearchQuerySchema,
  type PostSearchQuery,
  searchQuerySchema,
  type SearchQuery,
  sharePostSchema,
  tagParamSchema,
  updatePostSchema,
  type UpdatePostInput,
  userPostsQuerySchema,
  type UserPostsQuery,
} from './social.schemas.js';
import { StoriesService } from './stories.service.js';

@ApiTags('feed')
@Controller('feed')
export class FeedController {
  constructor(private readonly feed: FeedService) {}

  @Get('home')
  home(@CurrentUser('id') viewerId: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.feed.home(viewerId, page);
  }

  @Get('following')
  following(@CurrentUser('id') viewerId: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.feed.following(viewerId, page);
  }

  @Get('explore')
  explore(@CurrentUser('id') viewerId: string, @Query({ schema: exploreQuerySchema }) query: ExploreQuery) {
    return this.feed.explore(viewerId, query);
  }

  @Get('reels')
  reels(@CurrentUser('id') viewerId: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.feed.reels(viewerId, page);
  }
}

@ApiTags('posts')
@Controller('posts')
export class PostsController {
  constructor(
    private readonly posts: PostsService,
    private readonly reader: PostsReader,
    private readonly comments: CommentsService,
    private readonly searchService: SearchService,
  ) {}

  @Post()
  create(@CurrentUser('id') userId: string, @Body({ schema: createPostSchema }) body: CreatePostInput) {
    return this.posts.create(userId, body);
  }

  // Static paths before ':id'.
  @Get('saved')
  saved(@CurrentUser('id') userId: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.posts.saved(userId, page);
  }

  @Get('search')
  search(@CurrentUser('id') userId: string, @Query({ schema: postSearchQuerySchema }) query: PostSearchQuery) {
    return this.searchService.searchPosts(userId, query);
  }

  @Get(':id')
  get(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.reader.getOne(id, userId);
  }

  @Patch(':id')
  update(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: updatePostSchema }) body: UpdatePostInput) {
    return this.posts.update(userId, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string): Promise<void> {
    await this.posts.remove(userId, id);
  }

  @Post(':id/like')
  @HttpCode(200)
  like(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.posts.like(userId, id);
  }

  @Delete(':id/like')
  @HttpCode(200)
  unlike(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.posts.unlike(userId, id);
  }

  @Post(':id/save')
  @HttpCode(200)
  save(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.posts.save(userId, id);
  }

  @Delete(':id/save')
  @HttpCode(200)
  unsave(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.posts.unsave(userId, id);
  }

  @Post(':id/share')
  @HttpCode(200)
  share(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: sharePostSchema }) body: z.infer<typeof sharePostSchema>) {
    return this.posts.share(userId, id, body.channel);
  }

  @Post(':id/view')
  @HttpCode(200)
  view(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.posts.view(userId, id);
  }

  @Get(':id/comments')
  listComments(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Query({ schema: commentsQuerySchema }) query: CommentsQuery) {
    return this.comments.list(id, userId, query);
  }

  @Post(':id/comments')
  createComment(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: createCommentSchema }) body: CreateCommentInput) {
    return this.comments.create(userId, id, body);
  }
}

@ApiTags('posts')
@Controller('comments')
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  @Get(':id/replies')
  replies(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.comments.replies(id, userId, page);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string): Promise<void> {
    await this.comments.remove(userId, id);
  }

  @Post(':id/like')
  @HttpCode(200)
  like(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.comments.like(userId, id);
  }

  @Delete(':id/like')
  @HttpCode(200)
  unlike(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.comments.unlike(userId, id);
  }
}

/** Per-user content lists. Lives under /users next to the profile routes. */
@ApiTags('posts')
@Controller('users')
export class UserContentController {
  constructor(
    private readonly posts: PostsService,
    private readonly stories: StoriesService,
  ) {}

  @Get(':id/posts')
  posts_(@CurrentUser('id') viewerId: string, @Param('id', { schema: uuidSchema }) id: string, @Query({ schema: userPostsQuerySchema }) query: UserPostsQuery) {
    return this.posts.byUser(id, viewerId, query);
  }

  @Get(':id/stories')
  stories_(@CurrentUser('id') viewerId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.stories.byUser(id, viewerId);
  }
}

@ApiTags('stories')
@Controller('stories')
export class StoriesController {
  constructor(private readonly stories: StoriesService) {}

  @Get()
  tray(@CurrentUser('id') userId: string) {
    return this.stories.tray(userId);
  }

  @Post()
  create(@CurrentUser('id') userId: string, @Body({ schema: createStorySchema }) body: CreateStoryInput) {
    return this.stories.create(userId, body);
  }

  @Post(':id/view')
  @HttpCode(200)
  view(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.stories.markViewed(userId, id);
  }

  @Get(':id/viewers')
  viewers(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.stories.viewers(userId, id, page);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string): Promise<void> {
    await this.stories.remove(userId, id);
  }
}

@ApiTags('search')
@Controller()
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get('search')
  search(@CurrentUser('id') userId: string, @Query({ schema: searchQuerySchema }) query: SearchQuery) {
    return this.searchService.all(userId, query);
  }

  @Get('hashtags')
  hashtags(@Query({ schema: hashtagListQuerySchema }) query: HashtagListQuery) {
    return this.searchService.hashtags(query);
  }

  @Get('hashtags/trending')
  trending(@Query({ schema: hashtagListQuerySchema }) query: HashtagListQuery) {
    return this.searchService.hashtags({ limit: query.limit });
  }

  @Get('hashtags/:tag')
  hashtag(@Param('tag', { schema: tagParamSchema }) tag: string) {
    return this.searchService.hashtag(tag);
  }

  @Get('hashtags/:tag/posts')
  hashtagPosts(@CurrentUser('id') userId: string, @Param('tag', { schema: tagParamSchema }) tag: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.searchService.postsByHashtag(tag, userId, page);
  }
}
