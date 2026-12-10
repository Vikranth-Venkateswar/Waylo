import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module.js';
import { UsersModule } from '../users/users.module.js';
import { AccountPurgeService } from './account-purge.service.js';
import { AuthController } from './auth.controller.js';
import { WayloEmailVerificationHandler, WayloPasswordResetHandler } from './auth.handlers.js';
import { AuthService } from './auth.service.js';
import { PrismaAuthStore } from './auth.store.js';
import { JwtAuth } from './jwt-auth.provider.js';
import { LinksController } from './links.controller.js';

@Module({
  imports: [MailModule, UsersModule],
  controllers: [AuthController, LinksController],
  providers: [AuthService, PrismaAuthStore, JwtAuth, WayloPasswordResetHandler, WayloEmailVerificationHandler, AccountPurgeService],
  exports: [AuthService, AccountPurgeService],
})
export class AuthModule {}
