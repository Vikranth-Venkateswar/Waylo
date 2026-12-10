import { Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { uuidSchema } from '../../common/http/schemas.js';
import { type NextAdsQuery, nextAdsQuerySchema, type SponsoredEventsQuery, sponsoredEventsQuerySchema } from './ads.schemas.js';
import { AdsService } from './ads.service.js';
import { SponsoredEventsService } from './sponsored-events.service.js';

@ApiTags('ads')
@Controller('ads')
export class AdsController {
  constructor(private readonly ads: AdsService) {}

  /** Labelled ads for the home feed or stories. An unknown placement is a 400: ads exist nowhere else. */
  @Get('next')
  next(@CurrentUser('id') userId: string, @Query({ schema: nextAdsQuerySchema }) query: NextAdsQuery) {
    return this.ads.next(userId, query);
  }

  @Post(':id/impression')
  @HttpCode(200)
  impression(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.ads.track(userId, id, 'IMPRESSION');
  }

  @Post(':id/click')
  @HttpCode(200)
  click(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.ads.track(userId, id, 'CLICK');
  }
}

const leaderboardQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(20) });

@ApiTags('sponsored-events')
@Controller('sponsored-events')
export class SponsoredEventsController {
  constructor(private readonly events: SponsoredEventsService) {}

  @Authenticate({ optional: true })
  @Get()
  list(@CurrentUser() user: AuthUser | null, @Query({ schema: sponsoredEventsQuerySchema }) query: SponsoredEventsQuery) {
    return this.events.list(user?.id ?? null, query);
  }

  @Authenticate({ optional: true })
  @Get(':id')
  get(@CurrentUser() user: AuthUser | null, @Param('id', { schema: uuidSchema }) id: string) {
    return this.events.get(user?.id ?? null, id);
  }

  @Authenticate({ optional: true })
  @Get(':id/leaderboard')
  leaderboard(@Param('id', { schema: uuidSchema }) id: string, @Query({ schema: leaderboardQuery }) query: z.infer<typeof leaderboardQuery>) {
    return this.events.leaderboard(id, query.limit);
  }

  @Post(':id/join')
  @HttpCode(200)
  join(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.events.join(userId, id);
  }

  @Delete(':id/join')
  @HttpCode(204)
  async leave(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string): Promise<void> {
    await this.events.leave(userId, id);
  }
}
