import { Module } from '@nestjs/common';
import { AdsController, SponsoredEventsController } from './ads.controller.js';
import { AdsService } from './ads.service.js';
import { SponsoredEventsService } from './sponsored-events.service.js';

/**
 * Waylo's only revenue: labelled advertisements in the home feed and stories,
 * and brand-sponsored journeys, challenges, rides and events. There is no
 * payment, subscription, tipping or payout code in this module or anywhere else.
 */
@Module({
  controllers: [AdsController, SponsoredEventsController],
  providers: [AdsService, SponsoredEventsService],
  exports: [AdsService, SponsoredEventsService],
})
export class AdsModule {}
