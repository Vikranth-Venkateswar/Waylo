import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { pageQuerySchema } from '../../common/http/pagination.js';
import { apiToEnum, enumToApi, uuidSchema } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { DevicePlatform, PushProvider } from '../../generated/prisma/client.js';
import { NotificationsQueryService } from './notifications.query.js';

const listSchema = pageQuerySchema.extend({ unread: z.stringbool().optional() });

const deviceSchema = z.object({
  platform: z.enum(['ios', 'android', 'web']),
  /** `fcm` = Firebase token, `apns` = raw Apple device token, `expo` = ExponentPushToken[...]. */
  provider: z.enum(['fcm', 'apns', 'expo']),
  token: z.string().trim().min(8).max(4096),
  appVersion: z.string().trim().max(40).optional(),
  locale: z.string().trim().max(20).optional(),
});

@ApiTags('notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly query: NotificationsQueryService) {}

  @Get()
  list(@CurrentUser('id') userId: string, @Query({ schema: listSchema }) q: z.infer<typeof listSchema>) {
    return this.query.list(userId, q, q.unread === true);
  }

  @Get('unread-count')
  async unreadCount(@CurrentUser('id') userId: string) {
    return { count: await this.query.unreadCount(userId) };
  }

  @Post('read-all')
  @HttpCode(200)
  async readAll(@CurrentUser('id') userId: string) {
    return { updated: await this.query.markAllRead(userId) };
  }

  @Post(':id/read')
  @HttpCode(204)
  async read(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string): Promise<void> {
    await this.query.markRead(userId, id);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string): Promise<void> {
    await this.query.remove(userId, id);
  }
}

@ApiTags('notifications')
@Controller('devices')
export class DevicesController {
  constructor(private readonly prisma: PrismaService) {}

  /** Registers (or re-registers) this device's push token for the signed-in user. */
  @Post()
  @HttpCode(200)
  async register(@CurrentUser('id') userId: string, @Body({ schema: deviceSchema }) body: z.infer<typeof deviceSchema>) {
    const data = {
      userId,
      platform: apiToEnum<DevicePlatform>(body.platform),
      provider: apiToEnum<PushProvider>(body.provider),
      appVersion: body.appVersion ?? null,
      locale: body.locale ?? null,
      lastSeenAt: new Date(),
    };
    // A token belongs to one account at a time: signing in as someone else on the phone moves it.
    const device = await this.prisma.device.upsert({
      where: { pushToken: body.token },
      create: { ...data, pushToken: body.token },
      update: data,
      select: { id: true, platform: true, provider: true },
    });
    return { id: device.id, platform: enumToApi(device.platform), provider: enumToApi(device.provider) };
  }

  @Get()
  async list(@CurrentUser('id') userId: string) {
    const devices = await this.prisma.device.findMany({
      where: { userId },
      orderBy: { lastSeenAt: 'desc' },
      select: { id: true, platform: true, provider: true, appVersion: true, lastSeenAt: true },
    });
    // Tokens are write-only: they are never returned.
    return { items: devices.map((d) => ({ id: d.id, platform: enumToApi(d.platform), provider: enumToApi(d.provider), appVersion: d.appVersion ?? undefined, lastSeenAt: d.lastSeenAt.toISOString() })) };
  }

  /** Call on sign-out so this phone stops receiving the account's pushes. Same answer for unknown tokens. */
  @Delete(':token')
  @HttpCode(204)
  async unregister(@CurrentUser('id') userId: string, @Param('token', { schema: z.string().min(1).max(4096) }) token: string): Promise<void> {
    await this.prisma.device.deleteMany({ where: { pushToken: token, userId } });
  }
}
