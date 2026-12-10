import { randomBytes } from 'node:crypto';
import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { Redis } from 'ioredis';
import type { Server, ServerOptions } from 'socket.io';
import { redisOptions } from '../../common/redis/redis.module.js';
import { isTest } from '../../config/env.js';

/**
 * Socket.IO adapter backed by Redis pub/sub, so a broadcast made on one API
 * instance reaches sockets connected to every other instance.
 */
export class RedisIoAdapter extends IoAdapter {
  private pub?: Redis;
  private sub?: Redis;
  // Test runs share one Redis: a unique channel prefix keeps parallel test apps apart.
  private readonly key = isTest ? `waylo-rt-test-${process.pid}-${randomBytes(4).toString('hex')}` : 'waylo-rt';

  constructor(app: INestApplicationContext) {
    super(app);
  }

  override createIOServer(port: number | undefined, options?: ServerOptions): Server {
    const server = super.createIOServer(port, {
      ...options,
      // Native apps are not subject to CORS; browsers (admin) never open this socket.
      cors: { origin: true, credentials: true },
      pingInterval: 20_000,
      pingTimeout: 20_000,
      maxHttpBufferSize: 64 * 1024,
    } as ServerOptions);
    this.pub ??= new Redis(redisOptions());
    this.sub ??= this.pub.duplicate();
    this.pub.on('error', () => undefined);
    this.sub.on('error', () => undefined);
    server.adapter(createAdapter(this.pub, this.sub, { key: this.key, requestsTimeout: 3000 }));
    return server;
  }

  override async dispose(): Promise<void> {
    await super.dispose();
    await Promise.all([this.pub?.quit().catch(() => undefined), this.sub?.quit().catch(() => undefined)]);
    this.pub = undefined;
    this.sub = undefined;
  }
}
