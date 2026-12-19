import { Module } from '@nestjs/common';
import { AuthenticationModule, type Duration } from '@nestjs/authentication';
import { BullModule } from '@nestjs/bullmq';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import './common/auth/auth-user.js';
import { AccessModule } from './common/access/access.module.js';
import { PrismaModule } from './common/prisma/prisma.module.js';
import { RedisModule, redisOptions } from './common/redis/redis.module.js';
import { SecurityModule } from './common/security/security.module.js';
import { env } from './config/env.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { HealthController } from './modules/health/health.controller.js';
import { MapsModule } from './modules/maps/maps.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { SocialModule } from './modules/social/social.module.js';
import { ActivitiesModule } from './modules/activities/activities.module.js';
import { GroupsModule } from './modules/groups/groups.module.js';
import { MessagesModule } from './modules/messages/messages.module.js';
import { RealtimeModule } from './modules/realtime/realtime.module.js';
import { MediaModule } from './modules/media/media.module.js';
import { AdsModule } from './modules/ads/ads.module.js';
import { CommunitiesModule } from './modules/communities/communities.module.js';
import { ExploreModule } from './modules/explore/explore.module.js';
import { LegalModule } from './modules/legal/legal.module.js';
import { MarketplaceModule } from './modules/marketplace/marketplace.module.js';
import { ModerationModule } from './modules/moderation/moderation.module.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { SubscriptionsModule } from './modules/subscriptions/subscriptions.module.js';
import { LiveModule } from './modules/live/live.module.js';
import { MonetisationModule } from './modules/monetisation/monetisation.module.js';
import { WalletModule } from './modules/wallet/wallet.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { ObserveModule } from './observe.js';

@Module({
  imports: [
    // Optional APM. Disabled (and silent) until the owner links the project.
    ObserveModule.forRoot({
      enabled: !!env.OBSERVE_APP_KEY && !!env.OBSERVE_APP_SECRET,
      appKey: env.OBSERVE_APP_KEY ?? '',
      appSecret: env.OBSERVE_APP_SECRET ?? '',
      serviceId: 'waylo-api',
      http: { ignore: ['/health', '/ready'] },
    }),

    // ── Infrastructure ──
    PrismaModule,
    RedisModule,
    AccessModule,
    EventEmitterModule.forRoot(),
    ScheduleModule.forRoot(),
    BullModule.forRoot({
      connection: redisOptions(),
      defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: 500, removeOnFail: 2000 },
    }),

    // ── Authentication (global guard: every route needs sign-in unless @Public()) ──
    AuthenticationModule.forRoot({
      accessToken: { key: env.JWT_ACCESS_SECRET, ttl: env.JWT_ACCESS_TTL as Duration, issuer: 'waylo' },
      refreshToken: { ttl: env.REFRESH_TOKEN_TTL as Duration, absoluteTtl: env.REFRESH_TOKEN_ABSOLUTE_TTL as Duration },
      passwordReset: { url: `${env.APP_PUBLIC_URL}/reset-password`, ttl: '1h' },
      emailVerification: { url: `${env.APP_PUBLIC_URL}/verify-email`, ttl: '48h' },
    }),
    // Rate limiting, roles, validation and the error filter. Must come after AuthenticationModule.
    SecurityModule,

    // ── Features ──
    AuthModule,
    UsersModule,
    NotificationsModule,
    MapsModule,
    SocialModule,
    ActivitiesModule,
    GroupsModule,
    MessagesModule,
    RealtimeModule,
    MediaModule,
    AdsModule,
    CommunitiesModule,
    ExploreModule,
    MarketplaceModule,
    LegalModule,
    ModerationModule,
    AdminModule,
    MonetisationModule,
    LiveModule,
    SubscriptionsModule,
    WalletModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
