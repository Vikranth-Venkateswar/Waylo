import type { ActivityType, Visibility } from '../../types/models';
import type { MeDto } from './dto';
import { http } from './index';
import type { Page, PrivacyZoneDto, RelationshipDto, UserWithRelationshipDto } from './socialDto';

/** Users, follows, blocks, settings and privacy zones (docs/api/social.md). */
export interface UpdateProfileBody {
  name?: string;
  username?: string;
  bio?: string;
  location?: string;
  website?: string | null;
  vehicle?: string | null;
  interests?: ActivityType[];
  isPrivate?: boolean;
  avatarMediaId?: string | null;
  coverMediaId?: string | null;
}

export interface UpdateSettingsBody {
  defaultActivityVisibility?: Visibility;
  hideRouteEndsM?: number;
  showActivityTotals?: boolean;
  allowMessagesFrom?: 'everyone' | 'following' | 'none';
  notificationPrefs?: Record<string, boolean>;
  pushPaused?: boolean;
}

type PageQuery = { cursor?: string; limit?: number };
const enc = encodeURIComponent;

export const usersApi = {
  get: (id: string) => http.get<UserWithRelationshipDto>(`/users/${enc(id)}`),
  byUsername: (username: string) => http.get<UserWithRelationshipDto>(`/users/by-username/${enc(username)}`),
  updateMe: (body: UpdateProfileBody) => http.patch<MeDto>('/users/me', body),
  updateSettings: (body: UpdateSettingsBody) => http.patch<MeDto>('/users/me/settings', body),
  suggested: (q: PageQuery = {}) => http.get<Page<UserWithRelationshipDto>>('/users/suggested', { query: q }),
  search: (term: string, q: PageQuery = {}) => http.get<Page<UserWithRelationshipDto>>('/users/search', { query: { q: term, ...q } }),

  follow: (id: string) => http.post<RelationshipDto>(`/users/${enc(id)}/follow`),
  unfollow: (id: string) => http.delete<RelationshipDto>(`/users/${enc(id)}/follow`),
  followers: (id: string, q: PageQuery = {}) => http.get<Page<UserWithRelationshipDto>>(`/users/${enc(id)}/followers`, { query: q }),
  following: (id: string, q: PageQuery = {}) => http.get<Page<UserWithRelationshipDto>>(`/users/${enc(id)}/following`, { query: q }),
  followRequests: (q: PageQuery = {}) => http.get<Page<UserWithRelationshipDto>>('/users/me/follow-requests', { query: q }),
  acceptFollowRequest: (userId: string) => http.post<void>(`/users/me/follow-requests/${enc(userId)}/accept`),
  declineFollowRequest: (userId: string) => http.post<void>(`/users/me/follow-requests/${enc(userId)}/decline`),
  removeFollower: (userId: string) => http.delete<void>(`/users/me/followers/${enc(userId)}`),

  block: (id: string) => http.post<RelationshipDto>(`/users/${enc(id)}/block`),
  unblock: (id: string) => http.delete<RelationshipDto>(`/users/${enc(id)}/block`),
  blocks: (q: PageQuery = {}) => http.get<Page<UserWithRelationshipDto>>('/users/me/blocks', { query: q }),

  zones: () => http.get<{ items: PrivacyZoneDto[] }>('/users/me/privacy-zones'),
  createZone: (body: { label: string; latitude: number; longitude: number; radiusM?: number }) => http.post<PrivacyZoneDto>('/users/me/privacy-zones', body),
  updateZone: (zoneId: string, body: Partial<{ label: string; latitude: number; longitude: number; radiusM: number }>) =>
    http.patch<PrivacyZoneDto>(`/users/me/privacy-zones/${enc(zoneId)}`, body),
  deleteZone: (zoneId: string) => http.delete<void>(`/users/me/privacy-zones/${enc(zoneId)}`),
};
