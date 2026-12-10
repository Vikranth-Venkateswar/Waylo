import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Interval } from '@nestjs/schedule';
import type { Redis } from 'ioredis';
import { decodePolyline, haversineM, type LatLng, progressAlong } from '../../common/geo/geo.js';
import { enumToApi } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { REDIS } from '../../common/redis/redis.module.js';
import { env } from '../../config/env.js';
import type { EmergencyAlert, GroupStatus, LiveStatus } from '../../generated/prisma/client.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { groupUserRoom, RealtimeService, RtError } from '../realtime/realtime.service.js';
import { EMERGENCY_NOTICE, type EmergencyAlertDto, type GroupLiveStateDto, type ParticipantLiveDto, type ParticipantStatus } from './groups.dto.js';
import { type LocationInput, type RaiseEmergencyInput, socketGroupSchema, socketLocationSchema } from './groups.schemas.js';

/** Latest position of one sharing member, as kept in Redis. */
interface LiveState {
  m: string; // member id
  u: string; // user id
  lat: number;
  lng: number;
  spd: number | null;
  hdg: number | null;
  acc: number | null;
  bat: number | null;
  prog: number;
  dist: number;
  gap: number;
  sep: boolean;
  /** Offline has already been announced. */
  off: boolean;
  at: number;
}

interface GroupCtx {
  id: string;
  name: string;
  status: GroupStatus;
  organiserId: string;
  path: LatLng[];
  dest: LatLng;
  thresholdM: number;
  /** JOINED members by user id. */
  members: Map<string, { memberId: string; sharing: boolean; name: string }>;
  /** "a|b" (sorted) for every pair of members with a block between them. */
  blocked: Set<string>;
  loadedAt: number;
}

const pair = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const round2 = (n: number) => Math.round(n * 100) / 100;

export type SharingEndReason = 'stopped' | 'left' | 'removed' | 'finished' | 'cancelled' | 'expired' | 'account_inactive';

/**
 * Live location sharing for group rides.
 *
 * Rules enforced here, for every message:
 *  - a position is accepted only from a JOINED member of a LIVE ride who has
 *    turned sharing on (opt-in), and is delivered only to JOINED members;
 *  - members with a block between them never receive each other's position;
 *  - sharing ends when the member stops it, leaves or is removed, when the
 *    ride finishes or is cancelled, when the account is deactivated or
 *    deleted, and when no position has arrived for `sharingIdleExpiryMs`;
 *  - positions are stored exactly as the device sent them. Nothing is
 *    interpolated or invented; a missing reading stays null.
 *
 * Latest positions live in Redis (shared by all API instances); a throttled
 * copy goes to `group_live_locations` for recovery and is deleted when sharing ends.
 */
@Injectable()
export class LiveService implements OnModuleInit {
  private readonly logger = new Logger(LiveService.name);
  private readonly cache = new Map<string, GroupCtx>();

  // Tunables (tests shorten them).
  offlineAfterMs = 45_000;
  minIntervalMs = 1_000;
  persistEveryMs = 10_000;
  sharingIdleExpiryMs = 30 * 60_000;
  separationCooldownMs = 5 * 60_000;
  ctxTtlMs = 5_000;
  maxFixAgeMs = 2 * 60_000;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly realtime: RealtimeService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.realtime.handle('group:join', socketGroupSchema, async (ctx, p) => {
      const g = await this.ctx(p.groupId, true);
      if (!g?.members.has(ctx.userId)) throw new RtError('not_a_member');
      await ctx.socket.join(groupUserRoom(p.groupId, ctx.userId));
      const state = await this.snapshot(p.groupId, ctx.userId);
      ctx.socket.emit('group:state', state);
      return { state };
    });
    this.realtime.handle('group:leave', socketGroupSchema, async (ctx, p) => {
      await ctx.socket.leave(groupUserRoom(p.groupId, ctx.userId));
    });
    this.realtime.handle('sharing:start', socketGroupSchema, async (ctx, p) => ({ sharing: await this.startSharing(ctx.userId, p.groupId) }));
    this.realtime.handle('sharing:stop', socketGroupSchema, async (ctx, p) => ({ sharing: await this.stopSharing(ctx.userId, p.groupId) }));
    this.realtime.handle('location:update', socketLocationSchema, async (ctx, p) => {
      const { groupId, ...fix } = p;
      return { participant: await this.updateLocation(ctx.userId, groupId, fix) };
    });
  }

  /* ───────────── Group context ───────────── */

  private hashKey = (groupId: string) => `live:g:${groupId}`;
  private sosKey = (groupId: string) => `live:g:${groupId}:sos`;

  invalidate(groupId: string): void {
    this.cache.delete(groupId);
  }

  private async ctx(groupId: string, fresh = false): Promise<GroupCtx | null> {
    const hit = this.cache.get(groupId);
    if (!fresh && hit && Date.now() - hit.loadedAt < this.ctxTtlMs) return hit;
    const g = await this.prisma.group.findFirst({
      where: { id: groupId, removedAt: null },
      select: {
        id: true,
        name: true,
        status: true,
        organiserId: true,
        routePolyline: true,
        startLat: true,
        startLng: true,
        destinationLat: true,
        destinationLng: true,
        separationThresholdM: true,
        members: { where: { status: 'JOINED', user: { status: 'ACTIVE' } }, select: { id: true, userId: true, sharingLocation: true, user: { select: { name: true } } } },
      },
    });
    if (!g) {
      this.cache.delete(groupId);
      return null;
    }
    const ids = g.members.map((m) => m.userId);
    const blocks = ids.length > 1 ? await this.prisma.block.findMany({ where: { blockerId: { in: ids }, blockedId: { in: ids } }, select: { blockerId: true, blockedId: true } }) : [];
    const dest = { latitude: g.destinationLat, longitude: g.destinationLng };
    const decoded = g.routePolyline ? decodePolyline(g.routePolyline) : [];
    const ctx: GroupCtx = {
      id: g.id,
      name: g.name,
      status: g.status,
      organiserId: g.organiserId,
      path: decoded.length >= 2 ? decoded : [{ latitude: g.startLat, longitude: g.startLng }, dest],
      dest,
      thresholdM: g.separationThresholdM,
      members: new Map(g.members.map((m) => [m.userId, { memberId: m.id, sharing: m.sharingLocation, name: m.user.name }])),
      blocked: new Set(blocks.map((b) => pair(b.blockerId, b.blockedId))),
      loadedAt: Date.now(),
    };
    this.cache.set(groupId, ctx);
    return ctx;
  }

  /** Members who may receive something about `aboutUserId`: every JOINED member without a block between them. */
  private recipients(g: GroupCtx, aboutUserId: string): string[] {
    return [...g.members.keys()].filter((u) => u === aboutUserId || !g.blocked.has(pair(u, aboutUserId)));
  }

  /* ───────────── State ───────────── */

  private async states(g: GroupCtx): Promise<LiveState[]> {
    const raw = await this.redis.hgetall(this.hashKey(g.id));
    let states = Object.values(raw).map((v) => JSON.parse(v) as LiveState);
    if (states.length === 0 && g.status === 'LIVE') {
      // Redis was emptied (restart): recover from the durable copy.
      const rows = await this.prisma.groupLiveLocation.findMany({ where: { groupId: g.id, member: { status: 'JOINED', sharingLocation: true } }, include: { member: { select: { userId: true } } } });
      states = rows.map((r) => ({
        m: r.memberId,
        u: r.member.userId,
        lat: r.lat,
        lng: r.lng,
        spd: r.speedMps,
        hdg: r.headingDeg,
        acc: r.accuracyM,
        bat: r.batteryPct,
        prog: r.progress,
        dist: r.distanceM,
        gap: r.gapM,
        sep: r.status === 'SEPARATED',
        off: false,
        at: r.recordedAt.getTime(),
      }));
      if (states.length) {
        await this.redis.hset(this.hashKey(g.id), Object.fromEntries(states.map((s) => [s.m, JSON.stringify(s)])));
        await this.redis.sadd('live:groups', g.id);
      }
    }
    // Only people who are sharing right now.
    return states.filter((s) => g.members.get(s.u)?.sharing === true);
  }

  private statusOf(s: LiveState, g: GroupCtx, sos: Set<string>, now: number): ParticipantStatus {
    if (sos.has(s.m)) return 'emergency';
    if (now - s.at > this.offlineAfterMs) return 'offline';
    if (s.sep) return 'separated';
    if (s.prog >= 0.98 || haversineM({ latitude: s.lat, longitude: s.lng }, g.dest) <= 150) return 'arrived';
    if (s.spd !== null && s.spd < 0.5) return 'stopped';
    return 'riding';
  }

  private toDto(s: LiveState, g: GroupCtx, sos: Set<string>, now: number): ParticipantLiveDto {
    return {
      participantId: s.m,
      userId: s.u,
      coord: { latitude: s.lat, longitude: s.lng },
      progress: Math.round(s.prog * 1000) / 1000,
      speedKmh: s.spd === null ? null : Math.round(s.spd * 36) / 10,
      distanceKm: round2(s.dist / 1000),
      status: this.statusOf(s, g, sos, now),
      lastUpdateSec: Math.max(0, Math.round((now - s.at) / 1000)),
      gapKm: round2(s.gap / 1000),
      updatedAt: new Date(s.at).toISOString(),
      headingDeg: s.hdg,
      accuracyM: s.acc,
      batteryPct: s.bat,
    };
  }

  /** Live status per member id, for the group detail screen. */
  async statuses(groupId: string): Promise<Map<string, ParticipantStatus>> {
    const g = await this.ctx(groupId);
    if (!g || g.status !== 'LIVE') return new Map();
    const [states, sos] = await Promise.all([this.states(g), this.redis.smembers(this.sosKey(groupId))]);
    const now = Date.now();
    const sosSet = new Set(sos);
    const out = new Map(states.map((s) => [s.m, this.statusOf(s, g, sosSet, now)]));
    for (const m of sosSet) out.set(m, 'emergency');
    return out;
  }

  /** Everything a member's map needs after connecting or reconnecting. */
  async snapshot(groupId: string, viewerId: string): Promise<GroupLiveStateDto> {
    const g = await this.ctx(groupId, true);
    const me = g?.members.get(viewerId);
    if (!g || !me) throw new RtError('not_a_member');
    const [states, sos, alerts] = await Promise.all([
      this.states(g),
      this.redis.smembers(this.sosKey(groupId)),
      this.prisma.emergencyAlert.findMany({ where: { groupId, status: 'ACTIVE' }, orderBy: { raisedAt: 'desc' }, include: { member: { select: { userId: true } } } }),
    ]);
    const now = Date.now();
    const sosSet = new Set(sos);
    return {
      groupId,
      status: enumToApi(g.status) as GroupLiveStateDto['status'],
      participants: states.filter((s) => s.u === viewerId || !g.blocked.has(pair(s.u, viewerId))).map((s) => this.toDto(s, g, sosSet, now)),
      sharing: me.sharing,
      emergencies: alerts.filter((a) => a.member.userId === viewerId || !g.blocked.has(pair(a.member.userId, viewerId))).map((a) => this.toAlertDto(a, a.member.userId)),
      serverTime: new Date(now).toISOString(),
    };
  }

  /* ───────────── Sharing (opt-in) ───────────── */

  async startSharing(userId: string, groupId: string): Promise<boolean> {
    const g = await this.ctx(groupId, true);
    const me = g?.members.get(userId);
    if (!g || !me) throw new RtError('not_a_member');
    if (g.status !== 'LIVE') throw new RtError('group_not_live');
    if (!me.sharing) {
      await this.prisma.groupMember.update({ where: { id: me.memberId }, data: { sharingLocation: true, sharingStartedAt: new Date(), sharingEndedAt: null } });
      this.invalidate(groupId);
      this.realtime.emitToGroup(groupId, this.recipients(g, userId), 'sharing:changed', { groupId, participantId: me.memberId, userId, sharing: true });
    }
    return true;
  }

  async stopSharing(userId: string, groupId: string): Promise<boolean> {
    const member = await this.prisma.groupMember.findUnique({ where: { groupId_userId: { groupId, userId } }, select: { id: true } });
    if (!member) throw new RtError('not_a_member');
    await this.endSharing(groupId, member.id, userId, 'stopped');
    return false;
  }

  /** Ends one member's sharing and erases their live position everywhere. Safe to call when they were not sharing. */
  async endSharing(groupId: string, memberId: string, userId: string, reason: SharingEndReason): Promise<void> {
    const res = await this.prisma.groupMember.updateMany({ where: { id: memberId, sharingLocation: true }, data: { sharingLocation: false, sharingEndedAt: new Date() } });
    await this.prisma.groupLiveLocation.deleteMany({ where: { memberId } });
    await this.redis.hdel(this.hashKey(groupId), memberId);
    const g = await this.ctx(groupId);
    this.invalidate(groupId);
    if (res.count > 0) {
      const to = g ? [...new Set([...this.recipients(g, userId), userId])] : [userId];
      this.realtime.emitToGroup(groupId, to, 'sharing:changed', { groupId, participantId: memberId, userId, sharing: false, reason });
      // The person themself is told on every device, even one that is not on the map screen.
      this.realtime.emitToUser(userId, 'sharing:ended', { groupId, reason });
    }
  }

  /** The ride is over: nobody shares any more and the map view closes for everyone. */
  async endGroup(groupId: string, reason: 'finished' | 'cancelled'): Promise<void> {
    const members = await this.prisma.groupMember.findMany({ where: { groupId }, select: { id: true, userId: true, sharingLocation: true, status: true } });
    await this.prisma.groupMember.updateMany({ where: { groupId, sharingLocation: true }, data: { sharingLocation: false, sharingEndedAt: new Date() } });
    await this.prisma.groupLiveLocation.deleteMany({ where: { groupId } });
    await this.redis.del(this.hashKey(groupId), this.sosKey(groupId));
    await this.redis.srem('live:groups', groupId);
    this.invalidate(groupId);
    for (const m of members) {
      if (m.sharingLocation) this.realtime.emitToUser(m.userId, 'sharing:ended', { groupId, reason });
      this.realtime.removeFromGroup(groupId, m.userId);
    }
  }

  async endSharingForUser(userId: string, reason: SharingEndReason): Promise<void> {
    const rows = await this.prisma.groupMember.findMany({ where: { userId, sharingLocation: true }, select: { id: true, groupId: true } });
    for (const r of rows) {
      await this.endSharing(r.groupId, r.id, userId, reason);
      this.realtime.removeFromGroup(r.groupId, userId);
    }
  }

  @OnEvent('account.deactivated')
  @OnEvent('account.deleted')
  async onAccountInactive(e: { userId: string }): Promise<void> {
    await this.endSharingForUser(e.userId, 'account_inactive').catch((err: unknown) => this.logger.warn(`could not end sharing: ${err instanceof Error ? err.message : String(err)}`));
  }

  /* ───────────── Positions ───────────── */

  async updateLocation(userId: string, groupId: string, fix: LocationInput): Promise<ParticipantLiveDto> {
    const g = await this.ctx(groupId);
    const me = g?.members.get(userId);
    if (!g || !me) throw new RtError('not_a_member');
    if (g.status !== 'LIVE') throw new RtError('group_not_live');
    if (!me.sharing) throw new RtError('not_sharing');

    const now = Date.now();
    let at = now;
    if (fix.recordedAt) {
      const t = new Date(fix.recordedAt).getTime();
      if (now - t > this.maxFixAgeMs) throw new RtError('stale_location');
      at = Math.min(t, now);
    }
    if (this.minIntervalMs > 0 && (await this.redis.set(`live:rl:${me.memberId}`, '1', 'PX', this.minIntervalMs, 'NX')) === null) throw new RtError('rate_limited');

    const here = { latitude: fix.latitude, longitude: fix.longitude };
    const along = progressAlong(g.path, here);
    const previousRaw = await this.redis.hget(this.hashKey(groupId), me.memberId);
    const previous = previousRaw ? (JSON.parse(previousRaw) as LiveState) : null;
    if (previous && previous.at > at) throw new RtError('stale_location');

    const state: LiveState = {
      m: me.memberId,
      u: userId,
      lat: fix.latitude,
      lng: fix.longitude,
      spd: fix.speedMps ?? null,
      hdg: fix.headingDeg ?? null,
      acc: fix.accuracyM ?? null,
      bat: fix.batteryPct ?? null,
      prog: along.progress,
      dist: along.distanceAlongM,
      gap: 0,
      sep: false,
      off: false,
      at,
    };

    // Gap = distance along the route from the middle of the riders who are currently online.
    const others = (await this.states(g)).filter((s) => s.m !== me.memberId && now - s.at <= this.offlineAfterMs);
    if (others.length > 0) {
      const sorted = [...others.map((s) => s.dist), state.dist].sort((a, b) => a - b);
      const mid = sorted.length % 2 ? sorted[(sorted.length - 1) / 2]! : (sorted[sorted.length / 2 - 1]! + sorted[sorted.length / 2]!) / 2;
      state.gap = Math.abs(state.dist - mid);
    }
    // Hysteresis: once separated, stay separated until clearly back with the group.
    state.sep = previous?.sep ? state.gap > g.thresholdM * 0.7 : state.gap > g.thresholdM;

    await this.redis.hset(this.hashKey(groupId), me.memberId, JSON.stringify(state));
    await this.redis.sadd('live:groups', groupId);

    const sos = new Set(await this.redis.smembers(this.sosKey(groupId)));
    const dto = this.toDto(state, g, sos, now);
    const statusChanged = !previous || previous.sep !== state.sep || previous.off;
    if (statusChanged || (await this.redis.set(`live:persist:${me.memberId}`, '1', 'PX', this.persistEveryMs, 'NX')) !== null) await this.persist(groupId, state, dto.status);

    this.realtime.emitToGroup(groupId, this.recipients(g, userId), 'participant:update', { groupId, participant: dto });

    if (state.sep && !previous?.sep && (await this.redis.set(`live:sepcd:${me.memberId}`, '1', 'PX', this.separationCooldownMs, 'NX')) !== null) {
      await this.separationAlert(g, userId, me, state);
    }
    return dto;
  }

  private async persist(groupId: string, s: LiveState, status: ParticipantStatus): Promise<void> {
    const data = {
      groupId,
      lat: s.lat,
      lng: s.lng,
      speedMps: s.spd,
      headingDeg: s.hdg,
      accuracyM: s.acc,
      batteryPct: s.bat,
      status: status.toUpperCase() as LiveStatus,
      progress: s.prog,
      distanceM: s.dist,
      gapM: s.gap,
      recordedAt: new Date(s.at),
    };
    await this.prisma.groupLiveLocation.upsert({ where: { memberId: s.m }, create: { memberId: s.m, ...data }, update: data }).catch((e: unknown) => {
      // The member row can vanish between the check and the write (left the ride).
      this.logger.debug(`live position not persisted: ${e instanceof Error ? e.name : 'error'}`);
    });
  }

  private async separationAlert(g: GroupCtx, userId: string, me: { memberId: string; name: string }, s: LiveState): Promise<void> {
    const gapKm = Math.round(s.gap / 100) / 10;
    await this.prisma.groupEvent.create({ data: { groupId: g.id, kind: 'ALERT', label: `${me.name} is ${gapKm} km from the group`, actorId: userId, data: { kind: 'separation', gapM: Math.round(s.gap) } } });
    const to = this.recipients(g, userId);
    this.realtime.emitToGroup(g.id, to, 'group:alert', { groupId: g.id, kind: 'separation', participantId: me.memberId, userId, gapKm });
    for (const u of to) {
      await this.notifications.notify({
        userId: u,
        type: 'SEPARATION',
        actorId: u === userId ? undefined : userId,
        text: u === userId ? `You are ${gapKm} km from the group in ${g.name}` : `is ${gapKm} km from the group in ${g.name}`,
        target: { kind: 'groupMap', id: g.id },
        data: { groupId: g.id, participantId: me.memberId, gapKm },
      });
    }
  }

  /* ───────────── Offline and expiry ───────────── */

  @Interval(15_000)
  async scheduledSweep(): Promise<void> {
    if (env.NODE_ENV === 'test') return;
    // One instance sweeps at a time.
    if ((await this.redis.set('live:sweep:lock', '1', 'PX', 12_000, 'NX')) === null) return;
    await this.sweep().catch((e: unknown) => this.logger.warn(`live sweep failed: ${e instanceof Error ? e.message : String(e)}`));
  }

  /** Announces riders who went quiet as offline and ends sharing that has been silent too long. */
  async sweep(now = Date.now()): Promise<{ offline: number; expired: number }> {
    let offline = 0;
    let expired = 0;
    for (const groupId of await this.redis.smembers('live:groups')) {
      const g = await this.ctx(groupId, true);
      const raw = await this.redis.hgetall(this.hashKey(groupId));
      const all = Object.values(raw).map((v) => JSON.parse(v) as LiveState);
      if (!g || g.status !== 'LIVE' || all.length === 0) {
        if (!g || g.status !== 'LIVE') await this.redis.del(this.hashKey(groupId), this.sosKey(groupId));
        await this.redis.srem('live:groups', groupId);
        continue;
      }
      const sos = new Set(await this.redis.smembers(this.sosKey(groupId)));
      for (const s of all) {
        if (now - s.at > this.sharingIdleExpiryMs || !g.members.get(s.u)?.sharing) {
          const wasSharing = g.members.get(s.u)?.sharing === true;
          await this.endSharing(groupId, s.m, s.u, 'expired');
          if (wasSharing) expired++;
        } else if (!s.off && now - s.at > this.offlineAfterMs) {
          s.off = true;
          await this.redis.hset(this.hashKey(groupId), s.m, JSON.stringify(s));
          const dto = this.toDto(s, g, sos, now);
          await this.persist(groupId, s, dto.status);
          this.realtime.emitToGroup(groupId, this.recipients(g, s.u), 'participant:update', { groupId, participant: dto });
          offline++;
        }
      }
    }
    // People who turned sharing on but whose device never (or no longer) reports.
    const idle = await this.prisma.groupMember.findMany({
      where: { sharingLocation: true, sharingStartedAt: { lt: new Date(now - this.sharingIdleExpiryMs) } },
      select: { id: true, groupId: true, userId: true },
      take: 500,
    });
    for (const m of idle) {
      const raw = await this.redis.hget(this.hashKey(m.groupId), m.id);
      if (raw && now - (JSON.parse(raw) as LiveState).at <= this.sharingIdleExpiryMs) continue;
      await this.endSharing(m.groupId, m.id, m.userId, 'expired');
      expired++;
    }
    return { offline, expired };
  }

  /* ───────────── Emergency alerts ───────────── */

  private toAlertDto(a: EmergencyAlert, userId: string): EmergencyAlertDto {
    return {
      id: a.id,
      groupId: a.groupId,
      type: enumToApi(a.type),
      participantId: a.memberId,
      userId,
      raisedAt: a.raisedAt.toISOString(),
      resolvedAt: a.resolvedAt?.toISOString(),
      note: a.note ?? undefined,
      status: a.status.toLowerCase() as EmergencyAlertDto['status'],
      coord: a.lat !== null && a.lng !== null ? { latitude: a.lat, longitude: a.lng } : undefined,
    };
  }

  /**
   * Tells the other members of the ride, inside Waylo, that this rider needs
   * help. It does NOT contact emergency services or anyone outside the ride.
   */
  async raiseEmergency(userId: string, groupId: string, input: RaiseEmergencyInput): Promise<{ alert: EmergencyAlertDto; notice: string }> {
    const g = await this.ctx(groupId, true);
    const me = g?.members.get(userId);
    if (!g || !me) throw new RtError('not_a_member');
    if (g.status !== 'LIVE') throw new RtError('group_not_live');

    const existing = await this.prisma.emergencyAlert.findFirst({ where: { groupId, memberId: me.memberId, status: 'ACTIVE' } });
    if (existing) return { alert: this.toAlertDto(existing, userId), notice: EMERGENCY_NOTICE };

    // Location: what the rider sent with the alert, else the position they are already sharing with the ride. Never guessed.
    let coord = input.coord;
    if (!coord && me.sharing) {
      const raw = await this.redis.hget(this.hashKey(groupId), me.memberId);
      if (raw) {
        const s = JSON.parse(raw) as LiveState;
        coord = { latitude: s.lat, longitude: s.lng };
      }
    }
    const alert = await this.prisma.emergencyAlert.create({
      data: { groupId, memberId: me.memberId, type: input.type.toUpperCase() as EmergencyAlert['type'], note: input.note ?? null, lat: coord?.latitude ?? null, lng: coord?.longitude ?? null },
    });
    await this.redis.sadd(this.sosKey(groupId), me.memberId);
    await this.prisma.groupEvent.create({ data: { groupId, kind: 'ALERT', label: `${me.name} raised an emergency alert (${input.type})`, actorId: userId, data: { kind: 'emergency', alertId: alert.id } } });

    const dto = this.toAlertDto(alert, userId);
    const to = this.recipients(g, userId);
    this.realtime.emitToUsers(to, 'emergency:raised', { groupId, alert: dto, notice: EMERGENCY_NOTICE });
    await this.announceStatus(g, me.memberId);
    for (const u of to) {
      if (u === userId) continue;
      await this.notifications.notify({
        userId: u,
        type: 'EMERGENCY',
        actorId: userId,
        text: `raised an emergency alert in ${g.name}: ${input.type}`,
        target: { kind: 'groupMap', id: groupId },
        data: { groupId, alertId: alert.id, emergencyType: input.type },
        force: true,
      });
    }
    return { alert: dto, notice: EMERGENCY_NOTICE };
  }

  /** The rider who raised it (or the organiser) marks it resolved; only the rider can cancel it. */
  async updateEmergency(userId: string, groupId: string, alertId: string, status: 'resolved' | 'cancelled'): Promise<EmergencyAlertDto> {
    const g = await this.ctx(groupId, true);
    if (!g?.members.has(userId)) throw new RtError('not_a_member');
    const alert = await this.prisma.emergencyAlert.findFirst({ where: { id: alertId, groupId }, include: { member: { select: { userId: true } } } });
    if (!alert) throw new RtError('not_found');
    const mine = alert.member.userId === userId;
    if (!mine && !(status === 'resolved' && g.organiserId === userId)) throw new RtError('forbidden');
    if (alert.status !== 'ACTIVE') return this.toAlertDto(alert, alert.member.userId);

    const updated = await this.prisma.emergencyAlert.update({ where: { id: alertId }, data: { status: status === 'resolved' ? 'RESOLVED' : 'CANCELLED', resolvedAt: new Date() } });
    if ((await this.prisma.emergencyAlert.count({ where: { groupId, memberId: alert.memberId, status: 'ACTIVE' } })) === 0) await this.redis.srem(this.sosKey(groupId), alert.memberId);
    const dto = this.toAlertDto(updated, alert.member.userId);
    this.realtime.emitToUsers([...new Set([...this.recipients(g, alert.member.userId), alert.member.userId])], 'emergency:updated', { groupId, alert: dto });
    await this.announceStatus(g, alert.memberId);
    return dto;
  }

  async listEmergencies(userId: string, groupId: string): Promise<{ items: EmergencyAlertDto[]; notice: string }> {
    const g = await this.ctx(groupId, true);
    if (!g?.members.has(userId)) throw new RtError('not_a_member');
    const rows = await this.prisma.emergencyAlert.findMany({ where: { groupId }, orderBy: { raisedAt: 'desc' }, take: 100, include: { member: { select: { userId: true } } } });
    return {
      items: rows.filter((a) => a.member.userId === userId || !g.blocked.has(pair(a.member.userId, userId))).map((a) => this.toAlertDto(a, a.member.userId)),
      notice: EMERGENCY_NOTICE,
    };
  }

  /** Re-sends a sharing member's marker after their status changed for a reason other than a new position. */
  private async announceStatus(g: GroupCtx, memberId: string): Promise<void> {
    const raw = await this.redis.hget(this.hashKey(g.id), memberId);
    if (!raw) return;
    const s = JSON.parse(raw) as LiveState;
    if (!g.members.get(s.u)?.sharing) return;
    const sos = new Set(await this.redis.smembers(this.sosKey(g.id)));
    this.realtime.emitToGroup(g.id, this.recipients(g, s.u), 'participant:update', { groupId: g.id, participant: this.toDto(s, g, sos, Date.now()) });
  }
}
