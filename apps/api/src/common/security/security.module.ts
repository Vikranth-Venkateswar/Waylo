import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { env, isTest } from '../../config/env.js';
import { RolesGuard } from '../auth/roles.js';
import { AllExceptionsFilter } from '../http/exception.filter.js';
import type { Redis } from 'ioredis';
import { REDIS } from '../redis/redis.module.js';
import { RedisThrottlerStorage } from './redis-throttler.storage.js';

/**
 * Cross-cutting request handling, registered as providers (not in main.ts) so
 * tests get exactly the same behaviour as production.
 *
 * Must be imported AFTER AuthenticationModule: global guards run in import
 * order, and both guards here need `request.user`.
 */
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [REDIS],
      useFactory: (redis: Redis) => ({
        throttlers: [{ name: 'default', ttl: env.THROTTLE_TTL_MS, limit: env.THROTTLE_LIMIT }],
        // Signed-in callers are limited per account, everyone else per IP address.
        getTracker: (req: Record<string, any>) => (req.user?.id ? `user:${req.user.id}` : `ip:${req.ip}`),
        storage: isTest ? undefined : new RedisThrottlerStorage(redis),
      }),
    }),
  ],
  providers: [
    ThrottlerGuard,
    { provide: APP_GUARD, useExisting: ThrottlerGuard },
    RolesGuard,
    { provide: APP_GUARD, useExisting: RolesGuard },
    { provide: APP_PIPE, useValue: new StandardSchemaValidationPipe() },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class SecurityModule {}
