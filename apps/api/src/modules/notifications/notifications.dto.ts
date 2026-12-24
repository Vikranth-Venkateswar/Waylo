import { type MediaDto, mediaSelect, toMediaDto, toUserSummary, type UserSummaryDto, userSummarySelect } from '../../common/dto/shared.js';
import { enumToApi } from '../../common/http/schemas.js';
import type { Prisma } from '../../generated/prisma/client.js';

export const notificationSelect = {
  id: true,
  type: true,
  text: true,
  targetKind: true,
  targetId: true,
  previewMediaId: true,
  data: true,
  readAt: true,
  createdAt: true,
  actor: { select: userSummarySelect },
} satisfies Prisma.NotificationSelect;
export type NotificationRow = Prisma.NotificationGetPayload<{ select: typeof notificationSelect }>;

export type NotificationTargetDto =
  | { kind: 'post'; postId: string }
  | { kind: 'user'; userId: string }
  | { kind: 'group'; groupId: string }
  | { kind: 'groupMap'; groupId: string }
  | { kind: 'activity'; activityId: string }
  | { kind: 'chat'; conversationId: string }
  | { kind: 'booking' | 'partnerBooking'; id: string; bookingId: string }
  | { kind: 'gearOrder' | 'partnerOrder'; id: string; orderId: string }
  | { kind: 'messageRequests' }
  /** Informational (e.g. cost alerts for administrators): opens nothing. */
  | { kind: 'system' };

/** Matches the mobile app's `AppNotification` model. */
export interface NotificationDto {
  id: string;
  type: string;
  actor?: UserSummaryDto;
  text: string;
  createdAt: string;
  read: boolean;
  target: NotificationTargetDto;
  preview?: MediaDto;
  data?: Record<string, unknown>;
}

export function toTarget(kind: string, id: string | null): NotificationTargetDto {
  const v = id ?? '';
  switch (kind) {
    case 'post':
      return { kind, postId: v };
    case 'user':
      return { kind, userId: v };
    case 'group':
      return { kind, groupId: v };
    case 'groupMap':
      return { kind, groupId: v };
    case 'activity':
      return { kind, activityId: v };
    case 'chat':
      return { kind, conversationId: v };
    case 'booking':
    case 'partnerBooking':
      return { kind, id: v, bookingId: v };
    case 'gearOrder':
    case 'partnerOrder':
      return { kind, id: v, orderId: v };
    case 'system':
      return { kind: 'system' };
    default:
      return { kind: 'messageRequests' };
  }
}

export type PreviewMap = Map<string, Prisma.MediaGetPayload<{ select: typeof mediaSelect }>>;

export function toNotificationDto(n: NotificationRow, previews: PreviewMap): NotificationDto {
  const preview = n.previewMediaId ? previews.get(n.previewMediaId) : undefined;
  return {
    id: n.id,
    type: enumToApi(n.type),
    actor: n.actor ? toUserSummary(n.actor) : undefined,
    text: n.text,
    createdAt: n.createdAt.toISOString(),
    read: n.readAt !== null,
    target: toTarget(n.targetKind, n.targetId),
    preview: preview && preview.status !== 'DELETED' ? toMediaDto(preview) : undefined,
    data: (n.data as Record<string, unknown> | null) ?? undefined,
  };
}
