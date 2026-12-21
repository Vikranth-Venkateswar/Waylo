import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { NotificationsQueryService } from './notifications.query.js';
import { NOTIFICATION_CREATED, type NotificationCreatedEvent } from './notifications.service.js';
import { PushService } from './push/push.service.js';

/** Types whose alert must get through whatever the recipient's preferences are. */
const SAFETY_TYPES = new Set(['EMERGENCY', 'SEPARATION']);

/**
 * Delivery of a stored notification: to the recipient's open sockets
 * (`notification:new`) and to their devices as a push.
 */
@Injectable()
export class NotificationsListener {
  constructor(
    private readonly prisma: PrismaService,
    private readonly query: NotificationsQueryService,
    private readonly realtime: RealtimeService,
    private readonly push: PushService,
  ) {}

  @OnEvent(NOTIFICATION_CREATED, { async: true })
  async onCreated(event: NotificationCreatedEvent): Promise<void> {
    const dto = await this.query.one(event.id);
    if (!dto) return;
    const unreadCount = await this.query.unreadCount(event.userId);
    this.realtime.emitToUser(event.userId, 'notification:new', { notification: dto, unreadCount });

    // Chat messages are pushed by the messages module (one push per message, mute-aware).
    if (event.type === 'MESSAGE') return;
    const actor = event.actorId ? await this.prisma.user.findUnique({ where: { id: event.actorId }, select: { name: true } }) : null;
    await this.push.sendToUser(
      event.userId,
      {
        title: 'Waylo',
        body: actor ? `${actor.name} ${event.text}` : event.text,
        // target: the same shape the notifications list returns, so a tapped push opens what tapping the list item opens.
        data: { notificationId: event.id, type: dto.type, targetKind: event.targetKind, targetId: event.targetId ?? '', target: JSON.stringify(dto.target) },
        badge: unreadCount,
      },
      { type: event.type, force: SAFETY_TYPES.has(event.type) },
    );
  }
}
