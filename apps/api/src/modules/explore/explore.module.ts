import { Module } from '@nestjs/common';
import { ExploreController } from './explore.controller.js';
import { ExploreService } from './explore.service.js';

/** Explore marketplace: stays, gear and experiences. Booking and ordering live in the marketplace module. */
@Module({
  controllers: [ExploreController],
  providers: [ExploreService],
})
export class ExploreModule {}
