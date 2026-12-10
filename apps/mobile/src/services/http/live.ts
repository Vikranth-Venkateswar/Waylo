import { http } from './index';
import type { UserSummaryDto } from './dto';

/** Live streaming and live chat (docs/api/live.md). Live mode only. */

export interface LiveSessionDto {
  id: string;
  host: UserSummaryDto;
  title: string;
  description: string;
  category: string;
  /** created | live | interrupted | ended | terminated */
  status: string;
  isLive: boolean;
  subscribersOnly: boolean;
  commentsEnabled: boolean;
  viewerCount: number;
  peakViewers: number;
  totalViewers: number;
  likeCount: number;
  startedAt?: string;
  endedAt?: string;
  endReason?: string;
  createdAt: string;
  /** `available: false` means the server has no streaming provider: chat works, there is no picture or sound. */
  video: { available: boolean; provider: string; playbackUrl?: string };
  recording: { consented: boolean; active: boolean; url?: string };
  /** Discover list only: subscriber-only and the viewer is not subscribed. */
  locked?: boolean;
  /** `GET /live/sessions/:id` only. */
  viewer?: { isHost: boolean; muted: boolean };
}

export interface LiveCommentDto {
  id: string;
  sessionId: string;
  /** comment | system */
  kind: string;
  text: string;
  user: UserSummaryDto;
  isHost: boolean;
  replyToId?: string;
  createdAt: string;
}

export interface LiveEligibility {
  canGoLive: boolean;
  reason?: string;
  video: { available: boolean; provider: string };
}

export interface LiveViewerRow {
  user: UserSummaryDto;
  joinedAt: string;
  muted: boolean;
}

export interface CreateLiveInput {
  title: string;
  description?: string;
  category?: string;
  subscribersOnly?: boolean;
  commentsEnabled?: boolean;
  recordingConsent?: boolean;
}

interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
type PageQuery = { cursor?: string; limit?: number };

const s = (id: string) => `/live/sessions/${id}`;

export const liveApi = {
  eligibility: () => http.get<LiveEligibility>('/live/eligibility'),
  create: (body: CreateLiveInput) => http.post<LiveSessionDto>('/live/sessions', body),
  discover: (query: PageQuery & { category?: string } = {}) => http.get<Page<LiveSessionDto>>('/live/sessions', { query }),
  mine: (query: PageQuery = {}) => http.get<Page<LiveSessionDto>>('/live/sessions/mine', { query }),
  activeFor: async (userId: string) => (await http.get<{ session: LiveSessionDto | null }>(`/live/users/${userId}/active`)).session,
  get: (id: string) => http.get<LiveSessionDto>(s(id)),
  update: (id: string, body: { title?: string; description?: string; commentsEnabled?: boolean }) => http.patch<LiveSessionDto>(s(id), body),
  start: (id: string) => http.post<LiveSessionDto>(`${s(id)}/start`),
  heartbeat: (id: string) => http.post<{ status: string }>(`${s(id)}/heartbeat`),
  end: (id: string) => http.post<LiveSessionDto>(`${s(id)}/end`),
  comments: (id: string, query: PageQuery = {}) => http.get<Page<LiveCommentDto>>(`${s(id)}/comments`, { query }),
  viewers: (id: string, query: PageQuery = {}) => http.get<Page<LiveViewerRow>>(`${s(id)}/viewers`, { query }),

  hideComment: (id: string, commentId: string) => http.post<void>(`${s(id)}/comments/${commentId}/hide`),
  mute: (id: string, userId: string) => http.post<void>(`${s(id)}/viewers/${userId}/mute`),
  unmute: (id: string, userId: string) => http.post<void>(`${s(id)}/viewers/${userId}/unmute`),
  remove: (id: string, userId: string) => http.post<void>(`${s(id)}/viewers/${userId}/remove`),
};
