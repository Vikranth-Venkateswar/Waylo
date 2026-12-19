import { Injectable } from '@nestjs/common';
import { mediaUrl } from '../../common/dto/shared.js';
import { createdAtCursorOf, createdAtCursorWhere, type Page, type PageQuery, toPage } from '../../common/http/pagination.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { ExperienceCategory, GearCategory, Prisma, StayType } from '../../generated/prisma/client.js';
import { enumIn } from '../explore/explore.mappers.js';
import { isPrivateKey } from '../media/protected-media.js';
import { LedgerService } from '../monetisation/ledger.service.js';
import { todayIst, dateOnly } from './calendar.js';
import { bad, conflict, forbidden, notFound } from './errors.js';
import {
  type OwnExperienceDto,
  type OwnGearDto,
  type OwnStayDto,
  type PartnerProfileDto,
  toOwnExperienceDto,
  toOwnGearDto,
  toOwnStayDto,
  toPartnerProfileDto,
} from './marketplace.mappers.js';
import type { ExperienceInput, ExperiencePatch, GearInput, GearPatch, PartnerProfileInput, StayInput, StayPatch } from './marketplace.schemas.js';

type Photo = { mediaId: string } | { url: string };
const newestFirst = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];

/**
 * The partner's side of the marketplace: their business profile and the
 * stays, gear and experiences they list. No approval step: a published
 * listing appears on Explore at once (administrators can hide it).
 */
@Injectable()
export class PartnerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
  ) {}

  /* ───────────── Profile ───────────── */

  async me(userId: string): Promise<{ profile: PartnerProfileDto | null }> {
    const p = await this.prisma.partnerProfile.findUnique({ where: { userId } });
    return { profile: p ? toPartnerProfileDto(p) : null };
  }

  /** Creates or updates the business profile; the business name is shown on every listing. */
  async saveProfile(userId: string, input: PartnerProfileInput): Promise<{ profile: PartnerProfileDto }> {
    const profile = await this.prisma.$transaction(async (tx) => {
      const p = await tx.partnerProfile.upsert({ where: { userId }, create: { userId, ...input }, update: input });
      await tx.stay.updateMany({ where: { ownerId: userId }, data: { hostName: p.businessName } });
      await tx.gearProduct.updateMany({ where: { ownerId: userId }, data: { sellerName: p.businessName } });
      await tx.experience.updateMany({ where: { ownerId: userId }, data: { operatorName: p.businessName } });
      return p;
    });
    return { profile: toPartnerProfileDto(profile) };
  }

  /** Every partner route but the profile needs one. */
  async requirePartner(userId: string): Promise<{ businessName: string }> {
    const p = await this.prisma.partnerProfile.findUnique({ where: { userId }, select: { businessName: true } });
    if (!p) throw forbidden('partner_profile_required', 'Set up your business profile first');
    return p;
  }

  /* ───────────── Dashboard ───────────── */

  async summary(userId: string) {
    await this.requirePartner(userId);
    const today = dateOnly(todayIst());
    const [stays, gear, experiences, upcoming, pendingOrders, recentBookings, balances] = await Promise.all([
      this.prisma.stay.count({ where: { ownerId: userId } }),
      this.prisma.gearProduct.count({ where: { ownerId: userId } }),
      this.prisma.experience.count({ where: { ownerId: userId } }),
      this.prisma.booking.count({ where: { partnerId: userId, status: 'CONFIRMED', startDate: { gte: today } } }),
      this.prisma.gearOrder.count({ where: { sellerId: userId, status: { in: ['PLACED', 'CONFIRMED'] } } }),
      this.prisma.booking.count({ where: { partnerId: userId, status: { in: ['CONFIRMED', 'COMPLETED'] }, confirmedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } }),
      this.ledger.balances(userId),
    ]);
    const lowStock = await this.prisma.gearProduct.count({ where: { ownerId: userId, stock: { lte: 2 } } });
    return {
      listings: { stays, gear, experiences },
      upcomingBookings: upcoming,
      bookingsLast30Days: recentBookings,
      openOrders: pendingOrders,
      lowStockProducts: lowStock,
      earnings: { currency: 'INR', pendingMinor: balances.pendingMinor, availableMinor: balances.availableMinor, marketplaceTotalMinor: balances.bySource.marketplace },
    };
  }

  async earnings(userId: string, page: PageQuery) {
    await this.requirePartner(userId);
    const [balances, entries] = await Promise.all([this.ledger.balances(userId), this.ledger.entries(userId, page, { source: 'MARKETPLACE' })]);
    return { balances: { currency: 'INR', pendingMinor: balances.pendingMinor, availableMinor: balances.availableMinor, paidOutMinor: balances.paidOutMinor, marketplaceTotalMinor: balances.bySource.marketplace }, entries };
  }

  /* ───────────── Photos ───────────── */

  /**
   * Turns the form's photo list into image URLs, in order. New photos must be
   * the partner's own finished image uploads; existing ones must already be on
   * this listing (so nobody can point a listing at someone else's files).
   */
  private async resolvePhotos(ownerId: string, photos: Photo[], current: string[] = []): Promise<string[]> {
    const ids = photos.flatMap((p) => ('mediaId' in p ? [p.mediaId] : []));
    const rows = ids.length
      ? await this.prisma.media.findMany({ where: { id: { in: ids }, ownerId, type: 'IMAGE', status: { in: ['UPLOADED', 'PROCESSING', 'READY'] } }, select: { id: true, storageKey: true, variants: true } })
      : [];
    const byId = new Map(rows.map((r) => [r.id, r]));
    const urls: string[] = [];
    for (const p of photos) {
      if ('url' in p) {
        if (!current.includes(p.url)) throw bad('invalid_photo', 'One of the photos does not belong to this listing');
        urls.push(p.url);
      } else {
        const m = byId.get(p.mediaId);
        if (!m || isPrivateKey(m.storageKey)) throw bad('invalid_photo', 'One of the photos was not found. Upload it again.');
        const variants = (m.variants ?? {}) as Record<string, string>;
        urls.push(mediaUrl(variants.lg ?? variants.md ?? m.storageKey));
      }
    }
    return [...new Set(urls)];
  }

  /* ───────────── Stays ───────────── */

  async stays(userId: string, page: PageQuery & { q?: string }): Promise<Page<OwnStayDto>> {
    await this.requirePartner(userId);
    const rows = await this.prisma.stay.findMany({
      where: { ownerId: userId, AND: [createdAtCursorWhere(page.cursor), page.q ? { name: { contains: page.q, mode: 'insensitive' } } : {}] },
      orderBy: newestFirst,
      take: page.limit + 1,
    });
    return toPage(rows, page.limit, createdAtCursorOf, toOwnStayDto);
  }

  async stay(userId: string, id: string): Promise<OwnStayDto> {
    return toOwnStayDto(await this.ownStay(userId, id));
  }

  async createStay(userId: string, input: StayInput): Promise<OwnStayDto> {
    const { businessName } = await this.requirePartner(userId);
    const { photos, type, ...rest } = input;
    const row = await this.prisma.stay.create({
      data: { ...rest, type: enumIn<StayType>(type), imageUrls: await this.resolvePhotos(userId, photos), hostName: businessName, ownerId: userId, isSample: false },
    });
    return toOwnStayDto(row);
  }

  async updateStay(userId: string, id: string, input: StayPatch): Promise<OwnStayDto> {
    const current = await this.ownStay(userId, id);
    const { photos, type, ...rest } = input;
    const data: Prisma.StayUpdateInput = { ...rest };
    if (type) data.type = enumIn<StayType>(type);
    if (photos) data.imageUrls = await this.resolvePhotos(userId, photos, current.imageUrls);
    return toOwnStayDto(await this.prisma.stay.update({ where: { id }, data }));
  }

  async deleteStay(userId: string, id: string): Promise<void> {
    await this.ownStay(userId, id);
    const open = await this.prisma.booking.count({ where: { stayId: id, status: { in: ['PENDING_PAYMENT', 'CONFIRMED'] } } });
    if (open) throw conflict('listing_has_bookings', `This stay has ${open} open booking(s). Cancel or complete them first, or unpublish it instead.`);
    await this.prisma.stay.delete({ where: { id } });
  }

  private async ownStay(userId: string, id: string) {
    await this.requirePartner(userId);
    const row = await this.prisma.stay.findFirst({ where: { id, ownerId: userId } });
    if (!row) throw notFound('Stay not found');
    return row;
  }

  /* ───────────── Gear ───────────── */

  async gear(userId: string, page: PageQuery & { q?: string }): Promise<Page<OwnGearDto>> {
    await this.requirePartner(userId);
    const rows = await this.prisma.gearProduct.findMany({
      where: { ownerId: userId, AND: [createdAtCursorWhere(page.cursor), page.q ? { name: { contains: page.q, mode: 'insensitive' } } : {}] },
      orderBy: newestFirst,
      take: page.limit + 1,
    });
    return toPage(rows, page.limit, createdAtCursorOf, toOwnGearDto);
  }

  async gearProduct(userId: string, id: string): Promise<OwnGearDto> {
    return toOwnGearDto(await this.ownGear(userId, id));
  }

  async createGear(userId: string, input: GearInput): Promise<OwnGearDto> {
    const { businessName } = await this.requirePartner(userId);
    const { photos, category, mrpMinor, ...rest } = input;
    const row = await this.prisma.gearProduct.create({
      data: { ...rest, mrpMinor: mrpMinor ?? null, category: enumIn<GearCategory>(category), imageUrls: await this.resolvePhotos(userId, photos), sellerName: businessName, ownerId: userId, isSample: false, isWayloBrand: false },
    });
    return toOwnGearDto(row);
  }

  async updateGear(userId: string, id: string, input: GearPatch): Promise<OwnGearDto> {
    const current = await this.ownGear(userId, id);
    const { photos, category, ...rest } = input;
    const data: Prisma.GearProductUpdateInput = { ...rest };
    if (category) data.category = enumIn<GearCategory>(category);
    if (photos) data.imageUrls = await this.resolvePhotos(userId, photos, current.imageUrls);
    return toOwnGearDto(await this.prisma.gearProduct.update({ where: { id }, data }));
  }

  async deleteGear(userId: string, id: string): Promise<void> {
    await this.ownGear(userId, id);
    const open = await this.prisma.gearOrder.count({ where: { productId: id, status: { in: ['PLACED', 'CONFIRMED', 'SHIPPED'] } } });
    if (open) throw conflict('listing_has_orders', `This product has ${open} open order(s). Deliver or cancel them first, or unpublish it instead.`);
    await this.prisma.gearProduct.delete({ where: { id } });
  }

  private async ownGear(userId: string, id: string) {
    await this.requirePartner(userId);
    const row = await this.prisma.gearProduct.findFirst({ where: { id, ownerId: userId } });
    if (!row) throw notFound('Product not found');
    return row;
  }

  /* ───────────── Experiences ───────────── */

  async experiences(userId: string, page: PageQuery & { q?: string }): Promise<Page<OwnExperienceDto>> {
    await this.requirePartner(userId);
    const rows = await this.prisma.experience.findMany({
      where: { ownerId: userId, AND: [createdAtCursorWhere(page.cursor), page.q ? { name: { contains: page.q, mode: 'insensitive' } } : {}] },
      orderBy: newestFirst,
      take: page.limit + 1,
    });
    return toPage(rows, page.limit, createdAtCursorOf, toOwnExperienceDto);
  }

  async experience(userId: string, id: string): Promise<OwnExperienceDto> {
    return toOwnExperienceDto(await this.ownExperience(userId, id));
  }

  async createExperience(userId: string, input: ExperienceInput): Promise<OwnExperienceDto> {
    const { businessName } = await this.requirePartner(userId);
    const { photos, category, schedule, ...rest } = input;
    const row = await this.prisma.experience.create({
      data: {
        ...rest,
        category: enumIn<ExperienceCategory>(category),
        schedule: sortSchedule(schedule),
        imageUrls: await this.resolvePhotos(userId, photos),
        operatorName: businessName,
        operatorVerified: false,
        ownerId: userId,
        isSample: false,
      },
    });
    return toOwnExperienceDto(row);
  }

  async updateExperience(userId: string, id: string, input: ExperiencePatch): Promise<OwnExperienceDto> {
    const current = await this.ownExperience(userId, id);
    const { photos, category, schedule, ...rest } = input;
    const data: Prisma.ExperienceUpdateInput = { ...rest };
    if (category) data.category = enumIn<ExperienceCategory>(category);
    if (schedule) data.schedule = sortSchedule(schedule);
    if (photos) data.imageUrls = await this.resolvePhotos(userId, photos, current.imageUrls);
    return toOwnExperienceDto(await this.prisma.experience.update({ where: { id }, data }));
  }

  async deleteExperience(userId: string, id: string): Promise<void> {
    await this.ownExperience(userId, id);
    const open = await this.prisma.booking.count({ where: { experienceId: id, status: { in: ['PENDING_PAYMENT', 'CONFIRMED'] } } });
    if (open) throw conflict('listing_has_bookings', `This experience has ${open} open booking(s). Cancel or complete them first, or unpublish it instead.`);
    await this.prisma.experience.delete({ where: { id } });
  }

  private async ownExperience(userId: string, id: string) {
    await this.requirePartner(userId);
    const row = await this.prisma.experience.findFirst({ where: { id, ownerId: userId } });
    if (!row) throw notFound('Experience not found');
    return row;
  }
}

function sortSchedule(days: { date: string; times: string[] }[]): Prisma.InputJsonValue {
  return [...days].sort((a, b) => a.date.localeCompare(b.date)).map((d) => ({ date: d.date, times: [...new Set(d.times)].sort() }));
}
