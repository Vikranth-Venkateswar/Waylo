import { toUserSummary, type UserSummaryDto, userSummarySelect } from '../../common/dto/shared.js';
import { enumToApi } from '../../common/http/schemas.js';
import type { PrismaService, Tx } from '../../common/prisma/prisma.service.js';
import type { LiveComment, Prisma } from '../../generated/prisma/client.js';
import type { StreamingProvider, VideoAccess } from './streaming/streaming-provider.js';

export const liveRoom = (sessionId: string) => `live:${sessionId}`;

export const sessionInclude = { host: { select: { ...userSummarySelect, status: true, isPrivate: true } } } satisfies Prisma.LiveSessionInclude;
export type SessionRow = Prisma.LiveSessionGetPayload<{ include: typeof sessionInclude }>;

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
  video: {
    /** False when no streaming provider is configured: the session has chat but no picture or sound. */
    available: boolean;
    provider: string;
    playbackUrl?: string;
  };
  recording: {
    consented: boolean;
    /** True only while the provider is actually recording. No provider records today. */
    active: boolean;
    url?: string;
  };
}

export function toSessionDto(s: SessionRow, provider: StreamingProvider): LiveSessionDto {
  const sameProvider = s.provider === provider.name;
  return {
    id: s.id,
    host: toUserSummary(s.host),
    title: s.title,
    description: s.description,
    category: enumToApi(s.category),
    status: enumToApi(s.status),
    isLive: s.status === 'LIVE' || s.status === 'INTERRUPTED',
    subscribersOnly: s.subscribersOnly,
    commentsEnabled: s.commentsEnabled,
    viewerCount: s.viewerCount,
    peakViewers: s.peakViewers,
    totalViewers: s.totalViewers,
    likeCount: s.likeCount,
    startedAt: s.startedAt?.toISOString(),
    endedAt: s.endedAt?.toISOString(),
    endReason: s.endReason ?? undefined,
    createdAt: s.createdAt.toISOString(),
    video: { available: sameProvider && provider.carriesVideo && s.providerRoomId !== null, provider: s.provider, playbackUrl: s.playbackUrl ?? undefined },
    recording: { consented: s.recordingConsent, active: false, url: s.recordingUrl ?? undefined },
  };
}

export interface VideoAccessDto {
  available: boolean;
  provider: string;
  role: 'host' | 'viewer';
  /** Present only when `available`. */
  connection?: VideoAccess;
  /** Why there is no video, for the client to show. */
  reason?: string;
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

type Db = PrismaService | Tx;

/** Builds comment DTOs for a page of rows with one extra query (the authors). */
export async function toCommentDtos(db: Db, rows: LiveComment[], hostId: string): Promise<LiveCommentDto[]> {
  if (rows.length === 0) return [];
  const users = await db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId))] } }, select: userSummarySelect });
  const userOf = new Map(users.map((u) => [u.id, toUserSummary(u)]));
  return rows.map((r) => {
    return {
      id: r.id,
      sessionId: r.sessionId,
      kind: enumToApi(r.kind),
      text: r.text,
      user: userOf.get(r.userId)!,
      isHost: r.userId === hostId,
      replyToId: r.replyToId ?? undefined,
      createdAt: r.createdAt.toISOString(),
    };
  });
}
