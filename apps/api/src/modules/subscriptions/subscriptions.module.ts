import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AdminSubscriptionsController } from './admin-subscriptions.controller.js';
import { EntitlementsModule } from './entitlements.module.js';
import { CreatorSubscriptionsController, SubscriptionsController } from './subscriptions.controller.js';
import { SubscriptionsService } from './subscriptions.service.js';

/** Creator subscriptions. Who may see exclusive content is decided by EntitlementsService (EntitlementsModule). */
@Module({
  imports: [EntitlementsModule, NotificationsModule, AdminModule],
  controllers: [CreatorSubscriptionsController, SubscriptionsController, AdminSubscriptionsController],
  providers: [SubscriptionsService],
  exports: [SubscriptionsService, EntitlementsModule],
})
export class SubscriptionsModule {}
