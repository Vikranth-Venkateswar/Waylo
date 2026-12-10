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
  target: NotificationTarget;
  preview?: MediaDto;
  data?: Record<string, unknown>;
}

const KNOWN: NotificationType[] = ['follow', 'followRequest', 'like', 'comment', 'mention', 'message', 'groupInvite', 'joinRequest', 'groupUpdate', 'separation', 'emergency', 'activityComplete', 'system'];

export function mapNotification(dto: NotificationDto): AppNotification {
  return {
    id: dto.id,
    type: (KNOWN as string[]).includes(dto.type) ? (dto.type as NotificationType) : 'system',
    actor: dto.actor ? mapUserSummary(dto.actor) : undefined,
    text: dto.text,
    createdAt: dto.createdAt,
    read: dto.read,
    target: dto.target,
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
