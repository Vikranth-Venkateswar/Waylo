import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AccessService } from '../../common/access/access.service.js';
import { decodeCursor, type Page, toPage } from '../../common/http/pagination.js';
import { apiToEnum } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { type ActivityStatus, type ActivityType, Prisma, type Visibility } from '../../generated/prisma/client.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { type ActivityDto, activityMediaSelect, type ActivityRow, activitySelect, toActivityDetailDto, toActivityListDto } from './activities.dto.js';
import { ActivityQueue } from './activities.queue.js';
import type { CreateActivityInput, FeedQuery, FinishInput, ListActivitiesQuery, PointInput, TransitionInput, UpdateActivityInput } from './activities.schemas.js';
import { ActivityProcessingService } from './processing.service.js';

/** Samples for a finished activity are still accepted for this long (offline devices syncing late). */
export const LATE_UPLOAD_GRACE_MS = 7 * 86_400_000;

const DEFAULT_TITLE: Record<ActivityType, string> = {
  MOTORCYCLE: 'Motorcycle ride',
  CAR: 'Drive',
  CYCLING: 'Cycle ride',
  RUNNING: 'Run',
  WALKING: 'Walk',
  HIKING: 'Hike',
};

const IN_PROGRESS: ActivityStatus[] = ['RECORDING', 'PAUSED'];

/** Allowed lifecycle moves. Anything else answers 409. */
const TRANSITIONS: Record<'ready' | 'start' | 'pause' | 'resume' | 'finish' | 'discard', { from: ActivityStatus[]; to: ActivityStatus }> = {
  ready: { from: ['DRAFT'], to: 'READY' },
  start: { from: ['READY'], to: 'RECORDING' },
  pause: { from: ['RECORDING'], to: 'PAUSED' },
  resume: { from: ['PAUSED'], to: 'RECORDING' },
  finish: { from: ['RECORDING', 'PAUSED'], to: 'COMPLETED' },
  discard: { from: ['DRAFT', 'READY', 'RECORDING', 'PAUSED'], to: 'DISCARDED' },
};
export type TransitionName = keyof typeof TRANSITIONS;

export interface PointsResult {
  /** Samples in this request. */
  received: number;
  /** Samples stored by this request. */
  inserted: number;
  /** Samples the server already had (safe retries). */
  duplicates: number;
  /** Highest sequence number the server holds for the activity. */
  lastSeq: number;
  status: string;
  /** True when the activity was already finished and its results were rebuilt with these samples. */
  reprocessed: boolean;
}

@Injectable()
export class ActivitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly processing: ActivityProcessingService,
    private readonly queue: ActivityQueue,
    private readonly notifications: NotificationsService,
  ) {}

  /* ───────────── loading and access ───────────── */

  private async row(id: string): Promise<ActivityRow> {
    const a = await this.prisma.activity.findFirst({ where: { id, deletedAt: null }, select: activitySelect });
    if (!a) throw new NotFoundException('Activity not found');
    return a;
  }

  /** The activity when the caller owns it; 404 otherwise (existence is not revealed). */
  async owned(id: string, userId: string): Promise<ActivityRow> {
    const a = await this.row(id);
    if (a.userId !== userId) throw new NotFoundException('Activity not found');
    return a;
  }

  /** The activity when the viewer may see it. Other people only ever see completed activities. */
  private async visible(id: string, viewerId: string): Promise<ActivityRow> {
    const a = await this.row(id);
    if (a.userId === viewerId) return a;
    if (a.status !== 'COMPLETED' || !(await this.access.canView(viewerId, a.user, a.visibility))) throw new NotFoundException('Activity not found');
    return a;
  }

  private async detail(a: ActivityRow, viewerId: string): Promise<ActivityDto> {
    const [track, stops, segments, splits, media, like, privacy] = await Promise.all([
      this.prisma.activityTrack.findUnique({ where: { activityId: a.id } }),
      this.prisma.activityStop.findMany({ where: { activityId: a.id } }),
      this.prisma.activitySegment.findMany({ where: { activityId: a.id } }),
      this.prisma.activitySplit.findMany({ where: { activityId: a.id } }),
      this.prisma.activityMedia.findMany({ where: { activityId: a.id }, select: activityMediaSelect }),
      this.prisma.activityLike.findUnique({ where: { activityId_userId: { activityId: a.id, userId: viewerId } }, select: { userId: true } }),
      this.processing.privacyFor(a.userId),
    ]);
    return toActivityDetailDto(a, viewerId, { track, stops, segments, splits, media, liked: like !== null, privacy });
  }

  /* ───────────── lifecycle ───────────── */

  async create(userId: string, input: CreateActivityInput): Promise<{ activity: ActivityDto; created: boolean }> {
    if (input.clientId) {
      const existing = await this.prisma.activity.findUnique({ where: { userId_clientId: { userId, clientId: input.clientId } }, select: activitySelect });
      if (existing) return { activity: await this.detail(existing, userId), created: false };
    }
    if (input.groupId) {
      const member = await this.prisma.groupMember.findUnique({ where: { groupId_userId: { groupId: input.groupId, userId } }, select: { status: true } });
      if (member?.status !== 'JOINED') throw new ForbiddenException({ statusCode: 403, message: 'You are not a member of this group', error: 'Forbidden', code: 'not_group_member' });
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { defaultActivityVisibility: true } });
    const type = apiToEnum<ActivityType>(input.type);
    let id: string;
    try {
      const created = await this.prisma.activity.create({
        data: {
          userId,
          clientId: input.clientId ?? null,
          type,
          status: input.draft ? 'DRAFT' : 'READY',
          source: input.source === 'simulated' ? 'SIMULATED' : 'DEVICE',
          title: input.title || DEFAULT_TITLE[type],
          description: input.description || null,
          visibility: input.visibility ? apiToEnum<Visibility>(input.visibility) : (user?.defaultActivityVisibility ?? 'FOLLOWERS'),
          groupId: input.groupId ?? null,
          destinationName: input.destination?.name ?? null,
          destinationLat: input.destination?.latitude ?? null,
          destinationLng: input.destination?.longitude ?? null,
        },
        select: { id: true },
      });
      id = created.id;
    } catch (e) {
      // Two identical "create" calls raced: the unique (userId, clientId) index kept one. Return it.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && input.clientId) {
        const existing = await this.prisma.activity.findUnique({ where: { userId_clientId: { userId, clientId: input.clientId } }, select: activitySelect });
        if (existing) return { activity: await this.detail(existing, userId), created: false };
      }
      throw e;
    }
    if (input.groupId) await this.prisma.groupMember.updateMany({ where: { groupId: input.groupId, userId, status: 'JOINED' }, data: { activityId: id } });
    return { activity: await this.detail(await this.row(id), userId), created: true };
  }

  private conflict(action: TransitionName, status: ActivityStatus): ConflictException {
    return new ConflictException({ statusCode: 409, message: `Cannot ${action} an activity that is ${status.toLowerCase()}`, error: 'Conflict', code: 'invalid_transition', status: status.toLowerCase() });
  }

  private discarded(): ConflictException {
    return new ConflictException({ statusCode: 409, message: 'This activity was discarded', error: 'Conflict', code: 'invalid_transition', status: 'discarded' });
  }

  /**
   * Moves the activity through its state machine. Repeating a call that has
   * already taken effect answers 200 with the current state (devices retry).
   */
  async transition(userId: string, id: string, action: Exclude<TransitionName, 'finish'>, input?: TransitionInput): Promise<ActivityDto> {
    const a = await this.owned(id, userId);
    const rule = TRANSITIONS[action];
    if (a.status === rule.to) return this.detail(a, userId);
    if (!rule.from.includes(a.status)) throw this.conflict(action, a.status);
    const at = input?.at ?? new Date();

    if (action === 'start') {
      const other = await this.prisma.activity.findFirst({ where: { userId, status: { in: IN_PROGRESS }, deletedAt: null, id: { not: id } }, select: { id: true } });
      if (other) throw new ConflictException({ statusCode: 409, message: 'Another activity is already being recorded', error: 'Conflict', code: 'activity_in_progress', activityId: other.id });
    }
    // The status in the WHERE makes two racing calls safe: only one of them changes the row.
    const changed = await this.prisma.activity.updateMany({
      where: { id, status: { in: rule.from } },
      data: { status: rule.to, ...(action === 'start' ? { startedAt: at } : {}), ...(action === 'discard' ? { endedAt: a.startedAt ? at : null } : {}) },
    });
    const fresh = await this.row(id);
    if (changed.count === 0 && fresh.status !== rule.to) throw this.conflict(action, fresh.status);
    return this.detail(fresh, userId);
  }

  /** Completes the activity and derives everything from the uploaded samples. */
  async finish(userId: string, id: string, input?: FinishInput): Promise<ActivityDto> {
    const a = await this.owned(id, userId);
    if (a.status === 'COMPLETED') return this.detail(a, userId);
    if (!TRANSITIONS.finish.from.includes(a.status)) throw this.conflict('finish', a.status);

    // End time: what the device says; otherwise the last sample it sent; otherwise now.
    let endedAt = input?.at;
    if (!endedAt) {
      const last = await this.prisma.activityPoint.aggregate({ where: { activityId: id }, _max: { recordedAt: true } });
      const now = new Date();
      endedAt = last._max.recordedAt && last._max.recordedAt < now ? last._max.recordedAt : now;
    }
    const changed = await this.prisma.activity.updateMany({
      where: { id, status: { in: TRANSITIONS.finish.from } },
      data: {
        status: 'COMPLETED',
        endedAt,
        ...(input?.title ? { title: input.title } : {}),
        ...(input?.description !== undefined ? { description: input.description || null } : {}),
        ...(input?.visibility ? { visibility: apiToEnum<Visibility>(input.visibility) } : {}),
      },
    });
    if (changed.count === 0) return this.detail(await this.row(id), userId); // a concurrent finish won

    await this.processing.process(id, { completedNow: true });
    const done = await this.row(id);
    await this.notifications.notify({
      userId,
      type: 'ACTIVITY_COMPLETE',
      text: `Your ${DEFAULT_TITLE[done.type].toLowerCase()} is saved: ${(done.distanceM / 1000).toFixed(1)} km`,
      target: { kind: 'activity', id },
    });
    await this.queue.enqueueEnhance(id);
    return this.detail(await this.row(id), userId);
  }

  async reprocess(userId: string, id: string): Promise<ActivityDto> {
    const a = await this.owned(id, userId);
    if (a.status !== 'COMPLETED') throw new ConflictException({ statusCode: 409, message: 'Only a completed activity can be reprocessed', error: 'Conflict', code: 'invalid_transition', status: a.status.toLowerCase() });
    await this.processing.process(id);
    await this.queue.enqueueEnhance(id);
    return this.detail(await this.row(id), userId);
  }

  async update(userId: string, id: string, input: UpdateActivityInput): Promise<ActivityDto> {
    const a = await this.owned(id, userId);
    if (a.status === 'DISCARDED') throw this.discarded();
    const type = input.type ? apiToEnum<ActivityType>(input.type) : undefined;
    const typeChanged = type !== undefined && type !== a.type;
    await this.prisma.activity.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description || null } : {}),
        ...(input.visibility ? { visibility: apiToEnum<Visibility>(input.visibility) } : {}),
        ...(typeChanged ? { type } : {}),
        ...(input.destination !== undefined
          ? {
              destinationName: input.destination?.name ?? null,
              destinationLat: input.destination?.latitude ?? null,
              destinationLng: input.destination?.longitude ?? null,
            }
          : {}),
      },
    });
    // Thresholds depend on the type, so a finished activity is derived again.
    if (typeChanged && a.status === 'COMPLETED') {
      await this.processing.process(id);
      await this.processing.releaseRecords(userId, id, [a.type]);
      await this.queue.enqueueEnhance(id);
    }
    return this.detail(await this.row(id), userId);
  }

  /** Soft delete. The activity disappears everywhere; its samples are purged later by retention. */
  async remove(userId: string, id: string): Promise<void> {
    const a = await this.owned(id, userId);
    await this.prisma.activity.update({ where: { id }, data: { deletedAt: new Date(), ...(IN_PROGRESS.includes(a.status) ? { status: 'DISCARDED' as const } : {}) } });
    await this.prisma.groupMember.updateMany({ where: { activityId: id }, data: { activityId: null } });
    await this.processing.releaseRecords(userId, id, []);
  }

  /* ───────────── sample upload ───────────── */

  async addPoints(userId: string, id: string, points: PointInput[]): Promise<PointsResult> {
    const a = await this.owned(id, userId);
    const late = a.status === 'COMPLETED';
    if (late) {
      const anchor = Math.max(a.endedAt?.getTime() ?? 0, a.createdAt.getTime());
      if (Date.now() > anchor + LATE_UPLOAD_GRACE_MS) throw new ConflictException({ statusCode: 409, message: 'This activity no longer accepts samples', error: 'Conflict', code: 'upload_window_closed', status: 'completed' });
    } else if (!IN_PROGRESS.includes(a.status)) {
      throw new ConflictException({ statusCode: 409, message: `Samples are not accepted while the activity is ${a.status.toLowerCase()}`, error: 'Conflict', code: 'not_recording', status: a.status.toLowerCase() });
    }

    // One row per sequence number, even when the device repeats one inside a batch.
    const bySeq = new Map<number, PointInput>();
    for (const p of points) if (!bySeq.has(p.seq)) bySeq.set(p.seq, p);
    const rows = [...bySeq.values()];
    let maxSeq = -1;
    for (const p of rows) if (p.seq > maxSeq) maxSeq = p.seq;

    // A single multi-row INSERT ... ON CONFLICT (activityId, seq) DO NOTHING.
    const { count: inserted } = await this.prisma.activityPoint.createMany({
      skipDuplicates: true,
      data: rows.map((p) => ({
        activityId: id,
        seq: p.seq,
        recordedAt: new Date(p.t),
        lat: p.lat,
        lng: p.lng,
        altitudeM: p.alt ?? null,
        speedMps: p.speed ?? null,
        headingDeg: p.heading ?? null,
        accuracyM: p.acc ?? null,
        altitudeAccuracyM: p.altAcc ?? null,
        cadenceRpm: p.cadence ?? null,
        powerW: p.power ?? null,
        heartRateBpm: p.hr ?? null,
        paused: p.paused ?? false,
      })),
    });
    const [counter] = await this.prisma.$queryRaw<{ lastClientSeq: number }[]>`
      UPDATE "activities" SET "pointCount" = "pointCount" + ${inserted}, "lastClientSeq" = GREATEST("lastClientSeq", ${maxSeq}), "updatedAt" = now()
      WHERE "id" = ${id}::uuid RETURNING "lastClientSeq"`;

    let reprocessed = false;
    // The row may have been finished while this request was in flight: derive again either way.
    const now = await this.prisma.activity.findUnique({ where: { id }, select: { status: true } });
    if (inserted > 0 && now?.status === 'COMPLETED') {
      await this.processing.process(id);
      await this.queue.enqueueEnhance(id);
      reprocessed = true;
    }
    return { received: points.length, inserted, duplicates: points.length - inserted, lastSeq: counter?.lastClientSeq ?? maxSeq, status: (now?.status ?? a.status).toLowerCase(), reprocessed };
  }

  /* ───────────── reads ───────────── */

  async get(viewerId: string, id: string): Promise<ActivityDto> {
    return this.detail(await this.visible(id, viewerId), viewerId);
  }

  /** The caller's activity that is being recorded right now, if any (app restart recovery). */
  async active(userId: string): Promise<{ activity: ActivityDto | null }> {
    const a = await this.prisma.activity.findFirst({ where: { userId, status: { in: IN_PROGRESS }, deletedAt: null }, orderBy: { startedAt: 'desc' }, select: activitySelect });
    return { activity: a ? await this.detail(a, userId) : null };
  }

  /** Everything a journey replay needs, already privacy-trimmed for other viewers. */
  async replay(viewerId: string, id: string) {
    const d = await this.detail(await this.visible(id, viewerId), viewerId);
    const lats = d.route.map((p) => p.latitude);
    const lngs = d.route.map((p) => p.longitude);
    return {
      id: d.id,
      type: d.type,
      title: d.title,
      user: d.user,
      startedAt: d.startedAt,
      endedAt: d.endedAt,
      durationSec: d.timeOffsetsSec.length ? d.timeOffsetsSec[d.timeOffsetsSec.length - 1]! - d.timeOffsetsSec[0]! : 0,
      route: d.route,
      timeOffsetsSec: d.timeOffsetsSec,
      speedsKmh: d.speed,
      elevationsM: d.elevation,
      distancesM: d.distancesM,
      bounds: d.route.length ? { minLat: Math.min(...lats), maxLat: Math.max(...lats), minLng: Math.min(...lngs), maxLng: Math.max(...lngs) } : null,
      stops: d.stops.filter((s) => s.status !== 'ignored').map((s) => ({ id: s.id, name: s.name, category: s.category, coord: s.coord, routeIndex: s.routeIndex, arrivedAt: s.arrivedAt, durationSec: s.durationSec })),
      media: d.media,
      simulated: d.simulated,
      roadSnapped: d.roadSnapped,
    };
  }

  private async page(rows: ActivityRow[], limit: number, viewerId: string, cursorOf: (r: ActivityRow) => Record<string, unknown>): Promise<Page<ActivityDto>> {
    const liked = new Set((await this.prisma.activityLike.findMany({ where: { userId: viewerId, activityId: { in: rows.map((r) => r.id) } }, select: { activityId: true } })).map((l) => l.activityId));
    return toPage(rows, limit, cursorOf, (r) => toActivityListDto(r, viewerId, liked.has(r.id)));
  }

  /** A user's activities, newest first. The owner may filter by any status; others see completed, visible ones. */
  async listByUser(viewerId: string, targetId: string, query: ListActivitiesQuery): Promise<Page<ActivityDto>> {
    const isOwner = viewerId === targetId;
    if (!isOwner) {
      const target = await this.prisma.user.findUnique({ where: { id: targetId }, select: { id: true, isPrivate: true, status: true } });
      if (!target || target.status !== 'ACTIVE' || (await this.access.isBlockedEitherWay(viewerId, targetId))) throw new NotFoundException('User not found');
    }
    const status = isOwner && query.status ? apiToEnum<ActivityStatus>(query.status) : 'COMPLETED';
    const where: Prisma.ActivityWhereInput = {
      AND: [
        { userId: targetId, deletedAt: null, status, ...(query.type ? { type: apiToEnum<ActivityType>(query.type) } : {}) },
        isOwner ? {} : ((await this.access.visibleContentWhere(viewerId, 'userId', 'user')) as Prisma.ActivityWhereInput),
        this.startedCursor(query.cursor),
      ],
    };
    const rows = await this.prisma.activity.findMany({ where, orderBy: [{ startedAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }], take: query.limit + 1, select: activitySelect });
    return this.page(rows, query.limit, viewerId, (r) => ({ t: r.startedAt?.toISOString() ?? null, id: r.id }));
  }

  /** Keyset on (startedAt desc nulls last, id desc). */
  private startedCursor(cursor: string | undefined): Prisma.ActivityWhereInput {
    const c = decodeCursor<{ t: string | null; id: string }>(cursor);
    if (!c) return {};
    if (typeof c.id !== 'string') throw new BadRequestException('Invalid cursor');
    if (c.t === null) return { startedAt: null, id: { lt: c.id } };
    const t = new Date(c.t);
    if (Number.isNaN(t.getTime())) throw new BadRequestException('Invalid cursor');
    return { OR: [{ startedAt: { lt: t } }, { startedAt: t, id: { lt: c.id } }, { startedAt: null }] };
  }

  /** Completed activities the viewer may see, newest first. */
  async feed(viewerId: string, query: FeedQuery): Promise<Page<ActivityDto>> {
    const scope: Prisma.ActivityWhereInput = query.scope === 'following' ? { userId: { in: [viewerId, ...(await this.access.followingIds(viewerId))] } } : {};
    const where: Prisma.ActivityWhereInput = {
      AND: [
        { deletedAt: null, status: 'COMPLETED', startedAt: { not: null }, ...(query.type ? { type: apiToEnum<ActivityType>(query.type) } : {}) },
        scope,
        (await this.access.visibleContentWhere(viewerId, 'userId', 'user')) as Prisma.ActivityWhereInput,
        this.startedCursor(query.cursor),
      ],
    };
    const rows = await this.prisma.activity.findMany({ where, orderBy: [{ startedAt: 'desc' }, { id: 'desc' }], take: query.limit + 1, select: activitySelect });
    return this.page(rows, query.limit, viewerId, (r) => ({ t: r.startedAt?.toISOString() ?? null, id: r.id }));
  }

  /* ───────────── likes ───────────── */

  async like(viewerId: string, id: string): Promise<{ liked: boolean; likeCount: number }> {
    const a = await this.visible(id, viewerId);
    if (a.status !== 'COMPLETED') throw new ConflictException('Only a completed activity can be liked');
    const likeCount = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.activityLike.createMany({ data: [{ activityId: id, userId: viewerId }], skipDuplicates: true });
      if (count === 0) return a.likeCount;
      return (await tx.activity.update({ where: { id }, data: { likeCount: { increment: 1 } }, select: { likeCount: true } })).likeCount;
    });
    await this.notifications.notify({ userId: a.userId, type: 'LIKE', actorId: viewerId, text: 'liked your activity', target: { kind: 'activity', id }, dedupe: true });
    return { liked: true, likeCount };
  }

  async unlike(viewerId: string, id: string): Promise<{ liked: boolean; likeCount: number }> {
    const a = await this.visible(id, viewerId);
    const likeCount = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.activityLike.deleteMany({ where: { activityId: id, userId: viewerId } });
      if (count === 0) return a.likeCount;
      return (await tx.activity.update({ where: { id }, data: { likeCount: { decrement: 1 } }, select: { likeCount: true } })).likeCount;
    });
    await this.notifications.retract({ userId: a.userId, type: 'LIKE', actorId: viewerId, target: { kind: 'activity', id } });
    return { liked: false, likeCount };
  }

  /* ───────────── media ───────────── */

  async attachMedia(userId: string, id: string, input: { mediaId: string; latitude?: number; longitude?: number }): Promise<ActivityDto> {
    const a = await this.owned(id, userId);
    if (a.status === 'DISCARDED') throw this.discarded();
    const media = await this.prisma.media.findUnique({ where: { id: input.mediaId }, select: { ownerId: true, status: true, deletedAt: true } });
    // Someone else's media answers exactly like a missing one.
    if (!media || media.ownerId !== userId || media.deletedAt || media.status === 'DELETED' || media.status === 'FAILED') throw new NotFoundException('Media not found');
    const count = await this.prisma.activityMedia.count({ where: { activityId: id } });
    if (count >= 30) throw new BadRequestException('An activity can hold at most 30 photos and videos');
    await this.prisma.activityMedia.upsert({
      where: { activityId_mediaId: { activityId: id, mediaId: input.mediaId } },
      create: { activityId: id, mediaId: input.mediaId, position: count, lat: input.latitude ?? null, lng: input.longitude ?? null },
      update: { lat: input.latitude ?? null, lng: input.longitude ?? null },
    });
    return this.detail(a, userId);
  }

  async detachMedia(userId: string, id: string, mediaId: string): Promise<void> {
    await this.owned(id, userId);
    await this.prisma.activityMedia.deleteMany({ where: { activityId: id, mediaId } });
  }
}
