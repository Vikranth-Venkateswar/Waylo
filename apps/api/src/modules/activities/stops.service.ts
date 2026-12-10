import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { apiToEnum } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { ActivityStop, StopCategory } from '../../generated/prisma/client.js';
import type { ActivityDto } from './activities.dto.js';
import type { CreateStopInput, UpdateStopInput } from './activities.schemas.js';
import { ActivitiesService } from './activities.service.js';
import { ActivityProcessingService } from './processing.service.js';

const MAX_STOPS = 100;
const endOf = (s: ActivityStop) => s.departedAt ?? new Date(s.arrivedAt.getTime() + s.durationSec * 1000);

/**
 * The owner's edits to the stops of an activity. Every change rebuilds the
 * journey's segments, and survives reprocessing: only untouched automatic
 * suggestions are ever replaced by the pipeline.
 */
@Injectable()
export class ActivityStopsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activities: ActivitiesService,
    private readonly processing: ActivityProcessingService,
  ) {}

  private async editable(userId: string, activityId: string) {
    const a = await this.activities.owned(activityId, userId);
    if (a.status !== 'COMPLETED' && a.status !== 'RECORDING' && a.status !== 'PAUSED') {
      throw new ConflictException({ statusCode: 409, message: `Stops cannot be edited while the activity is ${a.status.toLowerCase()}`, error: 'Conflict', code: 'invalid_transition', status: a.status.toLowerCase() });
    }
    return a;
  }

  private async stop(activityId: string, stopId: string): Promise<ActivityStop> {
    const s = await this.prisma.activityStop.findFirst({ where: { id: stopId, activityId } });
    if (!s) throw new NotFoundException('Stop not found');
    return s;
  }

  private async done(userId: string, activityId: string): Promise<ActivityDto> {
    await this.processing.recomputeSegments(activityId);
    return this.activities.get(userId, activityId);
  }

  /** A stop the automatic detection missed (or one logged by hand while recording). */
  async add(userId: string, activityId: string, input: CreateStopInput): Promise<ActivityDto> {
    const a = await this.editable(userId, activityId);
    const departedAt = input.departedAt ?? input.arrivedAt;
    if (departedAt < input.arrivedAt) throw new BadRequestException('departedAt must not be before arrivedAt');
    if (a.startedAt && input.arrivedAt.getTime() < a.startedAt.getTime() - 60_000) throw new BadRequestException('The stop is before the start of the activity');
    if (a.status === 'COMPLETED' && a.endedAt && departedAt.getTime() > a.endedAt.getTime() + 60_000) throw new BadRequestException('The stop is after the end of the activity');
    if ((await this.prisma.activityStop.count({ where: { activityId } })) >= MAX_STOPS) throw new BadRequestException(`An activity can hold at most ${MAX_STOPS} stops`);
    await this.prisma.activityStop.create({
      data: {
        activityId,
        name: input.name ?? '',
        category: input.category ? apiToEnum<StopCategory>(input.category) : 'OTHER',
        note: input.note || null,
        source: 'MANUAL',
        status: 'CONFIRMED',
        lat: input.latitude,
        lng: input.longitude,
        arrivedAt: input.arrivedAt,
        departedAt,
        durationSec: Math.round((departedAt.getTime() - input.arrivedAt.getTime()) / 1000),
        distanceFromStartM: (await this.processing.distanceAt(activityId, input.arrivedAt)) ?? 0,
      },
    });
    return this.done(userId, activityId);
  }

  /** Rename, categorise, annotate or re-time a stop. Editing a suggestion confirms it. */
  async update(userId: string, activityId: string, stopId: string, input: UpdateStopInput): Promise<ActivityDto> {
    await this.editable(userId, activityId);
    const s = await this.stop(activityId, stopId);
    const arrivedAt = input.arrivedAt ?? s.arrivedAt;
    const departedAt = input.departedAt ?? endOf(s);
    if (departedAt < arrivedAt) throw new BadRequestException('departedAt must not be before arrivedAt');
    const retimed = input.arrivedAt !== undefined || input.departedAt !== undefined;
    await this.prisma.activityStop.update({
      where: { id: stopId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.category ? { category: apiToEnum<StopCategory>(input.category) } : {}),
        ...(input.note !== undefined ? { note: input.note || null } : {}),
        ...(retimed ? { arrivedAt, departedAt, durationSec: Math.round((departedAt.getTime() - arrivedAt.getTime()) / 1000), distanceFromStartM: (await this.processing.distanceAt(activityId, arrivedAt)) ?? s.distanceFromStartM } : {}),
        status: s.status === 'SUGGESTED' ? 'CONFIRMED' : s.status,
      },
    });
    return this.done(userId, activityId);
  }

  async setStatus(userId: string, activityId: string, stopId: string, status: 'CONFIRMED' | 'IGNORED'): Promise<ActivityDto> {
    await this.editable(userId, activityId);
    const s = await this.stop(activityId, stopId);
    if (s.status !== status) await this.prisma.activityStop.update({ where: { id: stopId }, data: { status } });
    return this.done(userId, activityId);
  }

  /**
   * Manual stops are deleted. An automatically detected stop is marked
   * ignored instead, so reprocessing does not suggest it again.
   */
  async remove(userId: string, activityId: string, stopId: string): Promise<void> {
    await this.editable(userId, activityId);
    const s = await this.stop(activityId, stopId);
    if (s.source === 'MANUAL') await this.prisma.activityStop.delete({ where: { id: stopId } });
    else await this.prisma.activityStop.update({ where: { id: stopId }, data: { status: 'IGNORED' } });
    await this.processing.recomputeSegments(activityId);
  }

  /** Joins several stops into one that spans from the earliest arrival to the latest departure. */
  async merge(userId: string, activityId: string, stopIds: string[]): Promise<ActivityDto> {
    await this.editable(userId, activityId);
    const ids = [...new Set(stopIds)];
    if (ids.length < 2) throw new BadRequestException('Choose at least two different stops');
    const stops = await this.prisma.activityStop.findMany({ where: { activityId, id: { in: ids } }, orderBy: { arrivedAt: 'asc' } });
    if (stops.length !== ids.length) throw new NotFoundException('Stop not found');
    const first = stops[0]!;
    // The place is where the user stayed longest; the name, category and notes are the first ones given.
    const longest = stops.reduce((x, y) => (y.durationSec > x.durationSec ? y : x));
    const departedAt = new Date(Math.max(...stops.map((s) => endOf(s).getTime())));
    const notes = stops.map((s) => s.note).filter((n): n is string => !!n);
    await this.prisma.$transaction([
      this.prisma.activityStop.update({
        where: { id: first.id },
        data: {
          name: stops.find((s) => s.name)?.name ?? '',
          category: stops.find((s) => s.category !== 'OTHER')?.category ?? 'OTHER',
          note: notes.length ? notes.join('\n').slice(0, 1000) : null,
          lat: longest.lat,
          lng: longest.lng,
          departedAt,
          durationSec: Math.round((departedAt.getTime() - first.arrivedAt.getTime()) / 1000),
          status: 'CONFIRMED',
        },
      }),
      this.prisma.activityStop.deleteMany({ where: { activityId, id: { in: stops.slice(1).map((s) => s.id) } } }),
    ]);
    return this.done(userId, activityId);
  }
}
