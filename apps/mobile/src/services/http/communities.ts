import { http } from './index';
import type { CommunityDto, Page, PostDto } from './socialDto';
import type { UserSummaryDto } from './dto';

/**
 * Communities (docs/api/social.md). The app has no community screens yet, so
 * nothing calls this module; it is ready for when they are designed.
 */
type PageQuery = { cursor?: string; limit?: number };
const enc = encodeURIComponent;
export interface CommunityMemberDto {
  user: UserSummaryDto;
  role: 'owner' | 'moderator' | 'member';
  joinedAt: string;
}

export const communitiesApi = {
  list: (q: PageQuery & { q?: string; activityType?: string } = {}) => http.get<Page<CommunityDto>>('/communities', { query: q }),
  mine: (q: PageQuery = {}) => http.get<Page<CommunityDto>>('/communities/mine', { query: q }),
  get: (ref: string) => http.get<CommunityDto>(`/communities/${enc(ref)}`),
  create: (body: { name: string; description?: string; activityType?: string; isPrivate?: boolean; coverMediaId?: string }) => http.post<CommunityDto>('/communities', body),
  update: (ref: string, body: Partial<{ name: string; description: string; activityType: string | null; isPrivate: boolean; coverMediaId: string | null }>) =>
    http.patch<CommunityDto>(`/communities/${enc(ref)}`, body),
  remove: (ref: string) => http.delete<void>(`/communities/${enc(ref)}`),
  join: (ref: string) => http.post<CommunityDto>(`/communities/${enc(ref)}/join`),
  leave: (ref: string) => http.delete<CommunityDto>(`/communities/${enc(ref)}/join`),
  members: (ref: string, q: PageQuery = {}) => http.get<Page<CommunityMemberDto>>(`/communities/${enc(ref)}/members`, { query: q }),
  requests: (ref: string, q: PageQuery = {}) => http.get<Page<CommunityMemberDto>>(`/communities/${enc(ref)}/requests`, { query: q }),
  approve: (ref: string, userId: string) => http.post<void>(`/communities/${enc(ref)}/members/${enc(userId)}/approve`),
  setRole: (ref: string, userId: string, role: 'moderator' | 'member') => http.patch<CommunityMemberDto>(`/communities/${enc(ref)}/members/${enc(userId)}`, { role }),
  removeMember: (ref: string, userId: string) => http.delete<void>(`/communities/${enc(ref)}/members/${enc(userId)}`),
  posts: (ref: string, q: PageQuery = {}) => http.get<Page<PostDto>>(`/communities/${enc(ref)}/posts`, { query: q }),
};
