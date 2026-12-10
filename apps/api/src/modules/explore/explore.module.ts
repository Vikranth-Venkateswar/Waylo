import { Module } from '@nestjs/common';
import { ExploreController } from './explore.controller.js';
import { ExploreService } from './explore.service.js';

/** Explore marketplace: stays, gear and experiences (read-only until partners and a booking provider exist). */
@Module({
  controllers: [ExploreController],
  providers: [ExploreService],
})
export class ExploreModule {}
