import { randomInt } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { AccessService } from '../../common/access/access.service.js';
import { previewPath } from '../../common/dto/previews.js';
import { mediaSelect, toMediaDto, toUserSummary, userSummarySelect } from '../../common/dto/shared.js';
import { decodePolyline, encodePolyline, haversineM, type LatLng, pathLengthM, progressAlong, toLineStringWkt } from '../../common/geo/geo.js';
import { decodeCursor, encodeCursor, type Page } from '../../common/http/pagination.js';
import { apiToEnum, enumToApi } from '../../common/http/schemas.js';
import { PrismaService, type Tx } from '../../common/prisma/prisma.service.js';
import { type ActivityType, type GroupStatus, Prisma } from '../../generated/prisma/client.js';
import { MapsService, type TravelMode } from '../maps/maps.service.js';
import { ConversationsService } from '../messages/conversations.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import type { GroupCompletionDto, GroupDto, ParticipantStatus } from './groups.dto.js';
import type { CreateGroupInput, ListGroupsQuery, UpdateGroupInput } from './groups.schemas.js';
import { LiveService } from './live.service.js';

const groupSelect = {
  id: true,
  organiserId: true,
  name: true,
  description: true,
  activityType: true,
  visibility: true,
  status: true,
  startName: true,
  startLat: true,
  startLng: true,
  destinationName: true,
  destinationLat: true,
  destinationLng: true,
  scheduledAt: true,
  startedAt: true,
  endedAt: true,
  participantLimit: true,
  routePolyline: true,
  distanceM: true,
  separationThresholdM: true,
  inviteCode: true,
  conversationId: true,
  organiser: { select: { ...userSummarySelect, status: true } },
  cover: { select: mediaSelect },
  checkpoints: { orderBy: { position: 'asc' } },
  members: {
    where: { status: { in: ['JOINED', 'INVITED', 'REQUESTED'] } },
    orderBy: { requestedAt: 'asc' },
    select: { id: true, userId: true, role: true, status: true, vehicle: true, message: true, activityId: true, sharingLocation: true, requestedAt: true, user: { select: userSummarySelect } },
  },
} satisfies Prisma.GroupSelect;
type GroupRow = Prisma.GroupGetPayload<{ select: typeof groupSelect }>;

const MODE: Record<ActivityType, TravelMode> = { MOTORCYCLE: 'TWO_WHEELER', CAR: 'DRIVE', CYCLING: 'BICYCLE', RUNNING: 'WALK', WALKING: 'WALK', HIKING: 'WALK' };
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newInviteCode = () => Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
const round1 = (n: number) => Math.round(n * 10) / 10;
const fail = (status: 403 | 409, code: string, message: string) =>
  status === 403 ? new ForbiddenException({ statusCode: 403, error: 'Forbidden', code, message }) : new ConflictException({ statusCode: 409, error: 'Conflict', code, message });

/** Group rides: planning, membership and the ride's lifecycle. Live positions are in `LiveService`. */
@Injectable()
export class GroupsService {
  private readonly logger = new Logger(GroupsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly maps: MapsService,
    private readonly conversations: ConversationsService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
    private readonly live: LiveService,
  ) {}

  /* ───────────── Reading ───────────── */

  private async row(groupId: string): Promise<GroupRow> {
    const row = await this.prisma.group.findFirst({ where: { id: groupId, removedAt: null }, select: groupSelect });
    if (!row) throw new NotFoundException('Group not found');
    return row;
  }

  private canSee(row: GroupRow, viewerId: string, blocked: Set<string>): boolean {
    if (row.members.some((m) => m.userId === viewerId)) return true;
    return row.visibility === 'PUBLIC' && row.organiser.status === 'ACTIVE' && !blocked.has(row.organiserId);
  }

  /** The row, if the viewer may see it: public rides, and private ones they belong to, are invited to or asked to join. */
  private async visibleRow(viewerId: string, groupId: string): Promise<GroupRow> {
    const row = await this.row(groupId);
    if (!this.canSee(row, viewerId, new Set(await this.access.blockedIds(viewerId)))) throw new NotFoundException('Group not found');
    return row;
  }

  private async organiserRow(userId: string, groupId: string): Promise<GroupRow> {
    const row = await this.visibleRow(userId, groupId);
    if (row.organiserId !== userId) throw fail(403, 'not_organiser', 'Only the organiser can do this');
    return row;
  }

  private toDto(row: GroupRow, viewerId: string, opts: { blocked: Set<string>; live?: Map<string, ParticipantStatus>; full: boolean; completion?: GroupCompletionDto; byCode?: boolean }): GroupDto {
    const me = row.members.find((m) => m.userId === viewerId);
    const joined = row.members.filter((m) => m.status === 'JOINED');
    const isOrganiser = row.organiserId === viewerId;
    const start = { latitude: row.startLat, longitude: row.startLng };
    const destination = { latitude: row.destinationLat, longitude: row.destinationLng };
    const fullRoute = row.routePolyline ? decodePolyline(row.routePolyline) : [start, destination];
    const route = opts.full ? fullRoute : previewPath(row.routePolyline);
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      activityType: enumToApi(row.activityType),
      organiser: toUserSummary(row.organiser),
      startName: row.startName,
      startCoord: start,
      destinationName: row.destinationName,
      destinationCoord: destination,
      scheduledAt: row.scheduledAt.toISOString(),
      startedAt: row.startedAt?.toISOString(),
      endedAt: row.endedAt?.toISOString(),
      status: enumToApi(row.status) as GroupDto['status'],
      visibility: row.visibility === 'PUBLIC' ? 'public' : 'private',
      participantLimit: row.participantLimit,
      participantCount: joined.length,
      participants: joined
        .filter((m) => m.userId === viewerId || !opts.blocked.has(m.userId))
        .map((m) => ({
          id: m.id,
          user: toUserSummary(m.user),
          role: m.role === 'ORGANISER' ? ('organiser' as const) : ('member' as const),
          status: opts.live?.get(m.id) ?? (row.status === 'COMPLETED' ? ('arrived' as const) : ('ready' as const)),
          vehicle: m.vehicle ?? undefined,
          activityId: m.activityId ?? undefined,
          sharingLocation: m.sharingLocation,
        })),
      joinRequests: isOrganiser
        ? row.members.filter((m) => m.status === 'REQUESTED').map((m) => ({ id: m.id, user: toUserSummary(m.user), message: m.message ?? undefined, requestedAt: m.requestedAt.toISOString() }))
        : [],
      invited: isOrganiser ? row.members.filter((m) => m.status === 'INVITED').map((m) => toUserSummary(m.user)) : [],
      route,
      checkpoints: row.checkpoints.map((c) => ({
        id: c.id,
        name: c.name,
        coord: { latitude: c.lat, longitude: c.lng },
        routeIndex: opts.full ? nearestIndex(fullRoute, { latitude: c.lat, longitude: c.lng }) : 0,
        distanceKm: round1(c.distanceM / 1000),
        plannedStopMin: c.plannedStopMin ?? undefined,
      })),
      distanceKm: round1(row.distanceM / 1000),
      separationThresholdKm: row.separationThresholdM / 1000,
      cover: row.cover ? toMediaDto(row.cover) : null,
      inviteCode: me?.status === 'JOINED' || opts.byCode ? row.inviteCode : '',
      conversationId: me?.status === 'JOINED' ? (row.conversationId ?? '') : '',
      completion: opts.completion,
      myMembership: me
        ? { participantId: me.id, role: me.role === 'ORGANISER' ? 'organiser' : 'member', status: me.status.toLowerCase() as 'invited' | 'requested' | 'joined', sharingLocation: me.sharingLocation }
        : null,
    };
  }

  private async detail(row: GroupRow, viewerId: string, byCode = false): Promise<GroupDto> {
    const [blocked, live, completion] = await Promise.all([
      this.access.blockedIds(viewerId),
      row.status === 'LIVE' ? this.live.statuses(row.id) : undefined,
      row.status === 'COMPLETED' ? this.completion(row, viewerId) : undefined,
    ]);
    return this.toDto(row, viewerId, { blocked: new Set(blocked), live, completion, full: true, byCode });
  }

  async get(viewerId: string, groupId: string): Promise<GroupDto> {
    return this.detail(await this.visibleRow(viewerId, groupId), viewerId);
  }

  /** Preview of a ride for someone holding its invite code. */
  async byCode(viewerId: string, code: string): Promise<GroupDto> {
    const found = await this.prisma.group.findFirst({ where: { inviteCode: code.toUpperCase(), removedAt: null }, select: { id: true, organiserId: true } });
    if (!found || (await this.access.isBlockedEitherWay(viewerId, found.organiserId))) throw new NotFoundException('Group not found');
    return this.detail(await this.row(found.id), viewerId, true);
  }

  async list(viewerId: string, q: ListGroupsQuery): Promise<Page<GroupDto>> {
    const cursor = decodeCursor<{ t: string; id: string }>(q.cursor);
    const t = cursor ? new Date(cursor.t) : undefined;
    if (t && Number.isNaN(t.getTime())) throw new BadRequestException('Invalid cursor');
    const blocked = await this.access.blockedIds(viewerId);
    const discover = q.scope === 'discover';
    const status = q.status ? apiToEnum<GroupStatus>(q.status) : undefined;
    const where: Prisma.GroupWhereInput = {
      removedAt: null,
      ...(discover
        ? {
            visibility: 'PUBLIC',
            status: status ?? { in: ['UPCOMING', 'LIVE'] },
            organiser: { status: 'ACTIVE' },
            organiserId: { notIn: blocked },
            members: { none: { userId: viewerId, status: { in: ['JOINED', 'INVITED', 'REQUESTED', 'REMOVED'] } } },
          }
        : {
            ...(status ? { status } : {}),
            members: { some: { userId: viewerId, status: q.scope === 'invites' ? 'INVITED' : { in: ['JOINED', 'REQUESTED'] } } },
          }),
      // Discover lists the soonest rides first; your own rides list the most recent first.
      ...(t && cursor
        ? discover
          ? { OR: [{ scheduledAt: { gt: t } }, { scheduledAt: t, id: { gt: cursor.id } }] }
          : { OR: [{ scheduledAt: { lt: t } }, { scheduledAt: t, id: { lt: cursor.id } }] }
        : {}),
    };
    const dir = discover ? 'asc' : 'desc';
    const rows = await this.prisma.group.findMany({ where, orderBy: [{ scheduledAt: dir }, { id: dir }], take: q.limit + 1, select: groupSelect });
    const hasMore = rows.length > q.limit;
    const slice = hasMore ? rows.slice(0, q.limit) : rows;
    const blockedSet = new Set(blocked);
    const last = slice[slice.length - 1];
    return {
      items: slice.map((r) => this.toDto(r, viewerId, { blocked: blockedSet, full: false })),
      nextCursor: hasMore && last ? encodeCursor({ t: last.scheduledAt.toISOString(), id: last.id }) : null,
    };
  }

  /** Summary of a finished ride, built from what each participant actually recorded. */
  private async completion(row: GroupRow, viewerId: string): Promise<GroupCompletionDto> {
    const joined = row.members.filter((m) => m.status === 'JOINED');
    const memberByUser = new Map(joined.map((m) => [m.userId, m]));
    const [activities, events, posts] = await Promise.all([
      this.prisma.activity.findMany({
        where: { groupId: row.id, status: 'COMPLETED', deletedAt: null, userId: { in: joined.map((m) => m.userId) } },
        orderBy: { createdAt: 'desc' },
        select: { id: true, userId: true, visibility: true, distanceM: true, movingSec: true, avgSpeedKmh: true, maxSpeedKmh: true },
      }),
      this.prisma.groupEvent.findMany({ where: { groupId: row.id, kind: { in: ['START', 'CHECKPOINT', 'STOP', 'ALERT', 'PHOTO', 'FINISH'] } }, orderBy: { createdAt: 'asc' }, take: 200 }),
      this.prisma.post.findMany({
        where: { groupId: row.id, deletedAt: null, removedAt: null, visibility: 'PUBLIC', authorId: { in: joined.map((m) => m.userId) } },
        orderBy: { createdAt: 'desc' },
        take: 12,
        select: { media: { orderBy: { position: 'asc' }, take: 1, select: { media: { select: mediaSelect } } } },
      }),
    ]);
    const seen = new Set<string>();
    const summaries: GroupCompletionDto['participantSummaries'] = [];
    for (const a of activities) {
      const member = memberByUser.get(a.userId);
      // One activity per participant (the linked one when there are several); private activities stay private.
      if (!member || seen.has(a.userId) || (member.activityId && member.activityId !== a.id && activities.some((x) => x.id === member.activityId))) continue;
      if (a.visibility === 'PRIVATE' && a.userId !== viewerId) continue;
      seen.add(a.userId);
      summaries.push({
        participantId: member.id,
        activityId: a.userId === viewerId || a.visibility === 'PUBLIC' ? a.id : '',
        distanceKm: round1(a.distanceM / 1000),
        movingSec: a.movingSec,
        avgSpeedKmh: round1(a.avgSpeedKmh),
        maxSpeedKmh: round1(a.maxSpeedKmh),
      });
    }
    const endedAt = row.endedAt ?? new Date();
    return {
      endedAt: endedAt.toISOString(),
      distanceKm: summaries.length ? Math.max(...summaries.map((s) => s.distanceKm)) : round1(row.distanceM / 1000),
      durationSec: row.startedAt ? Math.max(0, Math.round((endedAt.getTime() - row.startedAt.getTime()) / 1000)) : 0,
      movingSec: summaries.length ? Math.round(summaries.reduce((n, s) => n + s.movingSec, 0) / summaries.length) : 0,
      participantSummaries: summaries,
      photos: posts.flatMap((p) => (p.media[0] ? [toMediaDto(p.media[0].media)] : [])),
      timeline: events.map((e) => ({ id: e.id, time: e.createdAt.toISOString(), label: e.label, kind: e.kind.toLowerCase() as GroupCompletionDto['timeline'][number]['kind'] })),
    };
  }

  /* ───────────── Creating and editing ───────────── */

  /** Road route from Google when a key is configured; otherwise straight lines through the checkpoints. */
  private async plan(type: ActivityType, start: LatLng, destination: LatLng, waypoints: LatLng[]): Promise<{ polyline: string; path: LatLng[]; distanceM: number }> {
    const planned = await this.maps.route(start, destination, MODE[type], waypoints).catch(() => null);
    if (planned && planned.path.length >= 2) return { polyline: planned.polyline, path: planned.path, distanceM: planned.distanceM };
    const path = [start, ...waypoints, destination];
    return { polyline: encodePolyline(path), path, distanceM: pathLengthM(path) };
  }

  private async writeRoute(tx: Tx, groupId: string, path: LatLng[]): Promise<void> {
    const wkt = toLineStringWkt(path);
    if (wkt) await tx.$executeRaw`UPDATE groups SET route = ST_GeomFromText(${wkt}, 4326) WHERE id = ${groupId}::uuid`;
    else await tx.$executeRaw`UPDATE groups SET route = NULL WHERE id = ${groupId}::uuid`;
  }

  private async checkCover(userId: string, mediaId: string | null | undefined): Promise<void> {
    if (!mediaId) return;
    const media = await this.prisma.media.findFirst({ where: { id: mediaId, ownerId: userId, status: { not: 'DELETED' } }, select: { id: true } });
    if (!media) throw new BadRequestException('That cover image is not available');
  }

  async create(userId: string, input: CreateGroupInput): Promise<GroupDto> {
    await this.checkCover(userId, input.coverMediaId);
    const type = apiToEnum<ActivityType>(input.activityType);
    const route = await this.plan(type, input.startCoord, input.destinationCoord, input.checkpoints.map((c) => c.coord));

    let groupId = '';
    for (let attempt = 0; ; attempt++) {
      try {
        groupId = await this.prisma.$transaction(async (tx) => {
          const conversationId = await this.conversations.createRide(tx, input.name, userId);
          const g = await tx.group.create({
            data: {
              organiserId: userId,
              name: input.name,
              description: input.description,
              activityType: type,
              visibility: input.visibility === 'public' ? 'PUBLIC' : 'PRIVATE',
              startName: input.startName,
              startLat: input.startCoord.latitude,
              startLng: input.startCoord.longitude,
              destinationName: input.destinationName,
              destinationLat: input.destinationCoord.latitude,
              destinationLng: input.destinationCoord.longitude,
              scheduledAt: new Date(input.scheduledAt),
              participantLimit: input.participantLimit,
              routePolyline: route.polyline,
              distanceM: route.distanceM,
              ...(input.separationThresholdM ? { separationThresholdM: input.separationThresholdM } : {}),
              coverMediaId: input.coverMediaId ?? null,
              inviteCode: newInviteCode(),
              conversationId,
              members: { create: { userId, role: 'ORGANISER', status: 'JOINED', joinedAt: new Date(), vehicle: input.vehicle ?? null } },
              checkpoints: {
                create: input.checkpoints.map((c, i) => ({
                  position: i,
                  name: c.name,
                  lat: c.coord.latitude,
                  lng: c.coord.longitude,
                  distanceM: progressAlong(route.path, c.coord).distanceAlongM,
                  plannedStopMin: c.plannedStopMin ?? null,
                })),
              },
            },
            select: { id: true },
          });
          await this.writeRoute(tx, g.id, route.path);
          return g.id;
        });
        break;
      } catch (e) {
        // An invite code collision is astronomically rare; try a new code.
        if (attempt < 3 && e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue;
        throw e;
      }
    }
    if (input.inviteUserIds?.length) await this.invite(userId, groupId, input.inviteUserIds).catch((e: unknown) => this.logger.warn(`invites not sent: ${e instanceof Error ? e.message : String(e)}`));
    return this.get(userId, groupId);
  }

  async update(userId: string, groupId: string, input: UpdateGroupInput): Promise<GroupDto> {
    const row = await this.organiserRow(userId, groupId);
    if (row.status === 'COMPLETED' || row.status === 'CANCELLED') throw fail(409, 'group_closed', 'This ride is over and can no longer be changed');
    const routeChanged = input.startCoord !== undefined || input.destinationCoord !== undefined || input.checkpoints !== undefined || input.activityType !== undefined;
    // Once the ride is under way only the destination may change (riders decide on the road where to end).
    const destinationOnly = input.startCoord === undefined && input.checkpoints === undefined && input.activityType === undefined && input.startName === undefined;
    if (routeChanged && row.status !== 'UPCOMING' && !(row.status === 'LIVE' && destinationOnly)) {
      throw fail(409, 'group_live', 'Only the destination can be changed once the ride has started');
    }
    if (row.status === 'LIVE' && input.destinationCoord !== undefined && input.destinationName === undefined) {
      throw new BadRequestException('Give the new destination a name');
    }
    if (input.participantLimit !== undefined && input.participantLimit < row.members.filter((m) => m.status === 'JOINED').length) {
      throw new BadRequestException('The limit cannot be lower than the number of people already in the ride');
    }
    if (input.coverMediaId !== undefined) await this.checkCover(userId, input.coverMediaId);

    const type = input.activityType ? apiToEnum<ActivityType>(input.activityType) : row.activityType;
    const start = input.startCoord ?? { latitude: row.startLat, longitude: row.startLng };
    const destination = input.destinationCoord ?? { latitude: row.destinationLat, longitude: row.destinationLng };
    const checkpoints = input.checkpoints ?? row.checkpoints.map((c) => ({ name: c.name, coord: { latitude: c.lat, longitude: c.lng }, plannedStopMin: c.plannedStopMin ?? undefined }));
    const route = routeChanged ? await this.plan(type, start, destination, checkpoints.map((c) => c.coord)) : null;

    await this.prisma.$transaction(async (tx) => {
      await tx.group.update({
        where: { id: groupId },
        data: {
          name: input.name,
          description: input.description,
          activityType: input.activityType ? type : undefined,
          visibility: input.visibility ? (input.visibility === 'public' ? 'PUBLIC' : 'PRIVATE') : undefined,
          startName: input.startName,
          destinationName: input.destinationName,
          scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : undefined,
          participantLimit: input.participantLimit,
          separationThresholdM: input.separationThresholdM,
          coverMediaId: input.coverMediaId,
          ...(route
            ? { startLat: start.latitude, startLng: start.longitude, destinationLat: destination.latitude, destinationLng: destination.longitude, routePolyline: route.polyline, distanceM: route.distanceM }
            : {}),
        },
      });
      if (route) {
        await tx.groupCheckpoint.deleteMany({ where: { groupId } });
        await tx.groupCheckpoint.createMany({
          data: checkpoints.map((c, i) => ({ groupId, position: i, name: c.name, lat: c.coord.latitude, lng: c.coord.longitude, distanceM: progressAlong(route.path, c.coord).distanceAlongM, plannedStopMin: c.plannedStopMin ?? null })),
        });
        await this.writeRoute(tx, groupId, route.path);
      }
    });
    if (input.name && input.name !== row.name && row.conversationId) await this.conversations.renameRide(row.conversationId, input.name);

    const timeChanged = input.scheduledAt !== undefined && new Date(input.scheduledAt).getTime() !== row.scheduledAt.getTime();
    const destinationChanged = input.destinationCoord !== undefined && input.destinationName !== undefined;
    if (timeChanged || routeChanged) {
      const what = timeChanged
        ? `changed the start time of ${input.name ?? row.name}`
        : destinationChanged && !input.startCoord && !input.checkpoints
          ? `changed the destination of ${input.name ?? row.name} to ${input.destinationName}`
          : `updated the route of ${input.name ?? row.name}`;
      await this.tellMembers(row, userId, what, 'group');
    }
    this.changed(row);
    return this.get(userId, groupId);
  }

  /** Tells every joined member's open app to reload the ride. */
  private changed(row: GroupRow, extra: string[] = []): void {
    this.live.invalidate(row.id);
    const ids = [...row.members.filter((m) => m.status === 'JOINED').map((m) => m.userId), row.organiserId, ...extra];
    this.realtime.emitToUsers(ids, 'group:updated', { groupId: row.id });
  }

  private async tellMembers(row: GroupRow, actorId: string, text: string, kind: 'group' | 'groupMap'): Promise<void> {
    for (const m of row.members) {
      if (m.status !== 'JOINED' || m.userId === actorId) continue;
      await this.notifications.notify({ userId: m.userId, type: 'GROUP_UPDATE', actorId, text, target: { kind, id: row.id }, data: { groupId: row.id } });
    }
  }

  /* ───────────── Lifecycle ───────────── */

  async start(userId: string, groupId: string): Promise<GroupDto> {
    const row = await this.organiserRow(userId, groupId);
    const res = await this.prisma.group.updateMany({ where: { id: groupId, status: 'UPCOMING' }, data: { status: 'LIVE', startedAt: new Date() } });
    if (res.count === 0) throw fail(409, 'not_upcoming', 'This ride has already started or is over');
    await this.prisma.groupEvent.create({ data: { groupId, kind: 'START', label: `Started from ${row.startName}`, actorId: userId } });
    if (row.conversationId) await this.conversations.systemLine(row.conversationId, 'The ride has started');
    await this.tellMembers(row, userId, `started ${row.name}`, 'groupMap');
    this.changed(row);
    return this.get(userId, groupId);
  }

  async finish(userId: string, groupId: string): Promise<GroupDto> {
    const row = await this.organiserRow(userId, groupId);
    const res = await this.prisma.group.updateMany({ where: { id: groupId, status: 'LIVE' }, data: { status: 'COMPLETED', endedAt: new Date() } });
    if (res.count === 0) throw fail(409, 'not_live', 'This ride is not in progress');
    await this.prisma.emergencyAlert.updateMany({ where: { groupId, status: 'ACTIVE' }, data: { status: 'RESOLVED', resolvedAt: new Date() } });
    await this.prisma.groupEvent.create({ data: { groupId, kind: 'FINISH', label: `Finished at ${row.destinationName}`, actorId: userId } });
    this.changed(row);
    await this.live.endGroup(groupId, 'finished');
    if (row.conversationId) await this.conversations.systemLine(row.conversationId, 'The ride has finished');
    await this.tellMembers(row, userId, `finished ${row.name}`, 'group');
    return this.get(userId, groupId);
  }

  async cancel(userId: string, groupId: string): Promise<GroupDto> {
    const row = await this.organiserRow(userId, groupId);
    const res = await this.prisma.group.updateMany({ where: { id: groupId, status: { in: ['UPCOMING', 'LIVE'] } }, data: { status: 'CANCELLED', endedAt: new Date() } });
    if (res.count === 0) throw fail(409, 'group_closed', 'This ride is already over');
    await this.prisma.emergencyAlert.updateMany({ where: { groupId, status: 'ACTIVE' }, data: { status: 'CANCELLED', resolvedAt: new Date() } });
    this.changed(row);
    await this.live.endGroup(groupId, 'cancelled');
    if (row.conversationId) await this.conversations.systemLine(row.conversationId, 'The ride was cancelled');
    await this.tellMembers(row, userId, `cancelled ${row.name}`, 'group');
    return this.get(userId, groupId);
  }

  async remove(userId: string, groupId: string): Promise<void> {
    const row = await this.organiserRow(userId, groupId);
    if (row.status === 'LIVE') throw fail(409, 'group_live', 'Finish or cancel the ride before deleting it');
    await this.prisma.group.update({ where: { id: groupId }, data: { removedAt: new Date() } });
    // A deleted ride leaves nothing behind in anyone's notifications.
    const targets = [{ targetKind: { in: ['group', 'groupMap'] }, targetId: groupId }];
    if (row.conversationId) targets.push({ targetKind: { in: ['chat'] }, targetId: row.conversationId });
    await this.prisma.notification.deleteMany({ where: { OR: targets } });
    await this.live.endGroup(groupId, 'cancelled');
    this.changed(row);
  }

  /* ───────────── Membership ───────────── */

  /** Makes someone a participant. Enforces the participant limit under a row lock. */
  private async admit(row: GroupRow, userId: string, vehicle?: string): Promise<void> {
    if (row.status === 'COMPLETED' || row.status === 'CANCELLED') throw fail(409, 'group_closed', 'This ride is over');
    const name = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM groups WHERE id = ${row.id}::uuid FOR UPDATE`;
      const existing = await tx.groupMember.findUnique({ where: { groupId_userId: { groupId: row.id, userId } }, select: { status: true } });
      if (existing?.status === 'JOINED') return null;
      if ((await tx.groupMember.count({ where: { groupId: row.id, status: 'JOINED' } })) >= row.participantLimit) throw fail(409, 'group_full', 'This ride is full');
      const m = await tx.groupMember.upsert({
        where: { groupId_userId: { groupId: row.id, userId } },
        create: { groupId: row.id, userId, status: 'JOINED', joinedAt: new Date(), vehicle: vehicle ?? null },
        update: { status: 'JOINED', joinedAt: new Date(), leftAt: null, sharingLocation: false, ...(vehicle !== undefined ? { vehicle } : {}) },
        select: { user: { select: { name: true } } },
      });
      await tx.groupEvent.create({ data: { groupId: row.id, kind: 'JOIN', label: `${m.user.name} joined`, actorId: userId } });
      return m.user.name;
    });
    if (name === null) return;
    if (row.conversationId) {
      await this.conversations.setRideMember(row.conversationId, userId, true);
      await this.conversations.systemLine(row.conversationId, `${name} joined the ride`);
    }
    this.changed(row, [userId]);
  }

  /** Takes someone out of the ride: their sharing ends and they lose the map and the chat. */
  private async release(row: GroupRow, userId: string, memberId: string, status: 'LEFT' | 'REMOVED'): Promise<void> {
    await this.live.endSharing(row.id, memberId, userId, status === 'LEFT' ? 'left' : 'removed');
    const m = await this.prisma.groupMember.update({ where: { id: memberId }, data: { status, leftAt: new Date(), sharingLocation: false }, select: { user: { select: { name: true } } } });
    await this.prisma.emergencyAlert.updateMany({ where: { groupId: row.id, memberId, status: 'ACTIVE' }, data: { status: 'CANCELLED', resolvedAt: new Date() } });
    await this.prisma.groupEvent.create({ data: { groupId: row.id, kind: 'LEAVE', label: status === 'LEFT' ? `${m.user.name} left` : `${m.user.name} was removed`, actorId: userId } });
    this.realtime.removeFromGroup(row.id, userId);
    if (row.conversationId) {
      await this.conversations.setRideMember(row.conversationId, userId, false);
      await this.conversations.systemLine(row.conversationId, status === 'LEFT' ? `${m.user.name} left the ride` : `${m.user.name} was removed from the ride`);
    }
    this.changed(row, [userId]);
  }

  async invite(userId: string, groupId: string, userIds: string[]): Promise<GroupDto> {
    const row = await this.organiserRow(userId, groupId);
    if (row.status === 'COMPLETED' || row.status === 'CANCELLED') throw fail(409, 'group_closed', 'This ride is over');
    const ids = [...new Set(userIds)].filter((id) => id !== userId);
    const blocked = new Set(await this.access.blockedIds(userId));
    const users = await this.prisma.user.findMany({ where: { id: { in: ids }, status: 'ACTIVE' }, select: { id: true } });
    const allowed = users.filter((u) => !blocked.has(u.id));
    if (allowed.length !== ids.length) throw new BadRequestException('Some of these people cannot be invited');
    for (const u of allowed) {
      const existing = row.members.find((m) => m.userId === u.id);
      if (existing?.status === 'JOINED' || existing?.status === 'INVITED') continue;
      if (existing?.status === 'REQUESTED') {
        await this.admit(row, u.id); // they already asked to join
        continue;
      }
      await this.prisma.groupMember.upsert({
        where: { groupId_userId: { groupId, userId: u.id } },
        create: { groupId, userId: u.id, status: 'INVITED', invitedById: userId },
        update: { status: 'INVITED', invitedById: userId, requestedAt: new Date(), leftAt: null },
      });
      await this.notifications.notify({ userId: u.id, type: 'GROUP_INVITE', actorId: userId, text: `invited you to ${row.name}`, target: { kind: 'group', id: groupId }, data: { groupId }, dedupe: true });
      this.realtime.emitToUser(u.id, 'group:updated', { groupId });
    }
    return this.get(userId, groupId);
  }

  async acceptInvite(userId: string, groupId: string, vehicle?: string): Promise<GroupDto> {
    const row = await this.visibleRow(userId, groupId);
    if (row.members.find((m) => m.userId === userId)?.status !== 'INVITED') throw fail(409, 'not_invited', 'You do not have an invitation to this ride');
    await this.admit(row, userId, vehicle);
    await this.notifications.notify({ userId: row.organiserId, type: 'GROUP_UPDATE', actorId: userId, text: `joined ${row.name}`, target: { kind: 'group', id: groupId }, data: { groupId } });
    return this.get(userId, groupId);
  }

  async declineInvite(userId: string, groupId: string): Promise<void> {
    const res = await this.prisma.groupMember.updateMany({ where: { groupId, userId, status: 'INVITED' }, data: { status: 'DECLINED' } });
    if (res.count === 0) throw fail(409, 'not_invited', 'You do not have an invitation to this ride');
    const row = await this.row(groupId);
    await this.notifications.retract({ userId, type: 'GROUP_INVITE', actorId: row.organiserId, target: { kind: 'group', id: groupId } }).catch(() => undefined);
    this.changed(row);
  }

  /** The invite code is the invitation: holding it lets you join straight away, private rides included. */
  async joinByCode(userId: string, code: string, vehicle?: string): Promise<GroupDto> {
    const found = await this.prisma.group.findFirst({ where: { inviteCode: code.toUpperCase(), removedAt: null }, select: { id: true, organiserId: true } });
    if (!found || (await this.access.isBlockedEitherWay(userId, found.organiserId))) throw new NotFoundException('Group not found');
    const row = await this.row(found.id);
    const removed = await this.prisma.groupMember.findFirst({ where: { groupId: row.id, userId, status: 'REMOVED' }, select: { id: true } });
    if (removed) throw fail(403, 'removed', 'The organiser removed you from this ride');
    await this.admit(row, userId, vehicle);
    await this.notifications.notify({ userId: row.organiserId, type: 'GROUP_UPDATE', actorId: userId, text: `joined ${row.name}`, target: { kind: 'group', id: row.id }, data: { groupId: row.id } });
    return this.get(userId, row.id);
  }

  async requestToJoin(userId: string, groupId: string, input: { message?: string; vehicle?: string }): Promise<GroupDto> {
    const row = await this.visibleRow(userId, groupId);
    if (row.status === 'COMPLETED' || row.status === 'CANCELLED') throw fail(409, 'group_closed', 'This ride is over');
    const me = row.members.find((m) => m.userId === userId);
    if (me?.status === 'JOINED' || me?.status === 'REQUESTED') return this.get(userId, groupId);
    if (me?.status === 'INVITED') return this.acceptInvite(userId, groupId, input.vehicle);
    if (await this.prisma.groupMember.findFirst({ where: { groupId, userId, status: 'REMOVED' }, select: { id: true } })) throw fail(403, 'removed', 'The organiser removed you from this ride');
    await this.prisma.groupMember.upsert({
      where: { groupId_userId: { groupId, userId } },
      create: { groupId, userId, status: 'REQUESTED', message: input.message ?? null, vehicle: input.vehicle ?? null },
      update: { status: 'REQUESTED', message: input.message ?? null, vehicle: input.vehicle ?? null, requestedAt: new Date(), leftAt: null },
    });
    await this.notifications.notify({ userId: row.organiserId, type: 'JOIN_REQUEST', actorId: userId, text: `asked to join ${row.name}`, target: { kind: 'group', id: groupId }, data: { groupId }, dedupe: true });
    this.changed(row);
    return this.get(userId, groupId);
  }

  async cancelRequest(userId: string, groupId: string): Promise<void> {
    const res = await this.prisma.groupMember.deleteMany({ where: { groupId, userId, status: 'REQUESTED' } });
    if (res.count === 0) throw new NotFoundException('Join request not found');
    const row = await this.row(groupId);
    await this.notifications.retract({ userId: row.organiserId, type: 'JOIN_REQUEST', actorId: userId, target: { kind: 'group', id: groupId } }).catch(() => undefined);
    this.changed(row);
  }

  async answerRequest(userId: string, groupId: string, requestId: string, approve: boolean): Promise<GroupDto> {
    const row = await this.organiserRow(userId, groupId);
    const request = row.members.find((m) => m.id === requestId && m.status === 'REQUESTED');
    if (!request) throw new NotFoundException('Join request not found');
    if (approve) {
      await this.admit(row, request.userId);
      await this.notifications.notify({ userId: request.userId, type: 'GROUP_UPDATE', actorId: userId, text: `approved your request to join ${row.name}`, target: { kind: 'group', id: groupId }, data: { groupId } });
    } else {
      await this.prisma.groupMember.update({ where: { id: request.id }, data: { status: 'DECLINED' } });
      this.changed(row, [request.userId]);
    }
    return this.get(userId, groupId);
  }

  async leave(userId: string, groupId: string): Promise<void> {
    const row = await this.row(groupId);
    const me = row.members.find((m) => m.userId === userId && m.status === 'JOINED');
    if (!me) throw new NotFoundException('Group not found');
    if (row.organiserId === userId) throw fail(409, 'organiser_cannot_leave', 'The organiser cannot leave: cancel the ride instead');
    await this.release(row, userId, me.id, 'LEFT');
  }

  async removeMember(userId: string, groupId: string, targetId: string): Promise<void> {
    const row = await this.organiserRow(userId, groupId);
    if (targetId === userId) throw new BadRequestException('You cannot remove yourself');
    const target = row.members.find((m) => m.userId === targetId);
    if (!target) throw new NotFoundException('Member not found');
    if (target.status === 'JOINED') {
      await this.release(row, targetId, target.id, 'REMOVED');
    } else {
      // Withdraw an invitation or drop a request.
      await this.prisma.groupMember.update({ where: { id: target.id }, data: { status: 'REMOVED', leftAt: new Date() } });
      await this.notifications.retract({ userId: targetId, type: 'GROUP_INVITE', actorId: userId, target: { kind: 'group', id: groupId } }).catch(() => undefined);
      this.changed(row, [targetId]);
    }
  }

  async updateMyMembership(userId: string, groupId: string, vehicle: string | null): Promise<GroupDto> {
    const res = await this.prisma.groupMember.updateMany({ where: { groupId, userId, status: 'JOINED' }, data: { vehicle } });
    if (res.count === 0) throw new NotFoundException('Group not found');
    return this.get(userId, groupId);
  }

  /* ───────────── Events from other modules ───────────── */

  /** A participant finished recording during the ride: keep their own activity on their membership. */
  @OnEvent('activity.completed')
  async onActivityCompleted(e: { activityId: string; userId: string; groupId?: string | null }): Promise<void> {
    if (!e.groupId) return;
    try {
      const res = await this.prisma.groupMember.updateMany({ where: { groupId: e.groupId, userId: e.userId, status: 'JOINED' }, data: { activityId: e.activityId } });
      if (res.count > 0) this.realtime.emitToUser(e.userId, 'group:updated', { groupId: e.groupId });
    } catch (err) {
      this.logger.warn(`activity not linked to ride: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

function nearestIndex(path: LatLng[], p: LatLng): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < path.length; i++) {
    const d = haversineM(path[i]!, p);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}
