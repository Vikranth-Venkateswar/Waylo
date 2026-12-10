import { Injectable, NotFoundException } from '@nestjs/common';
import { createdAtCursorOf, createdAtCursorWhere, type Page, toPage } from '../../common/http/pagination.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { ExperienceCategory, GearCategory, Prisma, StayType } from '../../generated/prisma/client.js';
import { enumIn, type ExperienceDto, type GearDto, type StayDto, toExperienceDto, toGearDto, toStayDto } from './explore.mappers.js';
import type { ExperienceListQuery, GearListQuery, StayListQuery } from './explore.schemas.js';

const newestFirst = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];
const contains = (q: string) => ({ contains: q, mode: 'insensitive' as const });

/** Read-only listings for Explore. Only published rows are ever returned. */
@Injectable()
export class ExploreService {
  constructor(private readonly prisma: PrismaService) {}

  async stays(query: StayListQuery): Promise<Page<StayDto>> {
    const where: Prisma.StayWhereInput = {
      published: true,
      ...(query.type ? { type: enumIn<StayType>(query.type) } : {}),
      ...(query.q ? { OR: [{ name: contains(query.q) }, { city: contains(query.q) }, { region: contains(query.q) }, { locationName: contains(query.q) }] } : {}),
      AND: [createdAtCursorWhere(query.cursor)],
    };
    const rows = await this.prisma.stay.findMany({ where, orderBy: newestFirst, take: query.limit + 1 });
    return toPage(rows, query.limit, createdAtCursorOf, toStayDto);
  }

  async stay(id: string): Promise<StayDto> {
    const row = await this.prisma.stay.findFirst({ where: { id, published: true } });
    if (!row) throw new NotFoundException('Stay not found');
    return toStayDto(row);
  }

  async gear(query: GearListQuery): Promise<Page<GearDto>> {
    const where: Prisma.GearProductWhereInput = {
      published: true,
      ...(query.category ? { category: enumIn<GearCategory>(query.category) } : {}),
      ...(query.q ? { OR: [{ name: contains(query.q) }, { brand: contains(query.q) }] } : {}),
      AND: [createdAtCursorWhere(query.cursor)],
    };
    const rows = await this.prisma.gearProduct.findMany({ where, orderBy: newestFirst, take: query.limit + 1 });
    return toPage(rows, query.limit, createdAtCursorOf, toGearDto);
  }

  async gearProduct(id: string): Promise<GearDto> {
    const row = await this.prisma.gearProduct.findFirst({ where: { id, published: true } });
    if (!row) throw new NotFoundException('Product not found');
    return toGearDto(row);
  }

  async experiences(query: ExperienceListQuery): Promise<Page<ExperienceDto>> {
    const where: Prisma.ExperienceWhereInput = {
      published: true,
      ...(query.category ? { category: enumIn<ExperienceCategory>(query.category) } : {}),
      ...(query.q ? { OR: [{ name: contains(query.q) }, { city: contains(query.q) }, { region: contains(query.q) }, { locationName: contains(query.q) }] } : {}),
      AND: [createdAtCursorWhere(query.cursor)],
    };
    const rows = await this.prisma.experience.findMany({ where, orderBy: newestFirst, take: query.limit + 1 });
    return toPage(rows, query.limit, createdAtCursorOf, toExperienceDto);
  }

  async experience(id: string): Promise<ExperienceDto> {
    const row = await this.prisma.experience.findFirst({ where: { id, published: true } });
    if (!row) throw new NotFoundException('Experience not found');
    return toExperienceDto(row);
  }
}
