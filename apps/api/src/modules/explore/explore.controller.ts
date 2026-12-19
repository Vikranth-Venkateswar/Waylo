import { Controller, Get, Param, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import { uuidSchema } from '../../common/http/schemas.js';
import {
  type ExperienceListQuery,
  experienceListQuerySchema,
  type GearListQuery,
  gearListQuerySchema,
  type StayListQuery,
  stayListQuerySchema,
} from './explore.schemas.js';
import { ExploreService } from './explore.service.js';

/** Stays, gear and experiences for Explore. Signed-in, read-only. */
@ApiTags('explore')
@Controller('explore')
export class ExploreController {
  constructor(private readonly explore: ExploreService) {}

  @Get('stays')
  stays(@Query({ schema: stayListQuerySchema }) query: StayListQuery) {
    return this.explore.stays(query);
  }

  @Get('stays/:id')
  stay(@CurrentUser('id') viewerId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.explore.stay(id, viewerId);
  }

  @Get('gear')
  gear(@Query({ schema: gearListQuerySchema }) query: GearListQuery) {
    return this.explore.gear(query);
  }

  @Get('gear/:id')
  gearProduct(@CurrentUser('id') viewerId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.explore.gearProduct(id, viewerId);
  }

  @Get('experiences')
  experiences(@Query({ schema: experienceListQuerySchema }) query: ExperienceListQuery) {
    return this.explore.experiences(query);
  }

  @Get('experiences/:id')
  experience(@CurrentUser('id') viewerId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.explore.experience(id, viewerId);
  }
}
