/** Notifications (docs/api/groups-realtime.md, section 4). */
import type { AppNotification, NotificationTarget, NotificationType } from '../../types/models';
import { mapMedia, mapUserSummary, type MediaDto, type UserSummaryDto } from './dto';
import type { PageDto } from './groups';
import { http } from './index';

export interface NotificationDto {
  id: string;
  type: string;
  actor?: UserSummaryDto;
  text: string;
  createdAt: string;
  read: boolean;
  /** Usually the app's own target shape; booking and order targets arrive as `{ kind, id }`. */
  target: NotificationTarget | { kind: string; id?: string | null };
  preview?: MediaDto;
  data?: Record<string, unknown>;
}

const KNOWN: NotificationType[] = ['follow', 'followRequest', 'like', 'comment', 'mention', 'message', 'groupInvite', 'joinRequest', 'groupUpdate', 'separation', 'emergency', 'activityComplete', 'system', 'booking', 'order'];

const idOf = (raw: Record<string, unknown>, ...keys: string[]): string | null => {
  for (const k of keys) {
    const v = raw[k];
    if (typeof v === 'string' && v) return v;
  }
  return null;
};

/**
 * Where tapping a notification goes. Booking and order targets come as
 * `{ kind: 'booking' | 'gearOrder', id }`; when a booking or order
 * notification carries no usable id (an older server folds unknown kinds into
 * `messageRequests`), it opens My bookings on the matching tab instead.
 */
export function mapNotificationTarget(type: string, target: unknown): NotificationTarget {
  const raw = (target && typeof target === 'object' ? target : {}) as Record<string, unknown>;
  if (raw.kind === 'booking') {
    const id = idOf(raw, 'id', 'bookingId');
    if (id) return { kind: 'booking', bookingId: id };
  }
  if (raw.kind === 'gearOrder') {
    const id = idOf(raw, 'id', 'orderId');
    if (id) return { kind: 'gearOrder', orderId: id };
  }
  if (type === 'booking') return { kind: 'myBookings', tab: 'upcoming' };
  if (type === 'order') return { kind: 'myBookings', tab: 'orders' };
  return target as NotificationTarget;
}

export function mapNotification(dto: NotificationDto): AppNotification {
  return {
    id: dto.id,
    type: (KNOWN as string[]).includes(dto.type) ? (dto.type as NotificationType) : 'system',
    actor: dto.actor ? mapUserSummary(dto.actor) : undefined,
    text: dto.text,
    createdAt: dto.createdAt,
    read: dto.read,
    target: mapNotificationTarget(dto.type, dto.target),
    preview: dto.preview?.uri ? mapMedia(dto.preview) : undefined,
  };
}

const enc = encodeURIComponent;

export const notificationsApi = {
  list: (cursor?: string | null) => http.get<PageDto<NotificationDto>>('/notifications', { query: { limit: 50, cursor } }),
  unreadCount: () => http.get<{ count: number }>('/notifications/unread-count'),
  read: (id: string) => http.post<void>(`/notifications/${enc(id)}/read`),
  readAll: () => http.post<{ updated: number }>('/notifications/read-all'),
  remove: (id: string) => http.delete<void>(`/notifications/${enc(id)}`),
};

export async function fetchNotifications(): Promise<AppNotification[]> {
  return (await notificationsApi.list()).items.map(mapNotification);
}
