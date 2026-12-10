import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { decodePolyline, encodePolyline, simplifyPath, toLineStringWkt } from '../../common/geo/geo.js';
import { PrismaService, type Tx } from '../../common/prisma/prisma.service.js';
import type { ActivityStop, ActivityType } from '../../generated/prisma/client.js';
import { MapsService } from '../maps/maps.service.js';
import {
  analyzeActivity,
  type AnalysisResult,
  applyMask,
  bestEffortSec,
  buildSegments,
  cumulativeDistances,
  elevationChange,
  indexAtTime,
  type PrivacyOptions,
  publicPolyline,
  type RawSample,
  type SegmentPlace,
  visibilityMask,
} from './engine/index.js';

export const ACTIVITY_COMPLETED = 'activity.completed';
export const ACTIVITY_UPDATED = 'activity.updated';

/** Payload of the `activity.completed` event (challenges, feeds and groups listen to it). */
export interface ActivityCompletedEvent {
  activityId: string;
  userId: string;
  type: ActivityType;
  distanceM: number;
  movingSec: number;
  elevationGainM: number | null;
  startedAt: Date | null;
  endedAt: Date | null;
  groupId: string | null;
}

/** Activities shorter than this never set a personal record. */
const MIN_RECORD_DISTANCE_M = 500;
const EFFORTS: Partial<Record<ActivityType, { key: string; label: string; meters: number }[]>> = {
  RUNNING: [
    { key: 'fastest_1k', label: 'Fastest 1 km', meters: 1000 },
    { key: 'fastest_5k', label: 'Fastest 5 km', meters: 5000 },
    { key: 'fastest_10k', label: 'Fastest 10 km', meters: 10_000 },
  ],
  WALKING: [
    { key: 'fastest_1k', label: 'Fastest 1 km', meters: 1000 },
    { key: 'fastest_5k', label: 'Fastest 5 km', meters: 5000 },
  ],
  HIKING: [
    { key: 'fastest_1k', label: 'Fastest 1 km', meters: 1000 },
    { key: 'fastest_5k', label: 'Fastest 5 km', meters: 5000 },
  ],
  CYCLING: [
    { key: 'fastest_10k', label: 'Fastest 10 km', meters: 10_000 },
    { key: 'fastest_40k', label: 'Fastest 40 km', meters: 40_000 },
  ],
};
const LONGEST_LABEL: Record<ActivityType, string> = {
  MOTORCYCLE: 'Longest ride',
  CAR: 'Longest drive',
  CYCLING: 'Longest ride',
  RUNNING: 'Longest run',
  WALKING: 'Longest walk',
  HIKING: 'Longest hike',
};

interface RecordCandidate {
  key: string;
  label: string;
  value: number;
  unit: string;
  /** Lower is better for times over a fixed distance. */
  lowerIsBetter: boolean;
}

const stopEnd = (s: Pick<ActivityStop, 'arrivedAt' | 'departedAt' | 'durationSec'>) => (s.departedAt ?? new Date(s.arrivedAt.getTime() + s.durationSec * 1000)).getTime();

/**
 * Turns the raw samples of an activity into everything derived from them.
 * Idempotent: running it again (late upload, type change, manual reprocess)
 * rebuilds the derived rows from the stored samples and keeps what the user
 * decided by hand (confirmed, ignored, edited and manual stops).
 */
@Injectable()
export class ActivityProcessingService {
  private readonly logger = new Logger(ActivityProcessingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly maps: MapsService,
    private readonly events: EventEmitter2,
  ) {}

  /** The owner's route privacy settings. */
  async privacyFor(userId: string): Promise<PrivacyOptions> {
    const [user, zones] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { hideRouteEndsM: true } }),
      this.prisma.privacyZone.findMany({ where: { userId }, select: { lat: true, lng: true, radiusM: true } }),
    ]);
    return { hideEndsM: user?.hideRouteEndsM ?? 500, zones };
  }

  private async loadSamples(activityId: string): Promise<RawSample[]> {
    const rows = await this.prisma.activityPoint.findMany({
      where: { activityId },
      orderBy: { seq: 'asc' },
      select: { seq: true, recordedAt: true, lat: true, lng: true, altitudeM: true, speedMps: true, headingDeg: true, accuracyM: true, altitudeAccuracyM: true, cadenceRpm: true, powerW: true, heartRateBpm: true, paused: true },
    });
    return rows.map((r) => ({
      seq: r.seq,
      t: r.recordedAt.getTime(),
      lat: r.lat,
      lng: r.lng,
      alt: r.altitudeM,
      speed: r.speedMps,
      heading: r.headingDeg,
      acc: r.accuracyM,
      altAcc: r.altitudeAccuracyM,
      cadence: r.cadenceRpm,
      power: r.powerW,
      hr: r.heartRateBpm,
      paused: r.paused,
    }));
  }

  private async analyze(activityId: string, userId: string, type: ActivityType): Promise<AnalysisResult> {
    const [samples, privacy] = await Promise.all([this.loadSamples(activityId), this.privacyFor(userId)]);
    return analyzeActivity(samples, type, privacy);
  }

  /** Stores the filter's verdict beside each raw sample (samples are never deleted). */
  private async storeVerdicts(activityId: string, analysis: AnalysisResult): Promise<void> {
    await this.prisma.activityPoint.updateMany({ where: { activityId, accepted: false }, data: { accepted: true, rejectReason: null } });
    const byReason = new Map<string, number[]>();
    for (const v of analysis.verdicts) {
      if (v.accepted) continue;
      const list = byReason.get(v.reason ?? 'rejected') ?? [];
      list.push(v.seq);
      byReason.set(v.reason ?? 'rejected', list);
    }
    for (const [reason, seqs] of byReason) {
      for (let i = 0; i < seqs.length; i += 5000) {
        await this.prisma.activityPoint.updateMany({ where: { activityId, seq: { in: seqs.slice(i, i + 5000) } }, data: { accepted: false, rejectReason: reason } });
      }
    }
  }

  /**
   * The full pipeline. Returns false when the activity does not exist.
   * `completedNow` is true only for the finish call that completes the
   * activity: it emits `activity.completed` exactly once.
   */
  async process(activityId: string, opts: { completedNow?: boolean } = {}): Promise<boolean> {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { id: true, userId: true, type: true, status: true, source: true, startedAt: true, endedAt: true, startName: true, endName: true, groupId: true, deletedAt: true },
    });
    if (!activity) return false;
    const analysis = await this.analyze(activity.id, activity.userId, activity.type);
    await this.storeVerdicts(activity.id, analysis);

    const pts = analysis.series.points;
    const first = pts[0];
    const last = pts[pts.length - 1];
    // The track's time offsets count from the first accepted fix, so that is the activity's start.
    const startedAt = first ? new Date(first.t) : activity.startedAt;
    const endedAt = last && (!activity.endedAt || last.t > activity.endedAt.getTime()) ? new Date(last.t) : activity.endedAt;
    const s = analysis.stats;
    const routePath = analysis.routePolyline ? decodePolyline(analysis.routePolyline) : [];
    const wkt = toLineStringWkt(routePath);

    await this.prisma.$transaction(async (tx) => {
      await tx.activity.update({
        where: { id: activity.id },
        data: {
          startedAt,
          endedAt,
          startLat: first?.lat ?? null,
          startLng: first?.lng ?? null,
          endLat: last?.lat ?? null,
          endLng: last?.lng ?? null,
          distanceM: s.distanceM,
          elapsedSec: Math.round(s.elapsedSec),
          movingSec: Math.round(s.movingSec),
          stoppedSec: Math.round(s.stoppedSec),
          avgSpeedKmh: s.avgSpeedKmh,
          movingAvgSpeedKmh: s.movingAvgSpeedKmh,
          maxSpeedKmh: s.maxSpeedKmh,
          elevationGainM: s.elevationGainM,
          elevationLossM: s.elevationLossM,
          avgCadenceRpm: s.avgCadenceRpm,
          avgPowerW: s.avgPowerW,
          avgHeartRateBpm: s.avgHeartRateBpm,
          pointCount: analysis.acceptedCount,
          routePolyline: analysis.routePolyline,
          publicRoutePolyline: analysis.publicRoutePolyline,
          roadSnapped: false,
          processedAt: new Date(),
        },
      });
      if (wkt) await tx.$executeRaw`UPDATE "activities" SET "route" = ST_GeomFromText(${wkt}, 4326) WHERE "id" = ${activity.id}::uuid`;
      else await tx.$executeRaw`UPDATE "activities" SET "route" = NULL WHERE "id" = ${activity.id}::uuid`;

      const t = analysis.track;
      const trackData = { polyline: encodePolyline(t.path), timeOffsetsSec: t.timeOffsetsSec, speedsKmh: t.speedsKmh, elevationsM: t.elevationsM, distancesM: t.distancesM };
      if (t.path.length) await tx.activityTrack.upsert({ where: { activityId: activity.id }, create: { activityId: activity.id, ...trackData }, update: trackData });
      else await tx.activityTrack.deleteMany({ where: { activityId: activity.id } });

      // Stops: replace untouched suggestions only. Anything the user confirmed, ignored, edited or added stays.
      await tx.activityStop.deleteMany({ where: { activityId: activity.id, source: 'AUTO', status: 'SUGGESTED' } });
      const kept = await tx.activityStop.findMany({ where: { activityId: activity.id } });
      const fresh = analysis.stops.filter((d) => !kept.some((k) => d.arrivedAt < stopEnd(k) && d.departedAt > k.arrivedAt.getTime()));
      if (fresh.length) {
        await tx.activityStop.createMany({
          data: fresh.map((d) => ({
            activityId: activity.id,
            lat: d.lat,
            lng: d.lng,
            arrivedAt: new Date(d.arrivedAt),
            departedAt: new Date(d.departedAt),
            durationSec: d.durationSec,
            distanceFromStartM: d.distanceFromStartM,
            pointSeq: d.pointSeq,
          })),
        });
      }
      for (const k of kept) {
        if (!pts.length) break;
        const p = pts[indexAtTime(pts, k.arrivedAt.getTime())]!;
        if (Math.abs(p.distM - k.distanceFromStartM) > 1) await tx.activityStop.update({ where: { id: k.id }, data: { distanceFromStartM: p.distM } });
      }

      await tx.activitySplit.deleteMany({ where: { activityId: activity.id } });
      if (analysis.splits.length) await tx.activitySplit.createMany({ data: analysis.splits.map((sp) => ({ activityId: activity.id, ...sp, durationSec: Math.round(sp.durationSec), movingSec: Math.round(sp.movingSec) })) });

      await this.writeSegments(tx, activity.id, analysis, { startName: activity.startName, endName: activity.endName });
    });

    const countsForRecords = activity.source !== 'SIMULATED' && !activity.deletedAt && (activity.status === 'COMPLETED' || opts.completedNow);
    if (countsForRecords) await this.updateRecords(activity.userId, activity.type, activity.id, endedAt ?? new Date(), analysis);

    const payload: ActivityCompletedEvent = {
      activityId: activity.id,
      userId: activity.userId,
      type: activity.type,
      distanceM: s.distanceM,
      movingSec: Math.round(s.movingSec),
      elevationGainM: s.elevationGainM,
      startedAt,
      endedAt,
      groupId: activity.groupId,
    };
    // Listeners must never fail the request that finished the activity.
    try {
      if (opts.completedNow) await this.events.emitAsync(ACTIVITY_COMPLETED, payload);
      else this.events.emit(ACTIVITY_UPDATED, payload);
    } catch (e) {
      this.logger.warn(`listener failed for ${opts.completedNow ? ACTIVITY_COMPLETED : ACTIVITY_UPDATED}: ${e instanceof Error ? e.name : 'error'}`);
    }
    return true;
  }

  /** Rebuilds the legs between places and the stop count from the current stops. */
  private async writeSegments(tx: Tx, activityId: string, analysis: AnalysisResult, names: { startName: string; endName: string }): Promise<void> {
    const pts = analysis.series.points;
    const stops = (await tx.activityStop.findMany({ where: { activityId, status: { not: 'IGNORED' } }, orderBy: { arrivedAt: 'asc' } })).filter(
      (st) => pts.length > 0 && st.arrivedAt.getTime() >= pts[0]!.t && st.arrivedAt.getTime() <= pts[pts.length - 1]!.t,
    );
    await tx.activitySegment.deleteMany({ where: { activityId } });
    if (pts.length >= 2) {
      const places: SegmentPlace[] = [
        { name: names.startName || 'Start', arrivedAt: pts[0]!.t, departedAt: pts[0]!.t },
        ...stops.map((st, i) => ({ name: st.name || `Stop ${i + 1}`, arrivedAt: st.arrivedAt.getTime(), departedAt: stopEnd(st) })),
        { name: names.endName || 'Finish', arrivedAt: pts[pts.length - 1]!.t, departedAt: pts[pts.length - 1]!.t },
      ];
      const segments = buildSegments(pts, places);
      if (segments.length) {
        await tx.activitySegment.createMany({
          data: segments.map((g) => ({
            activityId,
            index: g.index,
            fromName: g.fromName,
            toName: g.toName,
            distanceM: g.distanceM,
            durationSec: Math.round(g.durationSec),
            movingSec: Math.round(g.movingSec),
            avgSpeedKmh: g.avgSpeedKmh,
            startAt: new Date(g.startAt),
            endAt: new Date(g.endAt),
            startSeq: g.startSeq,
            endSeq: g.endSeq,
          })),
        });
      }
    }
    await tx.activity.update({ where: { id: activityId }, data: { stopCount: stops.length } });
  }

  /** After a stop was confirmed, ignored, edited, added, merged or removed. */
  async recomputeSegments(activityId: string): Promise<void> {
    const activity = await this.prisma.activity.findUnique({ where: { id: activityId }, select: { id: true, userId: true, type: true, status: true, startName: true, endName: true } });
    if (!activity || activity.status !== 'COMPLETED') return;
    const analysis = await this.analyze(activity.id, activity.userId, activity.type);
    await this.prisma.$transaction((tx) => this.writeSegments(tx, activity.id, analysis, activity));
  }

  /** Distance from the start at a moment of the activity (for manual stops). Null without a track. */
  async distanceAt(activityId: string, when: Date): Promise<number | null> {
    const track = await this.prisma.activityTrack.findUnique({ where: { activityId }, select: { timeOffsetsSec: true, distancesM: true } });
    const activity = await this.prisma.activity.findUnique({ where: { id: activityId }, select: { startedAt: true } });
    if (!track || !activity?.startedAt || !track.distancesM.length) return null;
    const off = (when.getTime() - activity.startedAt.getTime()) / 1000;
    let d = track.distancesM[0]!;
    for (let i = 0; i < track.timeOffsetsSec.length && track.timeOffsetsSec[i]! <= off; i++) d = track.distancesM[i]!;
    return d;
  }

  /* ───────────── Personal records ───────────── */

  private candidates(type: ActivityType, analysis: AnalysisResult): RecordCandidate[] {
    const s = analysis.stats;
    if (s.distanceM < MIN_RECORD_DISTANCE_M) return [];
    const out: RecordCandidate[] = [
      { key: 'longest_distance', label: LONGEST_LABEL[type], value: s.distanceM / 1000, unit: 'km', lowerIsBetter: false },
      { key: 'longest_duration', label: 'Longest moving time', value: Math.round(s.movingSec), unit: 's', lowerIsBetter: false },
    ];
    if (s.elevationGainM !== null && s.elevationGainM > 0) out.push({ key: 'max_elevation_gain', label: 'Most elevation gain', value: s.elevationGainM, unit: 'm', lowerIsBetter: false });
    if (s.distanceM >= 1000 && s.movingAvgSpeedKmh > 0) out.push({ key: 'fastest_avg_speed', label: 'Fastest average speed', value: s.movingAvgSpeedKmh, unit: 'km/h', lowerIsBetter: false });
    for (const e of EFFORTS[type] ?? []) {
      const sec = bestEffortSec(analysis.series.points, e.meters);
      if (sec !== null && sec > 0) out.push({ key: e.key, label: e.label, value: Math.round(sec), unit: 's', lowerIsBetter: true });
    }
    return out;
  }

  private async updateRecords(userId: string, type: ActivityType, activityId: string, achievedAt: Date, analysis: AnalysisResult): Promise<void> {
    const cands = this.candidates(type, analysis);
    const existing = await this.prisma.personalRecord.findMany({ where: { userId, type } });
    let rebuild = false;
    for (const c of cands) {
      const cur = existing.find((r) => r.key === c.key);
      const better = !cur || (c.lowerIsBetter ? c.value < cur.value : c.value > cur.value);
      if (better) {
        const data = { label: c.label, value: c.value, unit: c.unit, activityId, achievedAt };
        await this.prisma.personalRecord.upsert({ where: { userId_type_key: { userId, type, key: c.key } }, create: { userId, type, key: c.key, ...data }, update: data });
      } else if (cur.activityId === activityId && cur.value !== c.value) rebuild = true; // this activity held the record and got worse on reprocess
    }
    // Records this activity held but no longer qualifies for.
    if (existing.some((r) => r.activityId === activityId && !cands.some((c) => c.key === r.key))) rebuild = true;
    if (rebuild) await this.rebuildRecords(userId, type);
  }

  /**
   * Recomputes a user's records for one activity type from every completed
   * activity. Used when a record holder is deleted, changes type or gets
   * worse on reprocess. Bounded: looks at the 200 longest activities.
   */
  async rebuildRecords(userId: string, type: ActivityType): Promise<void> {
    const list = await this.prisma.activity.findMany({
      where: { userId, type, status: 'COMPLETED', deletedAt: null, source: { not: 'SIMULATED' }, distanceM: { gte: MIN_RECORD_DISTANCE_M } },
      orderBy: { distanceM: 'desc' },
      take: 200,
      select: { id: true, endedAt: true, createdAt: true },
    });
    const privacy: PrivacyOptions = { hideEndsM: 0, zones: [] };
    const best = new Map<string, RecordCandidate & { activityId: string; achievedAt: Date }>();
    for (const a of list) {
      const analysis = analyzeActivity(await this.loadSamples(a.id), type, privacy);
      for (const c of this.candidates(type, analysis)) {
        const cur = best.get(c.key);
        if (!cur || (c.lowerIsBetter ? c.value < cur.value : c.value > cur.value)) best.set(c.key, { ...c, activityId: a.id, achievedAt: a.endedAt ?? a.createdAt });
      }
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.personalRecord.deleteMany({ where: { userId, type } });
      if (best.size) await tx.personalRecord.createMany({ data: [...best.values()].map((b) => ({ userId, type, key: b.key, label: b.label, value: b.value, unit: b.unit, activityId: b.activityId, achievedAt: b.achievedAt })) });
    });
  }

  /** Call after an activity stops counting (deleted) or changes type. */
  async releaseRecords(userId: string, activityId: string, types: ActivityType[]): Promise<void> {
    const held = await this.prisma.personalRecord.findMany({ where: { userId, activityId }, select: { type: true } });
    for (const type of new Set([...held.map((h) => h.type), ...types])) await this.rebuildRecords(userId, type);
  }

  /* ───────────── Privacy changes ───────────── */

  /** Recomputes the stored public polyline of every activity after the owner changed their privacy settings. */
  async refreshPublicRoutes(userId: string): Promise<number> {
    const privacy = await this.privacyFor(userId);
    let cursor: string | undefined;
    let updated = 0;
    for (;;) {
      const batch = await this.prisma.activity.findMany({
        where: { userId, routePolyline: { not: null } },
        orderBy: { id: 'asc' },
        take: 100,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: { id: true, routePolyline: true, publicRoutePolyline: true, roadSnapped: true, track: true },
      });
      if (!batch.length) break;
      for (const a of batch) {
        const next = this.publicRouteOf(a, privacy);
        if (next !== a.publicRoutePolyline) {
          await this.prisma.activity.update({ where: { id: a.id }, data: { publicRoutePolyline: next } });
          updated++;
        }
      }
      cursor = batch[batch.length - 1]!.id;
    }
    return updated;
  }

  private publicRouteOf(a: { routePolyline: string | null; roadSnapped: boolean; track: { polyline: string; distancesM: number[] } | null }, privacy: PrivacyOptions): string | null {
    if (a.roadSnapped && a.routePolyline) return this.maskPolyline(a.routePolyline, privacy);
    if (!a.track) return null;
    const path = decodePolyline(a.track.polyline);
    if (path.length !== a.track.distancesM.length) return null;
    return publicPolyline({ path, distancesM: a.track.distancesM, seqs: [], timeOffsetsSec: [], speedsKmh: [], elevationsM: [] }, privacy);
  }

  private maskPolyline(polyline: string, privacy: PrivacyOptions): string | null {
    const path = decodePolyline(polyline);
    const visible = applyMask(path, visibilityMask(path, cumulativeDistances(path), privacy));
    return visible.length >= 2 ? encodePolyline(visible) : null;
  }

  /* ───────────── Optional Google Maps enrichment (background job) ───────────── */

  /**
   * Place names, road snapping (drives / motorcycle rides) and terrain
   * elevation when the device recorded none. Does nothing without a Google
   * Maps server key. A handful of requests per ACTIVITY, never per sample.
   */
  async enhance(activityId: string): Promise<void> {
    if (!this.maps.enabled) return;
    const a = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { id: true, userId: true, type: true, status: true, deletedAt: true, startLat: true, startLng: true, endLat: true, endLng: true, startName: true, endName: true, routePolyline: true, elevationGainM: true, roadSnapped: true, track: true },
    });
    if (!a || a.deletedAt || a.status !== 'COMPLETED') return;

    // 1. Names (cached per ~110 m cell by MapsService). Nothing is written when Google has no answer.
    const data: { startName?: string; endName?: string } = {};
    if (a.startLat !== null && a.startLng !== null) {
      const place = await this.maps.reverseGeocode({ latitude: a.startLat, longitude: a.startLng });
      if (place?.name) data.startName = place.name;
    }
    if (a.endLat !== null && a.endLng !== null) {
      const place = await this.maps.reverseGeocode({ latitude: a.endLat, longitude: a.endLng });
      if (place?.name) data.endName = place.name;
    }
    if (Object.keys(data).length) await this.prisma.activity.update({ where: { id: a.id }, data });
    const unnamed = await this.prisma.activityStop.findMany({ where: { activityId: a.id, name: '', status: { not: 'IGNORED' } }, orderBy: { arrivedAt: 'asc' }, take: 12 });
    for (const st of unnamed) {
      const place = await this.maps.reverseGeocode({ latitude: st.lat, longitude: st.lng });
      if (place?.name) await this.prisma.activityStop.updateMany({ where: { id: st.id, name: '' }, data: { name: place.name } });
    }
    if (Object.keys(data).length || unnamed.length) await this.recomputeSegments(a.id);

    // 2. Terrain elevation, only when the device gave no reliable altitude.
    if (a.elevationGainM === null && a.track && a.track.elevationsM.length === 0) {
      const path = decodePolyline(a.track.polyline);
      const elev = path.length >= 2 ? await this.maps.elevations(path) : null;
      if (elev && elev.length === path.length) {
        const change = elevationChange(elev);
        await this.prisma.$transaction([
          this.prisma.activityTrack.update({ where: { activityId: a.id }, data: { elevationsM: elev.map((e) => Math.round(e * 10) / 10) } }),
          this.prisma.activity.update({ where: { id: a.id }, data: { elevationGainM: change.gain, elevationLossM: change.loss } }),
        ]);
      }
    }

    // 3. Road snapping for motor vehicles: tidies the drawn line only; distance and times stay as measured.
    if ((a.type === 'CAR' || a.type === 'MOTORCYCLE') && !a.roadSnapped && a.routePolyline) {
      let path = decodePolyline(a.routePolyline);
      for (let tol = 16; path.length > 900 && tol <= 2048; tol *= 2) path = simplifyPath(path, tol);
      const snapped = await this.maps.snapToRoads(path);
      if (snapped && snapped.length >= 2) {
        const tidy = simplifyPath(snapped, 4);
        const polyline = encodePolyline(tidy);
        const wkt = toLineStringWkt(tidy);
        const publicRoute = this.maskPolyline(polyline, await this.privacyFor(a.userId));
        await this.prisma.$transaction(async (tx) => {
          await tx.activity.update({ where: { id: a.id }, data: { routePolyline: polyline, publicRoutePolyline: publicRoute, roadSnapped: true } });
          if (wkt) await tx.$executeRaw`UPDATE "activities" SET "route" = ST_GeomFromText(${wkt}, 4326) WHERE "id" = ${a.id}::uuid`;
        });
      }
    }
  }
}
