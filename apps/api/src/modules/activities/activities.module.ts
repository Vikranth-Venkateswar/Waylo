import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { isTest } from '../../config/env.js';
import { MapsModule } from '../maps/maps.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ActivitiesController, AnalyticsController, UserActivitiesController } from './activities.controller.js';
import { ACTIVITY_QUEUE, ActivityQueue, ActivityWorker } from './activities.queue.js';
import { ActivitiesService } from './activities.service.js';
import { ActivityAnalyticsService } from './analytics.service.js';
import { ActivityProcessingService } from './processing.service.js';
import { ActivityStopsService } from './stops.service.js';

@Module({
  imports: [MapsModule, NotificationsModule, BullModule.registerQueue({ name: ACTIVITY_QUEUE })],
  controllers: [ActivitiesController, UserActivitiesController, AnalyticsController],
  // The worker is left out in tests: enrichment runs inline there (see ActivityQueue).
  providers: [ActivityProcessingService, ActivityQueue, ActivitiesService, ActivityStopsService, ActivityAnalyticsService, ...(isTest ? [] : [ActivityWorker])],
  exports: [ActivitiesService, ActivityProcessingService],
})
export class ActivitiesModule {}
