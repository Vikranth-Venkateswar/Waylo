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

/** The server sends text meant to follow the actor's name ("liked your post"); the app shows one full sentence. */
export function withActorName(dto: Pick<NotificationDto, 'actor' | 'text'>): string {
  const name = dto.actor?.name?.trim();
  if (!name || dto.text.startsWith(name)) return dto.text;
  return `${name} ${dto.text}`;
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

/** The id field each target kind needs before the app can open it. */
const TARGET_ID: Record<NotificationTarget['kind'], string | null> = {
  post: 'postId',
  user: 'userId',
  group: 'groupId',
  groupMap: 'groupId',
  activity: 'activityId',
  chat: 'conversationId',
  messageRequests: null,
  booking: 'bookingId',
  gearOrder: 'orderId',
  myBookings: 'tab',
  system: null,
};

/**
 * Where a tapped push notification goes. Push data values are all strings:
 * `target` holds the same target the notifications list returns, as JSON.
 * Pushes from older servers carry only `targetKind` / `targetId`, which the app
 * can still follow for chats. Anything it cannot open returns null.
 */
export function targetFromPushData(data: Record<string, unknown> | null | undefined): NotificationTarget | null {
  if (!data) return null;
  const type = typeof data.type === 'string' ? data.type : '';
  let raw: unknown = null;
  if (typeof data.target === 'string') {
    try {
      raw = JSON.parse(data.target);
    } catch {
      raw = null;
    }
  } else if (data.target && typeof data.target === 'object') raw = data.target;
  if (!raw && data.targetKind === 'chat' && typeof data.targetId === 'string' && data.targetId) raw = { kind: 'chat', conversationId: data.targetId };
  if (!raw && data.targetKind === 'messageRequests') raw = { kind: 'messageRequests' };

  const t = mapNotificationTarget(type, raw) as unknown;
  if (!t || typeof t !== 'object') return null;
  const kind = (t as { kind?: unknown }).kind;
  if (typeof kind !== 'string' || !(kind in TARGET_ID)) return null;
  const idKey = TARGET_ID[kind as NotificationTarget['kind']];
  if (idKey) {
    const v = (t as Record<string, unknown>)[idKey];
    if (typeof v !== 'string' || !v) return null;
  }
  return t as NotificationTarget;
}

export function mapNotification(dto: NotificationDto): AppNotification {
  return {
    id: dto.id,
    type: (KNOWN as string[]).includes(dto.type) ? (dto.type as NotificationType) : 'system',
    actor: dto.actor ? mapUserSummary(dto.actor) : undefined,
    text: withActorName(dto),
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
