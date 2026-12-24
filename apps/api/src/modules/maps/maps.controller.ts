import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { activityTypeSchema, latLngSchema } from '../../common/http/schemas.js';
import { MapsService, type TravelMode } from './maps.service.js';

const MODE: Record<z.infer<typeof activityTypeSchema>, TravelMode> = { motorcycle: 'TWO_WHEELER', car: 'DRIVE', cycling: 'BICYCLE', running: 'WALK', walking: 'WALK', hiking: 'WALK' };

export const routeQuerySchema = z.object({ start: latLngSchema, destination: latLngSchema, type: activityTypeSchema.default('motorcycle') });

@ApiTags('maps')
@Controller('maps')
export class MapsController {
  constructor(private readonly maps: MapsService) {}

  /**
   * A road route between two places, for saving the map along a solo trip for
   * offline use. Uses the cached, capped Routes API lookup; `path` is null
   * when no road route is available (no key, cap reached, no road found) and
   * the app then saves a wider area along the straight line.
   */
  @Post('route')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async route(@Body({ schema: routeQuerySchema }) body: z.infer<typeof routeQuerySchema>) {
    const planned = await this.maps.route(body.start, body.destination, MODE[body.type]).catch(() => null);
    return planned && planned.path.length >= 2 ? { path: planned.path, distanceM: planned.distanceM, durationSec: planned.durationSec } : { path: null, distanceM: null, durationSec: null };
  }
}
