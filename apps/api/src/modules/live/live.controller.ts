import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { type PageQuery, pageQuerySchema } from '../../common/http/pagination.js';
import { uuidSchema } from '../../common/http/schemas.js';
import { LiveStreamService } from './live-stream.service.js';
import { type CreateSessionInput, createSessionSchema, discoverQuerySchema, type UpdateSessionInput, updateSessionSchema } from './live.schemas.js';

const id = { schema: uuidSchema };
@ApiTags('live')
@Controller('live')
export class LiveController {
  constructor(private readonly stream: LiveStreamService) {}

  /** Whether the caller may go live, and whether this server carries video. */
  @Get('eligibility')
  eligibility(@CurrentUser('id') userId: string) {
    return this.stream.eligibility(userId);
  }

  /* ───────────── Sessions ───────────── */

  /** Sessions that are on air now. */
  @Get('sessions')
  discover(@CurrentUser('id') userId: string, @Query({ schema: discoverQuerySchema }) q: z.infer<typeof discoverQuerySchema>) {
    return this.stream.discover(userId, { limit: q.limit, cursor: q.cursor }, { category: q.category });
  }

  /** The caller's own sessions, newest first. */
  @Get('sessions/mine')
  mine(@CurrentUser('id') userId: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.stream.mine(userId, page);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('sessions')
  create(@CurrentUser('id') userId: string, @Body({ schema: createSessionSchema }) body: CreateSessionInput) {
    return this.stream.create(userId, body);
  }

  /** The session a user is broadcasting right now: `{ session: null }` when they are not live. */
  @Get('users/:userId/active')
  async activeFor(@CurrentUser('id') viewerId: string, @Param('userId', id) hostId: string) {
    return { session: await this.stream.activeFor(hostId, viewerId) };
  }

  @Get('sessions/:id')
  get(@CurrentUser('id') userId: string, @Param('id', id) sessionId: string) {
    return this.stream.get(sessionId, userId);
  }

  @Patch('sessions/:id')
  update(@CurrentUser('id') userId: string, @Param('id', id) sessionId: string, @Body({ schema: updateSessionSchema }) body: UpdateSessionInput) {
    return this.stream.update(sessionId, userId, body);
  }

  @HttpCode(200)
  @Post('sessions/:id/start')
  start(@CurrentUser('id') userId: string, @Param('id', id) sessionId: string) {
    return this.stream.start(sessionId, userId);
  }

  @HttpCode(200)
  @Post('sessions/:id/heartbeat')
  async heartbeat(@CurrentUser('id') userId: string, @Param('id', id) sessionId: string) {
    return { status: await this.stream.heartbeat(sessionId, userId) };
  }

  @HttpCode(200)
  @Post('sessions/:id/end')
  end(@CurrentUser('id') userId: string, @Param('id', id) sessionId: string) {
    return this.stream.end(sessionId, userId);
  }

  /** Short-lived credentials for the video itself (host: publish, viewer: watch). */
  @Get('sessions/:id/access')
  access(@CurrentUser() user: AuthUser, @Param('id', id) sessionId: string) {
    return this.stream.videoAccess(sessionId, user);
  }

  /** Recent comments, newest first, for people who join late. Hidden comments are left out. */
  @Get('sessions/:id/comments')
  comments(@CurrentUser('id') userId: string, @Param('id', id) sessionId: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.stream.comments(sessionId, userId, page);
  }

  /* ───────────── Host moderation ───────────── */

  @Get('sessions/:id/viewers')
  viewers(@CurrentUser('id') userId: string, @Param('id', id) sessionId: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.stream.viewers(sessionId, userId, page);
  }

  @HttpCode(204)
  @Post('sessions/:id/comments/:commentId/hide')
  hideComment(@CurrentUser('id') userId: string, @Param('id', id) sessionId: string, @Param('commentId', id) commentId: string) {
    return this.stream.hideComment(sessionId, commentId, userId);
  }

  @HttpCode(204)
  @Post('sessions/:id/viewers/:userId/mute')
  mute(@CurrentUser('id') userId: string, @Param('id', id) sessionId: string, @Param('userId', id) targetId: string) {
    return this.stream.setMuted(sessionId, userId, targetId, true);
  }

  @HttpCode(204)
  @Post('sessions/:id/viewers/:userId/unmute')
  unmute(@CurrentUser('id') userId: string, @Param('id', id) sessionId: string, @Param('userId', id) targetId: string) {
    return this.stream.setMuted(sessionId, userId, targetId, false);
  }

  @HttpCode(204)
  @Post('sessions/:id/viewers/:userId/remove')
  remove(@CurrentUser('id') userId: string, @Param('id', id) sessionId: string, @Param('userId', id) targetId: string) {
    return this.stream.removeViewer(sessionId, userId, targetId);
  }
}
