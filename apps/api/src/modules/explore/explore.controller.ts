import { Controller, Get, Param, Query } from '@nestjs/common';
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
  stay(@Param('id', { schema: uuidSchema }) id: string) {
    return this.explore.stay(id);
  }

  @Get('gear')
  gear(@Query({ schema: gearListQuerySchema }) query: GearListQuery) {
    return this.explore.gear(query);
  }

  @Get('gear/:id')
  gearProduct(@Param('id', { schema: uuidSchema }) id: string) {
    return this.explore.gearProduct(id);
  }

  @Get('experiences')
  experiences(@Query({ schema: experienceListQuerySchema }) query: ExperienceListQuery) {
    return this.explore.experiences(query);
  }

  @Get('experiences/:id')
  experience(@Param('id', { schema: uuidSchema }) id: string) {
    return this.explore.experience(id);
  }
}
