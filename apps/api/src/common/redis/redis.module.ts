import { Global, Inject, Injectable, Module, type OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { env } from '../../config/env.js';

export const REDIS = Symbol('REDIS');

/** Options shared by every Redis connection the API opens (cache, pub/sub, BullMQ). */
export function redisOptions() {
  const url = new URL(env.REDIS_URL);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username || undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db: url.pathname.length > 1 ? Number(url.pathname.slice(1)) : 0,
    tls: url.protocol === 'rediss:' ? {} : undefined,
    // BullMQ requires this on blocking connections; harmless elsewhere.
    maxRetriesPerRequest: null,
  };
}

@Injectable()
class RedisLifecycle implements OnModuleDestroy {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}
  async onModuleDestroy(): Promise<void> {
    await this.redis.quit().catch(() => undefined);
  }
}

/** General-purpose Redis client: `constructor(@Inject(REDIS) private readonly redis: Redis)`. */
@Global()
@Module({
  providers: [{ provide: REDIS, useFactory: () => new Redis(redisOptions()) }, RedisLifecycle],
  exports: [REDIS],
})
export class RedisModule {}
