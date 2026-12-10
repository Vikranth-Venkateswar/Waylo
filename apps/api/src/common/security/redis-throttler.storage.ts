import { Inject, Injectable } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import type { Redis } from 'ioredis';
import { REDIS } from '../redis/redis.module.js';

interface ThrottlerStorageRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

/** Rate-limit counters in Redis, so limits hold across every API instance. */
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async increment(key: string, ttl: number, limit: number, blockDuration: number, throttlerName: string): Promise<ThrottlerStorageRecord> {
    const hitKey = `throttle:${throttlerName}:${key}`;
    const blockKey = `${hitKey}:blocked`;
    const blockedFor = await this.redis.pttl(blockKey);
    if (blockedFor > 0) {
      return { totalHits: limit + 1, timeToExpire: Math.ceil(blockedFor / 1000), isBlocked: true, timeToBlockExpire: Math.ceil(blockedFor / 1000) };
    }
    const totalHits = await this.redis.incr(hitKey);
    if (totalHits === 1) await this.redis.pexpire(hitKey, ttl);
    let remaining = await this.redis.pttl(hitKey);
    if (remaining < 0) {
      await this.redis.pexpire(hitKey, ttl);
      remaining = ttl;
    }
    if (totalHits > limit) {
      const block = blockDuration > 0 ? blockDuration : remaining;
      await this.redis.set(blockKey, '1', 'PX', Math.max(1, block));
      return { totalHits, timeToExpire: Math.ceil(remaining / 1000), isBlocked: true, timeToBlockExpire: Math.ceil(block / 1000) };
    }
    return { totalHits, timeToExpire: Math.ceil(remaining / 1000), isBlocked: false, timeToBlockExpire: 0 };
  }
}
