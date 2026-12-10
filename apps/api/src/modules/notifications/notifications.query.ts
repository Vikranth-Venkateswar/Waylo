import { Injectable, NotFoundException } from '@nestjs/common';
import { AccessService } from '../../common/access/access.service.js';
import { mediaSelect } from '../../common/dto/shared.js';
import { createdAtCursorOf, createdAtCursorWhere, type Page, type PageQuery, toPage } from '../../common/http/pagination.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { type NotificationDto, type NotificationRow, notificationSelect, type PreviewMap, toNotificationDto } from './notifications.dto.js';

/** Read side of the notification inbox. */
@Injectable()
export class NotificationsQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  async previews(rows: { previewMediaId: string | null }[]): Promise<PreviewMap> {
    const ids = [...new Set(rows.map((r) => r.previewMediaId).filter((v): v is string => !!v))];
    if (ids.length === 0) return new Map();
    const media = await this.prisma.media.findMany({ where: { id: { in: ids } }, select: mediaSelect });
    return new Map(media.map((m) => [m.id, m]));
  }

  async toDtos(rows: NotificationRow[]): Promise<NotificationDto[]> {
    const previews = await this.previews(rows);
    return rows.map((r) => toNotificationDto(r, previews));
  }

  async list(userId: string, page: PageQuery, unreadOnly: boolean): Promise<Page<NotificationDto>> {
    // People blocked after a notification was created disappear from the inbox too.
    const blocked = await this.access.blockedIds(userId);
    const rows = await this.prisma.notification.findMany({
      where: {
        userId,
        ...(unreadOnly ? { readAt: null } : {}),
        ...(blocked.length ? { OR: [{ actorId: null }, { actorId: { notIn: blocked } }] } : {}),
        AND: [createdAtCursorWhere(page.cursor)],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
      select: notificationSelect,
    });
    const previews = await this.previews(rows);
    return toPage(rows, page.limit, createdAtCursorOf, (r) => toNotificationDto(r, previews));
  }

  async one(id: string): Promise<NotificationDto | null> {
    const row = await this.prisma.notification.findUnique({ where: { id }, select: notificationSelect });
    return row ? (await this.toDtos([row]))[0]! : null;
  }

  unreadCount(userId: string): Promise<number> {
    return this.prisma.notification.count({ where: { userId, readAt: null } });
  }

  async markRead(userId: string, id: string): Promise<void> {
    const res = await this.prisma.notification.updateMany({ where: { id, userId }, data: { readAt: new Date() } });
    if (res.count === 0) {
      // Already read is fine; someone else's or unknown is a 404.
      const exists = await this.prisma.notification.findFirst({ where: { id, userId }, select: { id: true } });
      if (!exists) throw new NotFoundException('Notification not found');
    }
  }

  async markAllRead(userId: string): Promise<number> {
    const res = await this.prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
    return res.count;
  }

  async remove(userId: string, id: string): Promise<void> {
    const res = await this.prisma.notification.deleteMany({ where: { id, userId } });
    if (res.count === 0) throw new NotFoundException('Notification not found');
  }
}
