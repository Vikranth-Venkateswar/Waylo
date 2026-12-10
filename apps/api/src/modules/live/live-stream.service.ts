import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import type { Redis } from 'ioredis';
import { AccessService } from '../../common/access/access.service.js';
import { toUserSummary, type UserSummaryDto, userSummarySelect } from '../../common/dto/shared.js';
import { createdAtCursorOf, createdAtCursorWhere, type Page, type PageQuery, toPage } from '../../common/http/pagination.js';
import { apiToEnum } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { REDIS } from '../../common/redis/redis.module.js';
import type { ContentCategory, LiveComment, LiveSessionStatus } from '../../generated/prisma/client.js';
import { CreatorsService } from '../monetisation/creators.service.js';
import { SettingsService } from '../monetisation/settings.service.js';
import { RealtimeService, type RtContext, RtError } from '../realtime/realtime.service.js';
import { type LiveCommentDto, liveRoom, type LiveSessionDto, sessionInclude, type SessionRow, toCommentDtos, toSessionDto, type VideoAccessDto } from './live.dto.js';
import { type CreateSessionInput, rtCommentSchema, rtLikeSchema, rtSessionSchema, type UpdateSessionInput } from './live.schemas.js';
import { STREAMING_PROVIDER, type StreamingProvider } from './streaming/streaming-provider.js';

const OPEN: LiveSessionStatus[] = ['CREATED', 'LIVE', 'INTERRUPTED'];
const ON_AIR: LiveSessionStatus[] = ['LIVE', 'INTERRUPTED'];

type ViewProblem = 'not_found' | 'removed' | 'subscribers_only';

interface LiveSocketData {
  /** Sessions this socket watches as a viewer. */
  liveWatching?: Set<string>;
  /** Sessions this socket is in as the host. */
  liveHosting?: Set<string>;
}

/**
 * Live sessions: lifecycle, who may watch, the realtime room (viewers,
 * comments, reactions), host moderation and interrupted-stream handling.
 *
 * Video never passes through this API. The configured StreamingProvider
 * carries it; here we only hand each participant a short-lived credential.
 */
@Injectable()
export class LiveStreamService implements OnModuleInit {
  private readonly logger = new Logger(LiveStreamService.name);

  /** A LIVE session whose host has been silent this long is shown as interrupted. */
  interruptAfterMs = 30_000;
  /** An interrupted session is ended after this much silence. */
  endAfterMs = 180_000;
  /** A session that was created but never started is closed after this long. */
  abandonAfterMs = 3_600_000;
  /** Minimum gap between two comments by the same person in a session. 0 disables (tests). */
  commentIntervalMs = 1_000;
  /** Reactions per person per second. */
  likesPerSecond = 5;

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly creators: CreatorsService,
    private readonly settings: SettingsService,
    private readonly realtime: RealtimeService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(STREAMING_PROVIDER) private readonly provider: StreamingProvider,
  ) {}

  onModuleInit(): void {
    this.realtime.handle('live:join', rtSessionSchema, (ctx, p) => this.rtJoin(ctx, p.sessionId));
    this.realtime.handle('live:leave', rtSessionSchema, (ctx, p) => this.rtLeave(ctx, p.sessionId));
    this.realtime.handle('live:heartbeat', rtSessionSchema, async (ctx, p) => {
      const status = await this.heartbeat(p.sessionId, ctx.userId).catch(() => {
        throw new RtError('not_found');
      });
      return { status };
    });
    this.realtime.handle('live:comment', rtCommentSchema, (ctx, p) => this.rtComment(ctx, p));
    this.realtime.handle('live:like', rtLikeSchema, (ctx, p) => this.rtLike(ctx, p.sessionId, p.reaction));
    this.realtime.onDisconnect((ctx) => this.onSocketGone(ctx));
  }

  /* ───────────── Loading and access ───────────── */

  private async load(sessionId: string): Promise<SessionRow | null> {
    return this.prisma.liveSession.findUnique({ where: { id: sessionId }, include: sessionInclude });
  }

  private async loadOrThrow(sessionId: string): Promise<SessionRow> {
    const s = await this.load(sessionId);
    if (!s) throw new NotFoundException('Live session not found');
    return s;
  }

  private async loadAsHost(sessionId: string, userId: string): Promise<SessionRow> {
    const s = await this.loadOrThrow(sessionId);
    if (s.hostId !== userId) throw new ForbiddenException('Only the host can do this');
    return s;
  }

  dto(s: SessionRow): LiveSessionDto {
    return toSessionDto(s, this.provider);
  }

  /** Whether `userId` currently has subscriber access to `creatorId`'s exclusive content. */
  async isActiveSubscriber(userId: string, creatorId: string): Promise<boolean> {
    const sub = await this.prisma.subscription.findUnique({ where: { subscriberId_creatorId: { subscriberId: userId, creatorId } }, select: { status: true, currentPeriodEnd: true } });
    if (!sub || !sub.currentPeriodEnd || sub.currentPeriodEnd <= new Date()) return false;
    return sub.status === 'ACTIVE' || sub.status === 'CANCELLED';
  }

  /** Why this user may not see the session, or null when they may. The host always may. */
  async viewProblem(s: SessionRow, userId: string): Promise<ViewProblem | null> {
    if (s.hostId === userId) return null;
    if (s.status === 'CREATED') return 'not_found';
    if (s.host.status !== 'ACTIVE') return 'not_found';
    if (await this.access.isBlockedEitherWay(userId, s.hostId)) return 'not_found';
    const viewer = await this.prisma.liveViewer.findUnique({ where: { sessionId_userId: { sessionId: s.id, userId } }, select: { removedAt: true } });
    if (viewer?.removedAt) return 'removed';
    if (s.subscribersOnly && !(await this.isActiveSubscriber(userId, s.hostId))) return 'subscribers_only';
    return null;
  }

  /** Loads a session the user may see, or throws the matching HTTP error. */
  async viewable(sessionId: string, userId: string): Promise<SessionRow> {
    const s = await this.loadOrThrow(sessionId);
    const problem = await this.viewProblem(s, userId);
    if (problem === 'not_found') throw new NotFoundException('Live session not found');
    if (problem === 'removed') throw new ForbiddenException('You were removed from this live session');
    if (problem === 'subscribers_only') throw new ForbiddenException('This live session is for subscribers only');
    return s;
  }

  /** A session that is on air and that this user may take part in (pay into, comment on). */
  async joinable(sessionId: string, userId: string): Promise<SessionRow> {
    const s = await this.viewable(sessionId, userId);
    if (!ON_AIR.includes(s.status)) throw new ConflictException('This live session is not on air');
    return s;
  }

  /* ───────────── Lifecycle ───────────── */

  async eligibility(userId: string): Promise<{ canGoLive: boolean; reason?: string; video: { available: boolean; provider: string } }> {
    const video = { available: this.provider.carriesVideo, provider: this.provider.name };
    if (!(await this.settings.get('monetisation.liveEnabled'))) return { canGoLive: false, reason: 'Live streaming is switched off at the moment', video };
    if (!(await this.creators.isApproved(userId))) return { canGoLive: false, reason: 'Your account is not approved for creator features yet', video };
    return { canGoLive: true, video };
  }

  async create(userId: string, input: CreateSessionInput): Promise<LiveSessionDto> {
    if (!(await this.settings.get('monetisation.liveEnabled'))) throw new ForbiddenException('Live streaming is switched off at the moment');
    await this.creators.requireApproved(userId);
    const open = await this.prisma.liveSession.findFirst({ where: { hostId: userId, status: { in: OPEN } }, select: { id: true } });
    if (open) throw new ConflictException('You already have a live session open');

    let session: { id: string };
    try {
      session = await this.prisma.liveSession.create({
        data: {
          hostId: userId,
          title: input.title,
          description: input.description,
          category: apiToEnum<ContentCategory>(input.category),
          subscribersOnly: input.subscribersOnly,
          commentsEnabled: input.commentsEnabled,
          recordingConsent: input.recordingConsent,
          provider: this.provider.name,
        },
        select: { id: true },
      });
    } catch (e) {
      // The partial unique index caught a second concurrent request.
      if ((e as { code?: string }).code === 'P2002') throw new ConflictException('You already have a live session open');
      throw e;
    }
    try {
      const room = await this.provider.createRoom(session.id);
      await this.prisma.liveSession.update({ where: { id: session.id }, data: { providerRoomId: room.roomId, playbackUrl: room.playbackUrl } });
    } catch (e) {
      await this.prisma.liveSession.update({ where: { id: session.id }, data: { status: 'ENDED', endedAt: new Date(), endReason: 'provider_error' } });
      throw e;
    }
    return this.dto(await this.loadOrThrow(session.id));
  }

  /** The host goes on air. */
  async start(sessionId: string, userId: string): Promise<LiveSessionDto> {
    const s = await this.loadAsHost(sessionId, userId);
    if (s.status === 'LIVE') return this.dto(s);
    if (s.status !== 'CREATED' && s.status !== 'INTERRUPTED') throw new ConflictException('This live session is over');
    const now = new Date();
    const changed = await this.prisma.liveSession.updateMany({ where: { id: sessionId, status: { in: ['CREATED', 'INTERRUPTED'] } }, data: { status: 'LIVE', startedAt: s.startedAt ?? now, hostSeenAt: now } });
    const updated = await this.loadOrThrow(sessionId);
    if (changed.count > 0) this.realtime.emitToRoom(liveRoom(sessionId), 'live:status', { sessionId, status: 'live' });
    return this.dto(updated);
  }

  /** Called by the host's app every few seconds while broadcasting. Returns the session status. */
  async heartbeat(sessionId: string, userId: string): Promise<string> {
    const s = await this.prisma.liveSession.findUnique({ where: { id: sessionId }, select: { hostId: true, status: true } });
    if (!s || s.hostId !== userId) throw new NotFoundException('Live session not found');
    if (s.status === 'LIVE') {
      await this.prisma.liveSession.updateMany({ where: { id: sessionId, status: 'LIVE' }, data: { hostSeenAt: new Date() } });
      return 'live';
    }
    if (s.status === 'INTERRUPTED') {
      const back = await this.prisma.liveSession.updateMany({ where: { id: sessionId, status: 'INTERRUPTED' }, data: { status: 'LIVE', hostSeenAt: new Date() } });
      if (back.count > 0) this.realtime.emitToRoom(liveRoom(sessionId), 'live:status', { sessionId, status: 'live' });
      return 'live';
    }
    return s.status.toLowerCase();
  }

  async end(sessionId: string, userId: string): Promise<LiveSessionDto> {
    const s = await this.loadAsHost(sessionId, userId);
    if (OPEN.includes(s.status)) await this.close(sessionId, 'ENDED', 'ended_by_host');
    return this.dto(await this.loadOrThrow(sessionId));
  }

  /** Ends a session for any reason. Idempotent; returns false when it was already over. */
  async close(sessionId: string, status: 'ENDED' | 'TERMINATED', reason: string, terminatedById?: string): Promise<boolean> {
    const now = new Date();
    const changed = await this.prisma.liveSession.updateMany({
      where: { id: sessionId, status: { in: OPEN } },
      data: { status, endedAt: now, endReason: reason, viewerCount: 0, terminatedById: terminatedById ?? null },
    });
    if (changed.count === 0) return false;
    await this.prisma.liveViewer.updateMany({ where: { sessionId, leftAt: null }, data: { leftAt: now } });
    const room = liveRoom(sessionId);
    this.realtime.emitToRoom(room, 'live:ended', { sessionId, status: status.toLowerCase(), reason });
    this.realtime.closeRoom(room);
    await this.redis.del(this.presenceKey(sessionId)).catch(() => undefined);
    const s = await this.prisma.liveSession.findUnique({ where: { id: sessionId }, select: { providerRoomId: true, provider: true } });
    if (s?.providerRoomId && s.provider === this.provider.name) await this.provider.endRoom(s.providerRoomId).catch(() => undefined);
    return true;
  }

  async update(sessionId: string, userId: string, input: UpdateSessionInput): Promise<LiveSessionDto> {
    const s = await this.loadAsHost(sessionId, userId);
    if (!OPEN.includes(s.status)) throw new ConflictException('This live session is over');
    await this.prisma.liveSession.update({ where: { id: sessionId }, data: input });
    const updated = await this.loadOrThrow(sessionId);
    this.realtime.emitToRoom(liveRoom(sessionId), 'live:settings', { sessionId, title: updated.title, description: updated.description, commentsEnabled: updated.commentsEnabled });
    return this.dto(updated);
  }

  /**
   * Interrupted-stream handling, on every instance (each step is a conditional
   * update, so two instances never apply it twice).
   */
  @Interval(10_000)
  async sweepCron(): Promise<void> {
    try {
      await this.sweep();
    } catch (e) {
      this.logger.warn(`live sweep failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async sweep(now = new Date()): Promise<{ interrupted: number; ended: number }> {
    const at = (ms: number) => new Date(now.getTime() - ms);
    let ended = 0;

    const silent = await this.prisma.liveSession.findMany({ where: { status: 'LIVE', hostSeenAt: { lt: at(this.interruptAfterMs) } }, select: { id: true } });
    let interrupted = 0;
    for (const { id } of silent) {
      const r = await this.prisma.liveSession.updateMany({ where: { id, status: 'LIVE', hostSeenAt: { lt: at(this.interruptAfterMs) } }, data: { status: 'INTERRUPTED' } });
      if (r.count > 0) {
        interrupted++;
        this.realtime.emitToRoom(liveRoom(id), 'live:status', { sessionId: id, status: 'interrupted' });
      }
    }

    const dead = await this.prisma.liveSession.findMany({
      where: {
        OR: [
          { status: 'INTERRUPTED', hostSeenAt: { lt: at(this.endAfterMs) } },
          { status: 'CREATED', createdAt: { lt: at(this.abandonAfterMs) } },
          // A host who was suspended, deactivated or deleted cannot stay on air.
          { status: { in: OPEN }, host: { status: { not: 'ACTIVE' } } },
        ],
      },
      select: { id: true, status: true, host: { select: { status: true } } },
    });
    for (const s of dead) {
      const reason = s.host.status !== 'ACTIVE' ? 'host_unavailable' : s.status === 'CREATED' ? 'never_started' : 'host_disconnected';
      if (await this.close(s.id, 'ENDED', reason)) ended++;
    }
    return { interrupted, ended };
  }

  /* ───────────── Reading ───────────── */

  async get(sessionId: string, userId: string): Promise<LiveSessionDto & { viewer: { isHost: boolean; muted: boolean } }> {
    const s = await this.viewable(sessionId, userId);
    const viewer = s.hostId === userId ? null : await this.prisma.liveViewer.findUnique({ where: { sessionId_userId: { sessionId, userId } }, select: { mutedAt: true } });
    return { ...this.dto(s), viewer: { isHost: s.hostId === userId, muted: !!viewer?.mutedAt } };
  }

  /** Credentials for the video itself. Checked exactly like joining. */
  async videoAccess(sessionId: string, user: { id: string; name: string }): Promise<VideoAccessDto> {
    const s = await this.viewable(sessionId, user.id);
    const role = s.hostId === user.id ? 'host' : 'viewer';
    if (!OPEN.includes(s.status)) throw new ConflictException('This live session is over');
    if (!this.provider.carriesVideo || s.provider !== this.provider.name || !s.providerRoomId) {
      return { available: false, provider: s.provider, role, reason: 'No video streaming provider is configured on this server' };
    }
    const connection = this.provider.access({ roomId: s.providerRoomId, userId: user.id, displayName: user.name, role });
    return connection ? { available: true, provider: s.provider, role, connection } : { available: false, provider: s.provider, role, reason: 'Video is unavailable' };
  }

  /** Sessions that are on air, for discovery. Blocked and non-active hosts are left out. */
  async discover(userId: string, page: PageQuery, filter: { category?: string }): Promise<Page<LiveSessionDto & { locked: boolean }>> {
    const blocked = await this.access.blockedIds(userId);
    const rows = await this.prisma.liveSession.findMany({
      where: {
        status: { in: ON_AIR },
        category: filter.category ? apiToEnum<ContentCategory>(filter.category) : undefined,
        hostId: blocked.length ? { notIn: blocked } : undefined,
        host: { status: 'ACTIVE' },
        viewers: { none: { userId, removedAt: { not: null } } },
        ...createdAtCursorWhere(page.cursor),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
      include: sessionInclude,
    });
    const gated = rows.filter((r) => r.subscribersOnly && r.hostId !== userId).map((r) => r.hostId);
    const subs = gated.length
      ? await this.prisma.subscription.findMany({ where: { subscriberId: userId, creatorId: { in: gated }, status: { in: ['ACTIVE', 'CANCELLED'] }, currentPeriodEnd: { gt: new Date() } }, select: { creatorId: true } })
      : [];
    const subscribed = new Set(subs.map((s) => s.creatorId));
    return toPage(rows, page.limit, createdAtCursorOf, (r) => ({ ...this.dto(r), locked: r.subscribersOnly && r.hostId !== userId && !subscribed.has(r.hostId) }));
  }

  async mine(userId: string, page: PageQuery): Promise<Page<LiveSessionDto>> {
    const rows = await this.prisma.liveSession.findMany({
      where: { hostId: userId, ...createdAtCursorWhere(page.cursor) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
      include: sessionInclude,
    });
    return toPage(rows, page.limit, createdAtCursorOf, (r) => this.dto(r));
  }

  /**
   * For profile and feed integration: which of these users are on air right
   * now, as `userId → sessionId`. One query. Callers apply their own block rules.
   */
  async activeSessionIdsFor(userIds: string[]): Promise<Map<string, string>> {
    if (userIds.length === 0) return new Map();
    const rows = await this.prisma.liveSession.findMany({ where: { hostId: { in: userIds }, status: { in: ON_AIR } }, select: { id: true, hostId: true } });
    return new Map(rows.map((r) => [r.hostId, r.id]));
  }

  /** The session a user is broadcasting now, if the caller may see it. */
  async activeFor(hostId: string, viewerId: string): Promise<LiveSessionDto | null> {
    const s = await this.prisma.liveSession.findFirst({ where: { hostId, status: { in: ON_AIR } }, include: sessionInclude });
    if (!s) return null;
    const problem = await this.viewProblem(s, viewerId);
    return problem === null || problem === 'subscribers_only' ? this.dto(s) : null;
  }

  async comments(sessionId: string, userId: string, page: PageQuery): Promise<Page<LiveCommentDto>> {
    const s = await this.viewable(sessionId, userId);
    const rows = await this.prisma.liveComment.findMany({
      where: { sessionId, hiddenAt: null, ...createdAtCursorWhere(page.cursor) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
    });
    const slice = rows.slice(0, page.limit);
    const dtos = await toCommentDtos(this.prisma, slice, s.hostId);
    const byId = new Map(dtos.map((d) => [d.id, d]));
    return toPage(rows, page.limit, createdAtCursorOf, (r) => byId.get(r.id)!);
  }

  /** People watching right now (host only). */
  async viewers(sessionId: string, userId: string, page: PageQuery): Promise<Page<{ user: UserSummaryDto; joinedAt: string; muted: boolean }>> {
    await this.loadAsHost(sessionId, userId);
    const cursor = page.cursor ? { sessionId_userId: { sessionId, userId: page.cursor } } : undefined;
    if (page.cursor && !/^[0-9a-f-]{36}$/i.test(page.cursor)) throw new BadRequestException('Invalid cursor');
    const rows = await this.prisma.liveViewer.findMany({
      where: { sessionId, leftAt: null, removedAt: null },
      orderBy: { userId: 'asc' },
      take: page.limit + 1,
      ...(cursor ? { cursor, skip: 1 } : {}),
      include: { user: { select: userSummarySelect } },
    });
    const more = rows.length > page.limit;
    const slice = more ? rows.slice(0, page.limit) : rows;
    return { items: slice.map((r) => ({ user: toUserSummary(r.user), joinedAt: r.joinedAt.toISOString(), muted: !!r.mutedAt })), nextCursor: more ? slice[slice.length - 1]!.userId : null };
  }

  /* ───────────── Host moderation ───────────── */

  async hideComment(sessionId: string, commentId: string, actorId: string, asStaff = false): Promise<void> {
    const s = asStaff ? await this.loadOrThrow(sessionId) : await this.loadAsHost(sessionId, actorId);
    const changed = await this.prisma.liveComment.updateMany({ where: { id: commentId, sessionId: s.id, hiddenAt: null }, data: { hiddenAt: new Date(), hiddenById: actorId } });
    if (changed.count === 0) {
      if (!(await this.prisma.liveComment.count({ where: { id: commentId, sessionId: s.id } }))) throw new NotFoundException('Comment not found');
      return;
    }
    this.realtime.emitToRoom(liveRoom(sessionId), 'live:comment:hidden', { sessionId, commentId });
  }

  private async moderationTarget(sessionId: string, hostId: string, targetId: string): Promise<SessionRow> {
    const s = await this.loadAsHost(sessionId, hostId);
    if (targetId === hostId) throw new BadRequestException('You cannot moderate yourself');
    if (!(await this.prisma.user.count({ where: { id: targetId } }))) throw new NotFoundException('User not found');
    return s;
  }

  async setMuted(sessionId: string, hostId: string, targetId: string, muted: boolean): Promise<void> {
    await this.moderationTarget(sessionId, hostId, targetId);
    const mutedAt = muted ? new Date() : null;
    await this.prisma.liveViewer.upsert({ where: { sessionId_userId: { sessionId, userId: targetId } }, create: { sessionId, userId: targetId, mutedAt, leftAt: new Date() }, update: { mutedAt } });
    this.realtime.emitToUser(targetId, 'live:muted', { sessionId, muted });
  }

  /** Removes a viewer for the rest of the session. They cannot rejoin. */
  async removeViewer(sessionId: string, hostId: string, targetId: string): Promise<void> {
    await this.moderationTarget(sessionId, hostId, targetId);
    const now = new Date();
    await this.prisma.liveViewer.upsert({ where: { sessionId_userId: { sessionId, userId: targetId } }, create: { sessionId, userId: targetId, removedAt: now, leftAt: now }, update: { removedAt: now, leftAt: now } });
    this.realtime.emitToUser(targetId, 'live:removed', { sessionId });
    this.realtime.removeUserFromRoom(liveRoom(sessionId), targetId);
    await this.redis.hdel(this.presenceKey(sessionId), targetId).catch(() => undefined);
    await this.syncViewerCount(sessionId);
  }

  /* ───────────── Realtime ───────────── */

  private presenceKey(sessionId: string): string {
    return `live:v:${sessionId}`;
  }

  /** Writes the present-viewer count to the session and tells the room. */
  private async syncViewerCount(sessionId: string): Promise<number> {
    const count = await this.redis.hlen(this.presenceKey(sessionId));
    await this.prisma.$executeRaw`
      UPDATE "live_sessions" SET "viewerCount" = ${count}, "peakViewers" = GREATEST("peakViewers", ${count})
      WHERE "id" = ${sessionId}::uuid AND "status" IN ('LIVE', 'INTERRUPTED')`;
    this.realtime.emitToRoom(liveRoom(sessionId), 'live:viewers', { sessionId, viewerCount: count });
    return count;
  }

  private rtProblem(problem: ViewProblem | 'not_live'): never {
    throw new RtError(problem);
  }

  private async rtJoin(ctx: RtContext, sessionId: string) {
    const s = await this.load(sessionId);
    if (!s) this.rtProblem('not_found');
    const data = ctx.socket.data as LiveSocketData;
    const room = liveRoom(sessionId);

    if (s.hostId === ctx.userId) {
      if (!OPEN.includes(s.status)) this.rtProblem('not_live');
      (data.liveHosting ??= new Set()).add(sessionId);
      await ctx.socket.join(room);
      return { session: this.dto(s), role: 'host', muted: false };
    }

    const problem = await this.viewProblem(s, ctx.userId);
    if (problem) this.rtProblem(problem);
    if (!ON_AIR.includes(s.status)) this.rtProblem('not_live');

    const watching = (data.liveWatching ??= new Set());
    let viewer = await this.prisma.liveViewer.findUnique({ where: { sessionId_userId: { sessionId, userId: ctx.userId } } });
    if (!viewer) {
      try {
        viewer = await this.prisma.$transaction(async (tx) => {
          const row = await tx.liveViewer.create({ data: { sessionId, userId: ctx.userId } });
          await tx.liveSession.update({ where: { id: sessionId }, data: { totalViewers: { increment: 1 } } });
          return row;
        });
      } catch (e) {
        if ((e as { code?: string }).code !== 'P2002') throw e;
        viewer = await this.prisma.liveViewer.findUniqueOrThrow({ where: { sessionId_userId: { sessionId, userId: ctx.userId } } });
      }
    } else if (viewer.leftAt) {
      await this.prisma.liveViewer.update({ where: { sessionId_userId: { sessionId, userId: ctx.userId } }, data: { leftAt: null } });
    }

    if (!watching.has(sessionId)) {
      watching.add(sessionId);
      await ctx.socket.join(room);
      await this.redis.hincrby(this.presenceKey(sessionId), ctx.userId, 1);
      await this.redis.expire(this.presenceKey(sessionId), 12 * 3600);
    }
    const viewerCount = await this.syncViewerCount(sessionId);
    return { session: { ...this.dto(s), viewerCount, peakViewers: Math.max(s.peakViewers, viewerCount) }, role: 'viewer', muted: !!viewer.mutedAt };
  }

  private async dropPresence(sessionId: string, userId: string): Promise<void> {
    const left = await this.redis.hincrby(this.presenceKey(sessionId), userId, -1);
    if (left <= 0) {
      await this.redis.hdel(this.presenceKey(sessionId), userId);
      await this.prisma.liveViewer.updateMany({ where: { sessionId, userId, leftAt: null }, data: { leftAt: new Date() } });
    }
    await this.syncViewerCount(sessionId);
  }

  private async rtLeave(ctx: RtContext, sessionId: string) {
    const data = ctx.socket.data as LiveSocketData;
    await ctx.socket.leave(liveRoom(sessionId));
    data.liveHosting?.delete(sessionId);
    if (data.liveWatching?.delete(sessionId)) await this.dropPresence(sessionId, ctx.userId);
    return {};
  }

  private async onSocketGone(ctx: RtContext): Promise<void> {
    const data = ctx.socket.data as LiveSocketData;
    for (const sessionId of data.liveWatching ?? []) await this.dropPresence(sessionId, ctx.userId).catch(() => undefined);
    data.liveWatching?.clear();
    // A host's socket going away is not the end of the stream: the heartbeat watchdog decides.
    data.liveHosting?.clear();
  }

  /** Stores a comment and sends it to the room. Used by sockets. */
  private async rtComment(ctx: RtContext, p: { sessionId: string; text: string; replyToId?: string }) {
    const s = await this.load(p.sessionId);
    if (!s) this.rtProblem('not_found');
    if (!ON_AIR.includes(s.status)) this.rtProblem('not_live');
    const isHost = s.hostId === ctx.userId;
    if (!isHost) {
      if (!s.commentsEnabled) throw new RtError('comments_disabled');
      if (s.host.status !== 'ACTIVE' || (await this.access.isBlockedEitherWay(ctx.userId, s.hostId))) this.rtProblem('not_found');
      const viewer = await this.prisma.liveViewer.findUnique({ where: { sessionId_userId: { sessionId: s.id, userId: ctx.userId } } });
      if (!viewer) throw new RtError('not_joined');
      if (viewer.removedAt) this.rtProblem('removed');
      if (viewer.mutedAt) throw new RtError('muted');
      if (s.subscribersOnly && !(await this.isActiveSubscriber(ctx.userId, s.hostId))) this.rtProblem('subscribers_only');
      if (this.commentIntervalMs > 0 && (await this.redis.set(`live:c:${s.id}:${ctx.userId}`, '1', 'PX', this.commentIntervalMs, 'NX')) === null) throw new RtError('rate_limited');
    }
    if (p.replyToId && !(await this.prisma.liveComment.count({ where: { id: p.replyToId, sessionId: s.id } }))) throw new RtError('invalid_payload');
    const row = await this.prisma.liveComment.create({ data: { sessionId: s.id, userId: ctx.userId, text: p.text, replyToId: p.replyToId ?? null } });
    const comment = await this.broadcastComment(row, s.hostId);
    return { comment };
  }

  /** Sends a stored comment to everyone in the session. */
  async broadcastComment(row: LiveComment, hostId: string): Promise<LiveCommentDto> {
    const [dto] = await toCommentDtos(this.prisma, [row], hostId);
    this.realtime.emitToRoom(liveRoom(row.sessionId), 'live:comment', dto);
    return dto!;
  }

  private async rtLike(ctx: RtContext, sessionId: string, reaction: string) {
    const data = ctx.socket.data as LiveSocketData;
    if (!data.liveWatching?.has(sessionId) && !data.liveHosting?.has(sessionId)) throw new RtError('not_joined');
    const bucket = `live:l:${sessionId}:${ctx.userId}:${Math.floor(Date.now() / 1000)}`;
    const n = await this.redis.incr(bucket);
    if (n === 1) await this.redis.expire(bucket, 2);
    if (n > this.likesPerSecond) throw new RtError('rate_limited');
    const rows = await this.prisma.$queryRaw<{ likeCount: number }[]>`
      UPDATE "live_sessions" SET "likeCount" = "likeCount" + 1
      WHERE "id" = ${sessionId}::uuid AND "status" IN ('LIVE', 'INTERRUPTED') RETURNING "likeCount"`;
    if (!rows[0]) this.rtProblem('not_live');
    this.realtime.emitToRoom(liveRoom(sessionId), 'live:like', { sessionId, likeCount: rows[0].likeCount, reaction, userId: ctx.userId });
    return { likeCount: rows[0].likeCount };
  }
}
