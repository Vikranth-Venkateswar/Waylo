import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { ConversationsService } from './conversations.service.js';
import { MessagesController } from './messages.controller.js';

@Module({
  imports: [RealtimeModule, NotificationsModule],
  controllers: [MessagesController],
  providers: [ConversationsService],
  exports: [ConversationsService],
})
export class MessagesModule {}
