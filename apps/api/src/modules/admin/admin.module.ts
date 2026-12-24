import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MapsModule } from '../maps/maps.module.js';
import { MediaModule } from '../media/media.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AdminCostsService } from './admin-costs.service.js';
import { AdminAdsController } from './admin-ads.controller.js';
import { AdminAdsService } from './admin-ads.service.js';
import { AdminContentService } from './admin-content.service.js';
import { AdminInsightsService } from './admin-insights.service.js';
import { AdminReportsService } from './admin-reports.service.js';
import { AdminUsersService } from './admin-users.service.js';
import { AdminController } from './admin.controller.js';
import { AuditService } from './audit.service.js';

/** Staff API behind `/admin/**`, used by the dashboard in `apps/admin`. */
@Module({
  imports: [AuthModule, MapsModule, MediaModule, NotificationsModule],
  controllers: [AdminController, AdminAdsController],
  providers: [AuditService, AdminUsersService, AdminContentService, AdminReportsService, AdminAdsService, AdminInsightsService, AdminCostsService],
  exports: [AuditService],
})
export class AdminModule {}
