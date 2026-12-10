import { Module } from '@nestjs/common';
import { SocialModule } from '../social/social.module.js';
import { CommunitiesController } from './communities.controller.js';
import { CommunitiesService } from './communities.service.js';

/** Communities: membership, moderation and the per-community post feed (posts themselves are created through POST /posts with `communityId`). */
@Module({
  imports: [SocialModule],
  controllers: [CommunitiesController],
  providers: [CommunitiesService],
  exports: [CommunitiesService],
})
export class CommunitiesModule {}
