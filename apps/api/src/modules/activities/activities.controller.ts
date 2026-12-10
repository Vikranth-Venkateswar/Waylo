import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { uuidSchema } from '../../common/http/schemas.js';
import {
  type AnalyticsQuery,
  analyticsQuerySchema,
  attachMediaSchema,
  type CreateActivityInput,
  createActivitySchema,
  type CreateStopInput,
  createStopSchema,
  type FeedQuery,
  feedQuerySchema,
  type FinishInput,
  finishSchema,
  type ListActivitiesQuery,
  listActivitiesQuerySchema,
  mergeStopsSchema,
  type PointInput,
  pointsBatchSchema,
  type TransitionInput,
  transitionSchema,
  type UpdateActivityInput,
  updateActivitySchema,
  type UpdateStopInput,
  updateStopSchema,
  userIdOrMeSchema,
} from './activities.schemas.js';
import { ActivitiesService } from './activities.service.js';
import { ActivityAnalyticsService } from './analytics.service.js';
import { ActivityStopsService } from './stops.service.js';

const id = { schema: uuidSchema };

@ApiTags('activities')
@Controller('activities')
export class ActivitiesController {
  constructor(
    private readonly activities: ActivitiesService,
    private readonly stops: ActivityStopsService,
  ) {}

  /** Idempotent on `clientId`: 201 when created, 200 when the same request was already applied. */
  @Post()
  async create(@CurrentUser('id') userId: string, @Body({ schema: createActivitySchema }) body: CreateActivityInput, @Res({ passthrough: true }) res: Response) {
    const { activity, created } = await this.activities.create(userId, body);
    res.status(created ? 201 : 200);
    return activity;
  }

  // Static paths are declared before ":id" so they are never read as an id.
  @Get('feed')
  feed(@CurrentUser('id') userId: string, @Query({ schema: feedQuerySchema }) query: FeedQuery) {
    return this.activities.feed(userId, query);
  }

  @Get('active')
  active(@CurrentUser('id') userId: string) {
    return this.activities.active(userId);
  }

  @Get(':id')
  get(@CurrentUser('id') userId: string, @Param('id', id) activityId: string) {
    return this.activities.get(userId, activityId);
  }

  @Get(':id/replay')
  replay(@CurrentUser('id') userId: string, @Param('id', id) activityId: string) {
    return this.activities.replay(userId, activityId);
  }

  @Patch(':id')
  update(@CurrentUser('id') userId: string, @Param('id', id) activityId: string, @Body({ schema: updateActivitySchema }) body: UpdateActivityInput) {
    return this.activities.update(userId, activityId, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser('id') userId: string, @Param('id', id) activityId: string): Promise<void> {
    await this.activities.remove(userId, activityId);
  }

  /* ── lifecycle ── */

  @Post(':id/ready')
  @HttpCode(200)
  ready(@CurrentUser('id') userId: string, @Param('id', id) activityId: string) {
    return this.activities.transition(userId, activityId, 'ready');
  }

  @Post(':id/start')
  @HttpCode(200)
  start(@CurrentUser('id') userId: string, @Param('id', id) activityId: string, @Body({ schema: transitionSchema }) body: TransitionInput) {
    return this.activities.transition(userId, activityId, 'start', body);
  }

  @Post(':id/pause')
  @HttpCode(200)
  pause(@CurrentUser('id') userId: string, @Param('id', id) activityId: string, @Body({ schema: transitionSchema }) body: TransitionInput) {
    return this.activities.transition(userId, activityId, 'pause', body);
  }

  @Post(':id/resume')
  @HttpCode(200)
  resume(@CurrentUser('id') userId: string, @Param('id', id) activityId: string, @Body({ schema: transitionSchema }) body: TransitionInput) {
    return this.activities.transition(userId, activityId, 'resume', body);
  }

  @Post(':id/finish')
  @HttpCode(200)
  finish(@CurrentUser('id') userId: string, @Param('id', id) activityId: string, @Body({ schema: finishSchema }) body: FinishInput) {
    return this.activities.finish(userId, activityId, body);
  }

  @Post(':id/discard')
  @HttpCode(200)
  discard(@CurrentUser('id') userId: string, @Param('id', id) activityId: string, @Body({ schema: transitionSchema }) body: TransitionInput) {
    return this.activities.transition(userId, activityId, 'discard', body);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':id/reprocess')
  @HttpCode(200)
  reprocess(@CurrentUser('id') userId: string, @Param('id', id) activityId: string) {
    return this.activities.reprocess(userId, activityId);
  }

  /** Batch upload of GPS samples. Safe to retry: see docs/api/activities.md. */
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  @Post(':id/points')
  @HttpCode(200)
  points(@CurrentUser('id') userId: string, @Param('id', id) activityId: string, @Body({ schema: pointsBatchSchema }) body: { points: PointInput[] }) {
    return this.activities.addPoints(userId, activityId, body.points);
  }

  /* ── stops ── */

  @Post(':id/stops')
  addStop(@CurrentUser('id') userId: string, @Param('id', id) activityId: string, @Body({ schema: createStopSchema }) body: CreateStopInput) {
    return this.stops.add(userId, activityId, body);
  }

  @Post(':id/stops/merge')
  @HttpCode(200)
  mergeStops(@CurrentUser('id') userId: string, @Param('id', id) activityId: string, @Body({ schema: mergeStopsSchema }) body: { stopIds: string[] }) {
    return this.stops.merge(userId, activityId, body.stopIds);
  }

  @Patch(':id/stops/:stopId')
  updateStop(@CurrentUser('id') userId: string, @Param('id', id) activityId: string, @Param('stopId', id) stopId: string, @Body({ schema: updateStopSchema }) body: UpdateStopInput) {
    return this.stops.update(userId, activityId, stopId, body);
  }

  @Post(':id/stops/:stopId/confirm')
  @HttpCode(200)
  confirmStop(@CurrentUser('id') userId: string, @Param('id', id) activityId: string, @Param('stopId', id) stopId: string) {
    return this.stops.setStatus(userId, activityId, stopId, 'CONFIRMED');
  }

  @Post(':id/stops/:stopId/ignore')
  @HttpCode(200)
  ignoreStop(@CurrentUser('id') userId: string, @Param('id', id) activityId: string, @Param('stopId', id) stopId: string) {
    return this.stops.setStatus(userId, activityId, stopId, 'IGNORED');
  }

  @Delete(':id/stops/:stopId')
  @HttpCode(204)
  async removeStop(@CurrentUser('id') userId: string, @Param('id', id) activityId: string, @Param('stopId', id) stopId: string): Promise<void> {
    await this.stops.remove(userId, activityId, stopId);
  }

  /* ── likes ── */

  @Post(':id/like')
  @HttpCode(200)
  like(@CurrentUser('id') userId: string, @Param('id', id) activityId: string) {
    return this.activities.like(userId, activityId);
  }

  @Delete(':id/like')
  unlike(@CurrentUser('id') userId: string, @Param('id', id) activityId: string) {
    return this.activities.unlike(userId, activityId);
  }

  /* ── media ── */

  @Post(':id/media')
  @HttpCode(200)
  attachMedia(@CurrentUser('id') userId: string, @Param('id', id) activityId: string, @Body({ schema: attachMediaSchema }) body: { mediaId: string; latitude?: number; longitude?: number }) {
    return this.activities.attachMedia(userId, activityId, body);
  }

  @Delete(':id/media/:mediaId')
  @HttpCode(204)
  async detachMedia(@CurrentUser('id') userId: string, @Param('id', id) activityId: string, @Param('mediaId', id) mediaId: string): Promise<void> {
    await this.activities.detachMedia(userId, activityId, mediaId);
  }
}

/** Per-user activity lists and records. Lives under /users next to the profile routes. */
@ApiTags('activities')
@Controller('users')
export class UserActivitiesController {
  constructor(
    private readonly activities: ActivitiesService,
    private readonly analytics: ActivityAnalyticsService,
  ) {}

  /** `:id` is a user id or `me`. */
  @Get(':id/activities')
  list(@CurrentUser('id') viewerId: string, @Param('id', { schema: userIdOrMeSchema }) target: string, @Query({ schema: listActivitiesQuerySchema }) query: ListActivitiesQuery) {
    return this.activities.listByUser(viewerId, target === 'me' ? viewerId : target, query);
  }

  @Get(':id/records')
  records(@CurrentUser('id') viewerId: string, @Param('id', { schema: userIdOrMeSchema }) target: string) {
    return this.analytics.records(viewerId, target === 'me' ? viewerId : target);
  }
}

@ApiTags('analytics')
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: ActivityAnalyticsService) {}

  @Get('summary')
  summary(@CurrentUser('id') userId: string, @Query({ schema: analyticsQuerySchema }) query: AnalyticsQuery) {
    return this.analytics.summary(userId, query);
  }
}
