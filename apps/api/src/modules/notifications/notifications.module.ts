import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { DevicesController, NotificationsController } from './notifications.controller.js';
import { NotificationsListener } from './notifications.listener.js';
import { NotificationsQueryService } from './notifications.query.js';
import { NotificationsService } from './notifications.service.js';
import { PushService } from './push/push.service.js';

@Module({
  imports: [RealtimeModule],
  controllers: [NotificationsController, DevicesController],
  providers: [NotificationsService, NotificationsQueryService, NotificationsListener, PushService],
  exports: [NotificationsService, PushService],
})
export class NotificationsModule {}
