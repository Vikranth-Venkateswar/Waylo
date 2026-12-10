import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Redis } from 'ioredis';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { REDIS } from '../../common/redis/redis.module.js';

@ApiTags('health')
@Public()
@SkipThrottle()
@Controller()
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /** Liveness: the process is up. Never touches a dependency. */
  @Get('health')
  health() {
    return { status: 'ok', uptimeSec: Math.round(process.uptime()) };
  }

  /** Readiness: the database and Redis answer. Load balancers route on this. */
  @Get('ready')
  async ready() {
    const checks: Record<string, 'up' | 'down'> = { database: 'down', redis: 'down' };
    await Promise.all([
      this.prisma.$queryRaw`SELECT 1`.then(() => (checks.database = 'up')).catch(() => undefined),
      this.redis.ping().then(() => (checks.redis = 'up')).catch(() => undefined),
    ]);
    const ok = Object.values(checks).every((v) => v === 'up');
    if (!ok) throw new ServiceUnavailableException({ status: 'unavailable', checks });
    return { status: 'ready', checks };
  }
}
