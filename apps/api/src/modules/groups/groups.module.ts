import { Module } from '@nestjs/common';
import { MapsModule } from '../maps/maps.module.js';
import { MessagesModule } from '../messages/messages.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { GroupsController } from './groups.controller.js';
import { GroupsService } from './groups.service.js';
import { LiveService } from './live.service.js';

@Module({
  imports: [RealtimeModule, NotificationsModule, MessagesModule, MapsModule],
  controllers: [GroupsController],
  providers: [GroupsService, LiveService],
  exports: [GroupsService, LiveService],
})
export class GroupsModule {}
