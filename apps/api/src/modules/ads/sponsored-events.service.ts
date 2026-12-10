import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { type MediaDto, mediaSelect, mediaUrl, toMediaDto, toUserSummary, type UserSummaryDto, userSummarySelect } from '../../common/dto/shared.js';
import { decodeCursor, encodeCursor, type Page } from '../../common/http/pagination.js';
import { apiToEnum, enumToApi } from '../../common/http/schemas.js';
import { previewPath } from '../../common/dto/previews.js';
import type { LatLng } from '../../common/geo/geo.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { ActivityType, ChallengeGoalType, Prisma, SponsoredEventKind } from '../../generated/prisma/client.js';
import type { SponsoredEventsQuery } from './ads.schemas.js';

export const eventSelect = {
  id: true,
  kind: true,
  title: true,
  description: true,
  activityType: true,
  startsAt: true,
  endsAt: true,
  locationName: true,
  lat: true,
  lng: true,
  routePolyline: true,
  goalType: true,
  goalValue: true,
  participantCount: true,
  published: true,
  cover: { select: mediaSelect },
  campaign: { select: { status: true, sponsor: { select: { name: true, website: true, status: true, logo: { select: mediaSelect } } } } },
} satisfies Prisma.SponsoredEventSelect;
type EventRow = Prisma.SponsoredEventGetPayload<{ select: typeof eventSelect }>;

export interface SponsoredEventDto {
  id: string;
  kind: string;
  sponsored: true;
  label: 'Sponsored';
  sponsor: { name: string; logoUri?: string; website?: string };
  title: string;
  description: string;
  activityType?: string;
  startsAt: string;
  endsAt: string;
  state: 'upcoming' | 'active' | 'ended';
  locationName?: string;
  coord?: LatLng;
  routePreview: LatLng[];
  goal?: { type: string; value: number; unit: string };
  cover?: MediaDto;
  participantCount: number;
  /** Present for a signed-in caller. */
  me?: { joined: boolean; progress: number; completed: boolean };
}

export interface LeaderboardEntryDto {
  rank: number;
  user: UserSummaryDto;
  progress: number;
  completed: boolean;
}

const GOAL_UNITS: Record<ChallengeGoalType, string> = { NONE: '', DISTANCE_KM: 'km', ACTIVITY_COUNT: 'activities', MOVING_HOURS: 'hours', ELEVATION_M: 'm' };

/** Events visible to users: published, sponsor and campaign not paused/ended by an admin. */
const visibleWhere = { published: true, campaign: { status: { in: ['ACTIVE', 'SCHEDULED'] }, sponsor: { status: 'ACTIVE' } } } satisfies Prisma.SponsoredEventWhereInput;

/** Payload of the `activity.completed` event emitted by the activities module. */
export interface ActivityCompletedEvent {
  activityId: string;
  userId: string;
  type: ActivityType;
  distanceM: number;
  movingSec: number;
  elevationGainM: number | null;
  startedAt: Date | string;
  endedAt: Date | string;
  groupId?: string | null;
}

@Injectable()
export class SponsoredEventsService {
  private readonly logger = new Logger(SponsoredEventsService.name);

  constructor(private readonly prisma: PrismaService) {}

  toDto(e: EventRow, mine?: { progress: number; completedAt: Date | null } | null, signedIn = false): SponsoredEventDto {
    const now = Date.now();
    const logo = e.campaign.sponsor.logo;
    return {
      id: e.id,
      kind: enumToApi(e.kind),
      sponsored: true,
      label: 'Sponsored',
      sponsor: {
        name: e.campaign.sponsor.name,
        logoUri: logo && logo.status !== 'DELETED' ? (logo.thumbnailKey ? mediaUrl(logo.thumbnailKey) : toMediaDto(logo).uri) : undefined,
        website: e.campaign.sponsor.website ?? undefined,
      },
      title: e.title,
      description: e.description,
      activityType: e.activityType ? enumToApi(e.activityType) : undefined,
      startsAt: e.startsAt.toISOString(),
      endsAt: e.endsAt.toISOString(),
      state: now < e.startsAt.getTime() ? 'upcoming' : now > e.endsAt.getTime() ? 'ended' : 'active',
      locationName: e.locationName ?? undefined,
      coord: e.lat !== null && e.lng !== null ? { latitude: e.lat, longitude: e.lng } : undefined,
      routePreview: previewPath(e.routePolyline),
      goal: e.goalType !== 'NONE' && e.goalValue ? { type: enumToApi(e.goalType), value: e.goalValue, unit: GOAL_UNITS[e.goalType] } : undefined,
      cover: e.cover && e.cover.status !== 'DELETED' ? toMediaDto(e.cover) : undefined,
      participantCount: e.participantCount,
      me: signedIn ? { joined: !!mine, progress: round2(mine?.progress ?? 0), completed: !!mine?.completedAt } : undefined,
    };
  }

  async list(viewerId: string | null, q: SponsoredEventsQuery): Promise<Page<SponsoredEventDto>> {
    const now = new Date();
    const cursor = decodeCursor<{ t: string; id: string }>(q.cursor);
    const where: Prisma.SponsoredEventWhereInput = {
      ...visibleWhere,
      endsAt: { gte: now },
      ...(q.when === 'active' ? { startsAt: { lte: now } } : q.when === 'upcoming' ? { startsAt: { gt: now } } : {}),
      ...(q.kind ? { kind: apiToEnum<SponsoredEventKind>(q.kind) } : {}),
      ...(q.activityType ? { OR: [{ activityType: apiToEnum<ActivityType>(q.activityType) }, { activityType: null }] } : {}),
      ...(cursor ? { AND: [{ OR: [{ startsAt: { gt: new Date(cursor.t) } }, { startsAt: new Date(cursor.t), id: { gt: cursor.id } }] }] } : {}),
    };
    const rows = await this.prisma.sponsoredEvent.findMany({ where, select: eventSelect, orderBy: [{ startsAt: 'asc' }, { id: 'asc' }], take: q.limit + 1 });
    const hasMore = rows.length > q.limit;
    const slice = hasMore ? rows.slice(0, q.limit) : rows;
    const mine = await this.participations(viewerId, slice.map((r) => r.id));
    const last = slice[slice.length - 1];
    return {
      items: slice.map((r) => this.toDto(r, mine.get(r.id), viewerId !== null)),
      nextCursor: hasMore && last ? encodeCursor({ t: last.startsAt.toISOString(), id: last.id }) : null,
    };
  }

  async get(viewerId: string | null, id: string): Promise<SponsoredEventDto> {
    const row = await this.prisma.sponsoredEvent.findFirst({ where: { id, ...visibleWhere }, select: eventSelect });
    if (!row) throw new NotFoundException('Event not found');
    const mine = await this.participations(viewerId, [id]);
    return this.toDto(row, mine.get(id), viewerId !== null);
  }

  async join(userId: string, id: string): Promise<SponsoredEventDto> {
    const event = await this.prisma.sponsoredEvent.findFirst({ where: { id, ...visibleWhere }, select: { id: true, endsAt: true } });
    if (!event) throw new NotFoundException('Event not found');
    if (event.endsAt < new Date()) throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'event_ended', message: 'This event has ended' });
    await this.prisma.$transaction(async (tx) => {
      const created = await tx.sponsoredEventParticipant.createMany({ data: [{ eventId: id, userId }], skipDuplicates: true });
      if (created.count === 1) await tx.sponsoredEvent.update({ where: { id }, data: { participantCount: { increment: 1 } } });
    });
    await this.recompute(userId, id); // activities already completed inside the window count from the start
    return this.get(userId, id);
  }

  async leave(userId: string, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const removed = await tx.sponsoredEventParticipant.deleteMany({ where: { eventId: id, userId } });
      if (removed.count === 1) await tx.sponsoredEvent.update({ where: { id }, data: { participantCount: { decrement: 1 } } });
    });
  }

  /** Top participants. Only names and progress totals: never routes or locations. */
  async leaderboard(id: string, limit: number): Promise<{ items: LeaderboardEntryDto[] }> {
    const event = await this.prisma.sponsoredEvent.findFirst({ where: { id, ...visibleWhere }, select: { id: true } });
    if (!event) throw new NotFoundException('Event not found');
    const rows = await this.prisma.sponsoredEventParticipant.findMany({
      where: { eventId: id, user: { status: 'ACTIVE' } },
      orderBy: [{ progress: 'desc' }, { joinedAt: 'asc' }],
      take: limit,
      select: { progress: true, completedAt: true, user: { select: userSummarySelect } },
    });
    return { items: rows.map((r, i) => ({ rank: i + 1, user: toUserSummary(r.user), progress: round2(r.progress), completed: r.completedAt !== null })) };
  }

  /** A finished activity may advance every challenge its owner has joined. Never throws into the emitter. */
  @OnEvent('activity.completed')
  async onActivityCompleted(event: ActivityCompletedEvent): Promise<void> {
    try {
      const ended = new Date(event.endedAt);
      const joined = await this.prisma.sponsoredEventParticipant.findMany({
        where: {
          userId: event.userId,
          event: { goalType: { not: 'NONE' }, startsAt: { lte: ended }, endsAt: { gte: new Date(event.startedAt) }, OR: [{ activityType: null }, { activityType: event.type }] },
        },
        select: { eventId: true },
      });
      for (const j of joined) await this.recompute(event.userId, j.eventId);
    } catch (e) {
      this.logger.warn(`challenge progress update failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /**
   * Recalculates one participant's progress from their completed activities
   * inside the event window. Recomputing (rather than adding the new activity)
   * makes this safe to run twice for the same activity and correct after an
   * activity is edited, reprocessed or deleted.
   */
  async recompute(userId: string, eventId: string): Promise<void> {
    const event = await this.prisma.sponsoredEvent.findUnique({ where: { id: eventId }, select: { goalType: true, goalValue: true, activityType: true, startsAt: true, endsAt: true } });
    if (!event || event.goalType === 'NONE') return;
    const agg = await this.prisma.activity.aggregate({
      where: {
        userId,
        status: 'COMPLETED',
        deletedAt: null,
        source: { not: 'SIMULATED' }, // demo data never counts towards a sponsor's challenge
        startedAt: { gte: event.startsAt },
        endedAt: { lte: event.endsAt },
        ...(event.activityType ? { type: event.activityType } : {}),
      },
      _sum: { distanceM: true, movingSec: true, elevationGainM: true },
      _count: { _all: true },
    });
    const progress =
      event.goalType === 'DISTANCE_KM'
        ? (agg._sum.distanceM ?? 0) / 1000
        : event.goalType === 'ACTIVITY_COUNT'
          ? agg._count._all
          : event.goalType === 'MOVING_HOURS'
            ? (agg._sum.movingSec ?? 0) / 3600
            : (agg._sum.elevationGainM ?? 0);
    const reached = event.goalValue !== null && event.goalValue > 0 && progress >= event.goalValue;
    const current = await this.prisma.sponsoredEventParticipant.findUnique({ where: { eventId_userId: { eventId, userId } }, select: { completedAt: true } });
    if (!current) return;
    await this.prisma.sponsoredEventParticipant.update({
      where: { eventId_userId: { eventId, userId } },
      data: { progress, completedAt: reached ? (current.completedAt ?? new Date()) : null },
    });
  }

  private async participations(viewerId: string | null, eventIds: string[]) {
    const map = new Map<string, { progress: number; completedAt: Date | null }>();
    if (!viewerId || eventIds.length === 0) return map;
    const rows = await this.prisma.sponsoredEventParticipant.findMany({ where: { userId: viewerId, eventId: { in: eventIds } }, select: { eventId: true, progress: true, completedAt: true } });
    for (const r of rows) map.set(r.eventId, r);
    return map;
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100;
