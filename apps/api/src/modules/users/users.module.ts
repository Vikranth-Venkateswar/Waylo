import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { FollowsService } from './follows.service.js';
import { UsersController } from './users.controller.js';
import { UsersReader } from './users.reader.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [NotificationsModule],
  controllers: [UsersController],
  providers: [UsersReader, UsersService, FollowsService],
  exports: [UsersReader, UsersService, FollowsService],
})
export class UsersModule {}
