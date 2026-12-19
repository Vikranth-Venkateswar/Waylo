import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AdminMarketplaceService } from './admin-marketplace.service.js';
import { AnalyticsService } from './analytics.service.js';
import { BookingsService } from './bookings.service.js';
import { GearOrdersService } from './gear-orders.service.js';
import { AdminMarketplaceController, BookingsController, ExploreAvailabilityController, GearOrdersController, PartnerController } from './marketplace.controller.js';
import { PartnerService } from './partner.service.js';

/**
 * Partner marketplace: partners list stays, gear and experiences on the
 * partner website (`/partners`); guests book stays and experiences (paid
 * online) and order gear (cash on delivery) from the app.
 */
@Module({
  imports: [AdminModule, NotificationsModule],
  controllers: [PartnerController, ExploreAvailabilityController, BookingsController, GearOrdersController, AdminMarketplaceController],
  providers: [PartnerService, BookingsService, GearOrdersService, AdminMarketplaceService, AnalyticsService],
})
export class MarketplaceModule {}
