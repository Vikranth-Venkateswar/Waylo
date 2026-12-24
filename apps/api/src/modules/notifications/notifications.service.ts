import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AccessService } from '../../common/access/access.service.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { NotificationType, Prisma } from '../../generated/prisma/client.js';

export interface NotifyInput {
  /** Recipient. */
  userId: string;
  type: NotificationType;
  /** Who caused it. Omit for system notifications. */
  actorId?: string;
  /** Text shown after the actor's name, e.g. "liked your post". */
  text: string;
  /** Where tapping the notification goes. */
  target: { kind: 'post' | 'user' | 'group' | 'groupMap' | 'activity' | 'chat' | 'messageRequests' | 'live' | 'subscriptions' | 'wallet' | 'booking' | 'gearOrder' | 'partnerBooking' | 'partnerOrder' | 'system'; id?: string };
  previewMediaId?: string;
  data?: Record<string, unknown>;
  /**
   * When true, an identical unread notification (same recipient, type, actor
   * and target) from the last 24 h is reused instead of adding another row.
   * Use it for likes and follows so toggling does not spam the recipient.
   */
  dedupe?: boolean;
  /** Safety alerts ignore the recipient's notification preferences. */
  force?: boolean;
}

/** Event emitted after a notification row is stored. Realtime and push delivery listen for it. */
export const NOTIFICATION_CREATED = 'notification.created';
export interface NotificationCreatedEvent {
  id: string;
  userId: string;
  type: NotificationType;
  actorId: string | null;
  text: string;
  targetKind: string;
  targetId: string | null;
  data: Record<string, unknown> | null;
}

/**
 * The single entry point for creating in-app notifications. Feature modules
 * call `notify()`; they never write the table or talk to push providers.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly events: EventEmitter2,
  ) {}

  /** Never throws: a failed notification must not fail the action that caused it. */
  async notify(input: NotifyInput): Promise<void> {
    try {
      if (input.actorId && input.actorId === input.userId) return;
      if (input.actorId && (await this.access.isBlockedEitherWay(input.actorId, input.userId))) return;

      const recipient = await this.prisma.user.findUnique({ where: { id: input.userId }, select: { status: true, notificationPrefs: true } });
      if (!recipient || recipient.status !== 'ACTIVE') return;
      const prefs = (recipient.notificationPrefs ?? {}) as Record<string, boolean>;
      if (!input.force && prefs[input.type] === false) return;

      if (input.dedupe) {
        const existing = await this.prisma.notification.findFirst({
          where: {
            userId: input.userId,
            type: input.type,
            actorId: input.actorId ?? null,
            targetKind: input.target.kind,
            targetId: input.target.id ?? null,
            createdAt: { gt: new Date(Date.now() - 86_400_000) },
          },
          select: { id: true },
        });
        if (existing) return;
      }

      const row = await this.prisma.notification.create({
        data: {
          userId: input.userId,
          type: input.type,
          actorId: input.actorId ?? null,
          text: input.text,
          targetKind: input.target.kind,
          targetId: input.target.id ?? null,
          previewMediaId: input.previewMediaId ?? null,
          data: (input.data as Prisma.InputJsonValue | undefined) ?? undefined,
        },
        select: { id: true },
      });
      const event: NotificationCreatedEvent = {
        id: row.id,
        userId: input.userId,
        type: input.type,
        actorId: input.actorId ?? null,
        text: input.text,
        targetKind: input.target.kind,
        targetId: input.target.id ?? null,
        data: input.data ?? null,
      };
      this.events.emit(NOTIFICATION_CREATED, event);
    } catch (e) {
      this.logger.warn(`notify failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** Removes the notification a reversed action created (unlike, unfollow). */
  async retract(input: Pick<NotifyInput, 'userId' | 'type' | 'actorId' | 'target'>): Promise<void> {
    await this.prisma.notification
      .deleteMany({
        where: { userId: input.userId, type: input.type, actorId: input.actorId ?? null, targetKind: input.target.kind, targetId: input.target.id ?? null, readAt: null },
      })
      .catch(() => undefined);
  }
}
