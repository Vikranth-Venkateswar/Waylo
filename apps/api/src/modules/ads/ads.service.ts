import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { type MediaDto, mediaSelect, mediaUrl, toMediaDto } from '../../common/dto/shared.js';
import { apiToEnum, enumToApi } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { REDIS } from '../../common/redis/redis.module.js';
import type { AdEventKind, AdPlacement, Prisma } from '../../generated/prisma/client.js';
import type { NextAdsQuery } from './ads.schemas.js';

/** One viewer counts at most one impression of an ad per this window, and one click per the shorter one. */
export const IMPRESSION_DEDUPE_SEC = 60;
export const CLICK_DEDUPE_SEC = 10;

const adSelect = {
  id: true,
  placement: true,
  headline: true,
  body: true,
  ctaLabel: true,
  ctaUrl: true,
  weight: true,
  media: { select: mediaSelect },
  campaign: { select: { id: true, targeting: true, impressionCap: true, sponsor: { select: { name: true, website: true, logo: { select: mediaSelect } } } } },
} satisfies Prisma.AdSelect;
type AdRow = Prisma.AdGetPayload<{ select: typeof adSelect }>;

/** What the app renders. Always carries the label: an ad is never shown unlabelled. */
export interface AdDto {
  id: string;
  placement: string;
  sponsored: true;
  label: 'Sponsored';
  sponsor: { name: string; logoUri?: string; website?: string };
  headline: string;
  body: string;
  media?: MediaDto;
  ctaLabel: string;
  ctaUrl: string;
}

export function toAdDto(a: AdRow): AdDto {
  const logo = a.campaign.sponsor.logo;
  return {
    id: a.id,
    placement: enumToApi(a.placement),
    sponsored: true,
    label: 'Sponsored',
    sponsor: {
      name: a.campaign.sponsor.name,
      logoUri: logo && logo.status !== 'DELETED' ? (logo.thumbnailKey ? mediaUrl(logo.thumbnailKey) : toMediaDto(logo).uri) : undefined,
      website: a.campaign.sponsor.website ?? undefined,
    },
    headline: a.headline,
    body: a.body,
    media: a.media && a.media.status !== 'DELETED' ? toMediaDto(a.media) : undefined,
    ctaLabel: a.ctaLabel,
    ctaUrl: a.ctaUrl,
  };
}

@Injectable()
export class AdsService {
  /** Replaceable in tests for deterministic rotation. */
  random: () => number = Math.random;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /**
   * Ads to show now in a placement: ACTIVE ads of ACTIVE campaigns of ACTIVE
   * sponsors, inside the campaign dates, under the campaign's impression cap,
   * matching the campaign's optional activity-type targeting against the
   * viewer's stated interests. Chosen by weighted random rotation.
   *
   * Targeting uses only the interests a user picked on their profile. Location
   * history and activity routes are never used for advertising.
   */
  async next(userId: string, query: NextAdsQuery): Promise<{ items: AdDto[] }> {
    const now = new Date();
    const [viewer, ads] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { interests: true } }),
      this.prisma.ad.findMany({
        where: {
          placement: apiToEnum<AdPlacement>(query.placement),
          status: 'ACTIVE',
          campaign: { status: 'ACTIVE', startsAt: { lte: now }, endsAt: { gte: now }, sponsor: { status: 'ACTIVE' } },
        },
        select: adSelect,
        take: 200,
      }),
    ]);
    if (ads.length === 0) return { items: [] };

    // Impression caps are per campaign: one grouped query for all candidates.
    const capped = [...new Set(ads.filter((a) => a.campaign.impressionCap !== null).map((a) => a.campaign.id))];
    const delivered = new Map<string, number>();
    if (capped.length) {
      const sums = await this.prisma.ad.groupBy({ by: ['campaignId'], where: { campaignId: { in: capped } }, _sum: { impressionCount: true } });
      for (const s of sums) delivered.set(s.campaignId, s._sum.impressionCount ?? 0);
    }
    const interests = new Set<string>(viewer?.interests ?? []);
    const eligible = ads.filter((a) => {
      const cap = a.campaign.impressionCap;
      if (cap !== null && (delivered.get(a.campaign.id) ?? 0) >= cap) return false;
      const types = ((a.campaign.targeting ?? {}) as { activityTypes?: unknown }).activityTypes;
      if (Array.isArray(types) && types.length > 0 && interests.size > 0) {
        return types.some((t) => typeof t === 'string' && interests.has(t.toUpperCase()));
      }
      return true;
    });

    const picked: AdRow[] = [];
    const pool = [...eligible];
    while (picked.length < query.count && pool.length) {
      const total = pool.reduce((n, a) => n + Math.max(1, a.weight), 0);
      let r = this.random() * total;
      let index = pool.length - 1;
      for (let i = 0; i < pool.length; i++) {
        r -= Math.max(1, pool[i]!.weight);
        if (r < 0) {
          index = i;
          break;
        }
      }
      picked.push(pool.splice(index, 1)[0]!);
    }
    return { items: picked.map(toAdDto) };
  }

  /** Records that the viewer saw / tapped an ad. `counted` is false when it was a repeat inside the dedupe window. */
  async track(userId: string, adId: string, kind: AdEventKind): Promise<{ counted: boolean }> {
    const ad = await this.prisma.ad.findUnique({ where: { id: adId }, select: { id: true, status: true } });
    if (!ad || ad.status !== 'ACTIVE') throw new NotFoundException('Ad not found');

    const ttl = kind === 'IMPRESSION' ? IMPRESSION_DEDUPE_SEC : CLICK_DEDUPE_SEC;
    const first = await this.redis.set(`ad:${kind === 'IMPRESSION' ? 'imp' : 'clk'}:${adId}:${userId}`, '1', 'EX', ttl, 'NX');
    if (first !== 'OK') return { counted: false };

    await this.prisma.$transaction([
      this.prisma.adEvent.create({ data: { adId, userId, kind } }),
      this.prisma.ad.update({ where: { id: adId }, data: kind === 'IMPRESSION' ? { impressionCount: { increment: 1 } } : { clickCount: { increment: 1 } } }),
      // Daily roll-up (UTC day) used by all reporting: sponsors only ever see these aggregates.
      kind === 'IMPRESSION'
        ? this.prisma.$executeRaw`INSERT INTO "ad_stats_daily" ("adId", "day", "impressions", "clicks") VALUES (${adId}::uuid, (now() AT TIME ZONE 'UTC')::date, 1, 0)
            ON CONFLICT ("adId", "day") DO UPDATE SET "impressions" = "ad_stats_daily"."impressions" + 1`
        : this.prisma.$executeRaw`INSERT INTO "ad_stats_daily" ("adId", "day", "impressions", "clicks") VALUES (${adId}::uuid, (now() AT TIME ZONE 'UTC')::date, 0, 1)
            ON CONFLICT ("adId", "day") DO UPDATE SET "clicks" = "ad_stats_daily"."clicks" + 1`,
    ]);
    return { counted: true };
  }
}
