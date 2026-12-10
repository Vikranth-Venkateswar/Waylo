import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module.js';
import { EntitlementsModule } from '../subscriptions/entitlements.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { UsersModule } from '../users/users.module.js';
import { CommentsService } from './comments.service.js';
import { FeedService } from './feed.service.js';
import { PostsReader } from './posts.reader.js';
import { PostsService } from './posts.service.js';
import { SearchService } from './search.service.js';
import { CommentsController, FeedController, PostsController, SearchController, StoriesController, UserContentController } from './social.controllers.js';
import { StoriesService } from './stories.service.js';

/** Posts, comments, feeds, stories, search and hashtags. */
@Module({
  imports: [UsersModule, NotificationsModule, MediaModule, EntitlementsModule],
  controllers: [FeedController, PostsController, CommentsController, UserContentController, StoriesController, SearchController],
  providers: [PostsReader, PostsService, CommentsService, FeedService, StoriesService, SearchService],
  exports: [PostsReader, PostsService],
})
export class SocialModule {}
