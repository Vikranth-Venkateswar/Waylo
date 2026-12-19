import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createdAtCursorOf, createdAtCursorWhere, type Page, toPage } from '../../common/http/pagination.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { ExperienceCategory, GearCategory, Prisma, StayType } from '../../generated/prisma/client.js';
import { enumIn, type ExperienceDto, type GearDto, type StayDto, toExperienceDto, toGearDto, toStayDto } from './explore.mappers.js';
import type { ExperienceListQuery, GearListQuery, StayListQuery } from './explore.schemas.js';

const newestFirst = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];
const contains = (q: string) => ({ contains: q, mode: 'insensitive' as const });
/**
 * What Explore may show: published, not hidden by an administrator, and either
 * Waylo's own row or owned by an active account.
 */
const visible = { published: true, hiddenAt: null, OR: [{ ownerId: null }, { owner: { status: 'ACTIVE' as const } }] };

/** Listings for Explore. Only visible rows are ever returned. */
@Injectable()
export class ExploreService {
  private readonly logger = new Logger(ExploreService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Counts a guest opening a partner's listing (for partner analytics). The
   * owner's own views and Waylo's samples are not counted. Never fails the read.
   */
  private async countView(kind: 'stays' | 'gear' | 'experiences', row: { id: string; ownerId: string | null }, viewerId?: string): Promise<void> {
    if (!row.ownerId || !viewerId || row.ownerId === viewerId) return;
    try {
      await this.prisma.$executeRaw`
        INSERT INTO "listing_views_daily" ("kind", "listingId", "ownerId", "day", "views")
        VALUES (${kind}, ${row.id}::uuid, ${row.ownerId}::uuid, (now() AT TIME ZONE 'Asia/Kolkata')::date, 1)
        ON CONFLICT ("kind", "listingId", "day") DO UPDATE SET "views" = "listing_views_daily"."views" + 1`;
    } catch (e) {
      this.logger.warn(`could not count a listing view: ${(e as Error).message}`);
    }
  }

  async stays(query: StayListQuery): Promise<Page<StayDto>> {
    const where: Prisma.StayWhereInput = {
      ...visible,
      ...(query.type ? { type: enumIn<StayType>(query.type) } : {}),
      AND: [createdAtCursorWhere(query.cursor), query.q ? { OR: [{ name: contains(query.q) }, { city: contains(query.q) }, { region: contains(query.q) }, { locationName: contains(query.q) }] } : {}],
    };
    const rows = await this.prisma.stay.findMany({ where, orderBy: newestFirst, take: query.limit + 1 });
    return toPage(rows, query.limit, createdAtCursorOf, toStayDto);
  }

  async stay(id: string, viewerId?: string): Promise<StayDto> {
    const row = await this.prisma.stay.findFirst({ where: { id, ...visible } });
    if (!row) throw new NotFoundException('Stay not found');
    await this.countView('stays', row, viewerId);
    return toStayDto(row);
  }

  async gear(query: GearListQuery): Promise<Page<GearDto>> {
    const where: Prisma.GearProductWhereInput = {
      ...visible,
      ...(query.category ? { category: enumIn<GearCategory>(query.category) } : {}),
      AND: [createdAtCursorWhere(query.cursor), query.q ? { OR: [{ name: contains(query.q) }, { brand: contains(query.q) }] } : {}],
    };
    const rows = await this.prisma.gearProduct.findMany({ where, orderBy: newestFirst, take: query.limit + 1 });
    return toPage(rows, query.limit, createdAtCursorOf, toGearDto);
  }

  async gearProduct(id: string, viewerId?: string): Promise<GearDto> {
    const row = await this.prisma.gearProduct.findFirst({ where: { id, ...visible } });
    if (!row) throw new NotFoundException('Product not found');
    await this.countView('gear', row, viewerId);
    return toGearDto(row);
  }

  async experiences(query: ExperienceListQuery): Promise<Page<ExperienceDto>> {
    const where: Prisma.ExperienceWhereInput = {
      ...visible,
      ...(query.category ? { category: enumIn<ExperienceCategory>(query.category) } : {}),
      AND: [createdAtCursorWhere(query.cursor), query.q ? { OR: [{ name: contains(query.q) }, { city: contains(query.q) }, { region: contains(query.q) }, { locationName: contains(query.q) }] } : {}],
    };
    const rows = await this.prisma.experience.findMany({ where, orderBy: newestFirst, take: query.limit + 1 });
    return toPage(rows, query.limit, createdAtCursorOf, toExperienceDto);
  }

  async experience(id: string, viewerId?: string): Promise<ExperienceDto> {
    const row = await this.prisma.experience.findFirst({ where: { id, ...visible } });
    if (!row) throw new NotFoundException('Experience not found');
    await this.countView('experiences', row, viewerId);
    return toExperienceDto(row);
  }
}
