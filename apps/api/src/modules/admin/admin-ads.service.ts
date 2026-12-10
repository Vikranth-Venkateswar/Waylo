import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { type MediaDto, mediaSelect, toMediaDto } from '../../common/dto/shared.js';
import { createdAtCursorOf, createdAtCursorWhere, type PageQuery, toPage } from '../../common/http/pagination.js';
import { apiToEnum, enumToApi } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { ActivityType, AdPlacement, AdStatus, CampaignStatus, CampaignType, ChallengeGoalType, Prisma, SponsoredEventKind, SponsorStatus } from '../../generated/prisma/client.js';
import type { adminAdsQuery, adminCampaignsQuery, adminEventsQuery, adSchema, adUpdateSchema, campaignSchema, campaignUpdateSchema, eventSchema, eventUpdateSchema, sponsorSchema, sponsorUpdateSchema } from './admin.schemas.js';
import { AuditService } from './audit.service.js';

/** Allowed campaign status moves. An ended campaign is final: its numbers are what the sponsor was told. */
export const CAMPAIGN_TRANSITIONS: Record<CampaignStatus, CampaignStatus[]> = {
  DRAFT: ['SCHEDULED', 'ACTIVE'],
  SCHEDULED: ['ACTIVE', 'PAUSED', 'DRAFT'],
  ACTIVE: ['PAUSED', 'ENDED'],
  PAUSED: ['ACTIVE', 'ENDED'],
  ENDED: [],
};

const sponsorInclude = { logo: { select: mediaSelect }, _count: { select: { campaigns: true } } } satisfies Prisma.SponsorInclude;
type SponsorRow = Prisma.SponsorGetPayload<{ include: typeof sponsorInclude }>;
const campaignInclude = { sponsor: { select: { id: true, name: true } }, _count: { select: { ads: true, events: true } } } satisfies Prisma.CampaignInclude;
type CampaignRow = Prisma.CampaignGetPayload<{ include: typeof campaignInclude }>;
const campaignRef = { select: { id: true, name: true, status: true, sponsor: { select: { id: true, name: true } } } } as const;
const adInclude = { media: { select: mediaSelect }, campaign: campaignRef } satisfies Prisma.AdInclude;
type AdRow = Prisma.AdGetPayload<{ include: typeof adInclude }>;
const eventInclude = { cover: { select: mediaSelect }, campaign: campaignRef } satisfies Prisma.SponsoredEventInclude;
type EventRow = Prisma.SponsoredEventGetPayload<{ include: typeof eventInclude }>;

const media = (m: Parameters<typeof toMediaDto>[0] | null): MediaDto | undefined => (m && m.status !== 'DELETED' ? toMediaDto(m) : undefined);
const ctr = (impressions: number, clicks: number) => (impressions > 0 ? Math.round((clicks / impressions) * 10000) / 100 : 0);
const dayOf = (d: Date) => d.toISOString().slice(0, 10);

const sponsorDto = (s: SponsorRow) => ({
  id: s.id,
  name: s.name,
  website: s.website ?? undefined,
  contactName: s.contactName ?? undefined,
  contactEmail: s.contactEmail ?? undefined,
  logo: media(s.logo),
  status: enumToApi(s.status),
  notes: s.notes ?? undefined,
  campaignCount: s._count.campaigns,
  createdAt: s.createdAt.toISOString(),
});

const campaignDto = (c: CampaignRow) => ({
  id: c.id,
  sponsor: c.sponsor,
  type: enumToApi(c.type),
  name: c.name,
  status: enumToApi(c.status),
  startsAt: c.startsAt.toISOString(),
  endsAt: c.endsAt.toISOString(),
  targeting: targetingToApi(c.targeting),
  impressionCap: c.impressionCap,
  notes: c.notes ?? undefined,
  adCount: c._count.ads,
  eventCount: c._count.events,
  allowedStatuses: CAMPAIGN_TRANSITIONS[c.status].map(enumToApi),
  createdAt: c.createdAt.toISOString(),
});

const adDto = (a: AdRow) => ({
  id: a.id,
  campaign: { id: a.campaign.id, name: a.campaign.name, status: enumToApi(a.campaign.status) },
  sponsor: a.campaign.sponsor,
  placement: enumToApi(a.placement),
  headline: a.headline,
  body: a.body,
  media: media(a.media),
  ctaLabel: a.ctaLabel,
  ctaUrl: a.ctaUrl,
  status: enumToApi(a.status),
  weight: a.weight,
  impressions: a.impressionCount,
  clicks: a.clickCount,
  ctr: ctr(a.impressionCount, a.clickCount),
  createdAt: a.createdAt.toISOString(),
});

const eventDto = (e: EventRow) => ({
  id: e.id,
  campaign: { id: e.campaign.id, name: e.campaign.name, status: enumToApi(e.campaign.status) },
  sponsor: e.campaign.sponsor,
  kind: enumToApi(e.kind),
  title: e.title,
  description: e.description,
  activityType: e.activityType ? enumToApi(e.activityType) : undefined,
  startsAt: e.startsAt.toISOString(),
  endsAt: e.endsAt.toISOString(),
  locationName: e.locationName ?? undefined,
  lat: e.lat ?? undefined,
  lng: e.lng ?? undefined,
  hasRoute: Boolean(e.routePolyline),
  goalType: enumToApi(e.goalType),
  goalValue: e.goalValue ?? undefined,
  cover: media(e.cover),
  participantCount: e.participantCount,
  published: e.published,
  createdAt: e.createdAt.toISOString(),
});

function targetingToDb(t: { activityTypes?: string[]; regions?: string[] } | undefined): Prisma.InputJsonValue {
  const out: Record<string, string[]> = {};
  if (t?.activityTypes?.length) out.activityTypes = t.activityTypes.map((a) => apiToEnum<ActivityType>(a));
  if (t?.regions?.length) out.regions = t.regions;
  return out;
}

function targetingToApi(raw: unknown): { activityTypes?: string[]; regions?: string[] } {
  const t = (raw && typeof raw === 'object' ? raw : {}) as { activityTypes?: unknown; regions?: unknown };
  return {
    activityTypes: Array.isArray(t.activityTypes) ? t.activityTypes.filter((x): x is string => typeof x === 'string').map(enumToApi) : undefined,
    regions: Array.isArray(t.regions) ? t.regions.filter((x): x is string => typeof x === 'string') : undefined,
  };
}

/** Sponsors, campaigns, advertisements and sponsored events: everything the business team manages. */
@Injectable()
export class AdminAdsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /* ───────────── Sponsors ───────────── */

  async sponsors(page: PageQuery) {
    const rows = await this.prisma.sponsor.findMany({ where: createdAtCursorWhere(page.cursor), orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: page.limit + 1, include: sponsorInclude });
    return toPage(rows, page.limit, createdAtCursorOf, sponsorDto);
  }

  async sponsor(id: string) {
    const row = await this.prisma.sponsor.findUnique({ where: { id }, include: sponsorInclude });
    if (!row) throw new NotFoundException('Sponsor not found');
    return sponsorDto(row);
  }

  async createSponsor(actor: AuthUser, input: z.infer<typeof sponsorSchema>, ip?: string) {
    await this.checkMedia(input.logoMediaId);
    const row = await this.prisma.sponsor.create({ data: input, include: sponsorInclude });
    await this.audit.log(actor.id, 'sponsor.create', { type: 'sponsor', id: row.id }, { name: row.name }, ip);
    return sponsorDto(row);
  }

  async updateSponsor(actor: AuthUser, id: string, input: z.infer<typeof sponsorUpdateSchema>, ip?: string) {
    await this.sponsor(id);
    await this.checkMedia(input.logoMediaId);
    const { status, ...rest } = input;
    const row = await this.prisma.sponsor.update({ where: { id }, data: { ...rest, status: status ? apiToEnum<SponsorStatus>(status) : undefined }, include: sponsorInclude });
    await this.audit.log(actor.id, 'sponsor.update', { type: 'sponsor', id }, { fields: Object.keys(input) }, ip);
    return sponsorDto(row);
  }

  /** A sponsor with campaigns is archived (kept for reporting); one without is deleted. */
  async deleteSponsor(actor: AuthUser, id: string, ip?: string): Promise<{ deleted: boolean; archived: boolean }> {
    const row = await this.sponsor(id);
    if (row.campaignCount > 0) {
      await this.prisma.sponsor.update({ where: { id }, data: { status: 'ARCHIVED' } });
      await this.audit.log(actor.id, 'sponsor.archive', { type: 'sponsor', id }, { name: row.name }, ip);
      return { deleted: false, archived: true };
    }
    await this.prisma.sponsor.delete({ where: { id } });
    await this.audit.log(actor.id, 'sponsor.delete', { type: 'sponsor', id }, { name: row.name }, ip);
    return { deleted: true, archived: false };
  }

  /* ───────────── Campaigns ───────────── */

  async campaigns(query: z.infer<typeof adminCampaignsQuery>) {
    const rows = await this.prisma.campaign.findMany({
      where: { sponsorId: query.sponsorId, status: query.status ? apiToEnum<CampaignStatus>(query.status) : undefined, ...createdAtCursorWhere(query.cursor) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      include: campaignInclude,
    });
    return toPage(rows, query.limit, createdAtCursorOf, campaignDto);
  }

  async campaign(id: string) {
    return campaignDto(await this.campaignRow(id));
  }

  async createCampaign(actor: AuthUser, input: z.infer<typeof campaignSchema>, ip?: string) {
    const sponsor = await this.prisma.sponsor.findUnique({ where: { id: input.sponsorId }, select: { status: true } });
    if (!sponsor) throw new NotFoundException('Sponsor not found');
    if (sponsor.status === 'ARCHIVED') throw new BadRequestException('This sponsor is archived');
    const row = await this.prisma.campaign.create({
      data: {
        sponsorId: input.sponsorId,
        type: apiToEnum<CampaignType>(input.type),
        name: input.name,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        targeting: targetingToDb(input.targeting),
        impressionCap: input.impressionCap ?? null,
        notes: input.notes,
        createdById: actor.id,
      },
      include: campaignInclude,
    });
    await this.audit.log(actor.id, 'campaign.create', { type: 'campaign', id: row.id }, { name: row.name, sponsorId: row.sponsorId }, ip);
    return campaignDto(row);
  }

  async updateCampaign(actor: AuthUser, id: string, input: z.infer<typeof campaignUpdateSchema>, ip?: string) {
    const before = await this.campaignRow(id);
    if (before.status === 'ENDED') throw new ConflictException('An ended campaign cannot be changed');
    const startsAt = input.startsAt ?? before.startsAt;
    const endsAt = input.endsAt ?? before.endsAt;
    if (endsAt <= startsAt) throw new BadRequestException('endsAt must be after startsAt');
    const row = await this.prisma.campaign.update({
      where: { id },
      data: { name: input.name, startsAt: input.startsAt, endsAt: input.endsAt, targeting: input.targeting ? targetingToDb(input.targeting) : undefined, impressionCap: input.impressionCap, notes: input.notes },
      include: campaignInclude,
    });
    await this.audit.log(actor.id, 'campaign.update', { type: 'campaign', id }, { fields: Object.keys(input) }, ip);
    return campaignDto(row);
  }

  async setCampaignStatus(actor: AuthUser, id: string, status: CampaignStatus, ip?: string) {
    const before = await this.campaignRow(id);
    if (before.status === status) return campaignDto(before);
    if (!CAMPAIGN_TRANSITIONS[before.status].includes(status)) {
      throw new ConflictException({ code: 'invalid_transition', message: `A ${enumToApi(before.status)} campaign cannot become ${enumToApi(status)}`, allowed: CAMPAIGN_TRANSITIONS[before.status].map(enumToApi) });
    }
    if (status === 'ACTIVE' && before.endsAt <= new Date()) throw new BadRequestException('This campaign has already passed its end date');
    const row = await this.prisma.campaign.update({ where: { id }, data: { status }, include: campaignInclude });
    await this.audit.log(actor.id, 'campaign.status', { type: 'campaign', id }, { from: before.status, to: status }, ip);
    return campaignDto(row);
  }

  /** Only a draft can be deleted: anything that has run keeps its delivery record. */
  async deleteCampaign(actor: AuthUser, id: string, ip?: string): Promise<void> {
    const before = await this.campaignRow(id);
    if (before.status !== 'DRAFT') throw new ConflictException('Only a draft campaign can be deleted. End it instead.');
    await this.prisma.campaign.delete({ where: { id } });
    await this.audit.log(actor.id, 'campaign.delete', { type: 'campaign', id }, { name: before.name }, ip);
  }

  /* ───────────── Advertisements ───────────── */

  async ads(query: z.infer<typeof adminAdsQuery>) {
    const rows = await this.prisma.ad.findMany({
      where: { campaignId: query.campaignId, status: query.status ? apiToEnum<AdStatus>(query.status) : undefined, ...createdAtCursorWhere(query.cursor) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      include: adInclude,
    });
    return toPage(rows, query.limit, createdAtCursorOf, adDto);
  }

  async ad(id: string) {
    return adDto(await this.adRow(id));
  }

  async createAd(actor: AuthUser, input: z.infer<typeof adSchema>, ip?: string) {
    const campaign = await this.campaignRow(input.campaignId);
    if (campaign.status === 'ENDED') throw new ConflictException('This campaign has ended');
    await this.checkMedia(input.mediaId);
    // New ads start as drafts: nothing is shown to users until an administrator approves it.
    const row = await this.prisma.ad.create({ data: { ...input, placement: apiToEnum<AdPlacement>(input.placement) }, include: adInclude });
    await this.audit.log(actor.id, 'ad.create', { type: 'ad', id: row.id }, { campaignId: row.campaignId, headline: row.headline }, ip);
    return adDto(row);
  }

  async updateAd(actor: AuthUser, id: string, input: z.infer<typeof adUpdateSchema>, ip?: string) {
    await this.adRow(id);
    await this.checkMedia(input.mediaId);
    const row = await this.prisma.ad.update({ where: { id }, data: { ...input, placement: input.placement ? apiToEnum<AdPlacement>(input.placement) : undefined }, include: adInclude });
    await this.audit.log(actor.id, 'ad.update', { type: 'ad', id }, { fields: Object.keys(input) }, ip);
    return adDto(row);
  }

  async setAdStatus(actor: AuthUser, id: string, action: 'approve' | 'pause' | 'reject', ip?: string) {
    const before = await this.adRow(id);
    const status: AdStatus = action === 'approve' ? 'ACTIVE' : action === 'pause' ? 'PAUSED' : 'REJECTED';
    if (action === 'pause' && before.status !== 'ACTIVE') throw new ConflictException('Only an active ad can be paused');
    const row = await this.prisma.ad.update({ where: { id }, data: { status }, include: adInclude });
    await this.audit.log(actor.id, `ad.${action}`, { type: 'ad', id }, { from: before.status, to: status }, ip);
    return adDto(row);
  }

  async deleteAd(actor: AuthUser, id: string, ip?: string): Promise<void> {
    const before = await this.adRow(id);
    if (before.impressionCount > 0) throw new ConflictException('This ad has been shown and is kept for reporting. Pause it instead.');
    await this.prisma.ad.delete({ where: { id } });
    await this.audit.log(actor.id, 'ad.delete', { type: 'ad', id }, { headline: before.headline }, ip);
  }

  /* ───────────── Sponsored events ───────────── */

  async events(query: z.infer<typeof adminEventsQuery>) {
    const rows = await this.prisma.sponsoredEvent.findMany({
      where: { campaignId: query.campaignId, ...createdAtCursorWhere(query.cursor) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      include: eventInclude,
    });
    return toPage(rows, query.limit, createdAtCursorOf, eventDto);
  }

  async event(id: string) {
    return eventDto(await this.eventRow(id));
  }

  async createEvent(actor: AuthUser, input: z.infer<typeof eventSchema>, ip?: string) {
    const campaign = await this.campaignRow(input.campaignId);
    if (campaign.status === 'ENDED') throw new ConflictException('This campaign has ended');
    await this.checkMedia(input.coverMediaId);
    const row = await this.prisma.sponsoredEvent.create({
      data: {
        ...input,
        kind: apiToEnum<SponsoredEventKind>(input.kind),
        activityType: input.activityType ? apiToEnum<ActivityType>(input.activityType) : null,
        goalType: apiToEnum<ChallengeGoalType>(input.goalType),
        goalValue: input.goalType === 'none' ? null : (input.goalValue ?? null),
      },
      include: eventInclude,
    });
    await this.audit.log(actor.id, 'sponsored_event.create', { type: 'sponsored_event', id: row.id }, { campaignId: row.campaignId, title: row.title }, ip);
    return eventDto(row);
  }

  async updateEvent(actor: AuthUser, id: string, input: z.infer<typeof eventUpdateSchema>, ip?: string) {
    const before = await this.eventRow(id);
    await this.checkMedia(input.coverMediaId);
    const startsAt = input.startsAt ?? before.startsAt;
    const endsAt = input.endsAt ?? before.endsAt;
    if (endsAt <= startsAt) throw new BadRequestException('endsAt must be after startsAt');
    const goalType = input.goalType ? apiToEnum<ChallengeGoalType>(input.goalType) : before.goalType;
    const goalValue = goalType === 'NONE' ? null : input.goalValue !== undefined ? input.goalValue : before.goalValue;
    if (goalType !== 'NONE' && !goalValue) throw new BadRequestException('A goal needs a positive goalValue');
    const row = await this.prisma.sponsoredEvent.update({
      where: { id },
      data: {
        ...input,
        kind: input.kind ? apiToEnum<SponsoredEventKind>(input.kind) : undefined,
        activityType: input.activityType === undefined ? undefined : input.activityType === null ? null : apiToEnum<ActivityType>(input.activityType),
        goalType,
        goalValue,
      },
      include: eventInclude,
    });
    await this.audit.log(actor.id, 'sponsored_event.update', { type: 'sponsored_event', id }, { fields: Object.keys(input) }, ip);
    return eventDto(row);
  }

  async setPublished(actor: AuthUser, id: string, published: boolean, ip?: string) {
    await this.eventRow(id);
    const row = await this.prisma.sponsoredEvent.update({ where: { id }, data: { published }, include: eventInclude });
    await this.audit.log(actor.id, published ? 'sponsored_event.publish' : 'sponsored_event.unpublish', { type: 'sponsored_event', id }, undefined, ip);
    return eventDto(row);
  }

  async deleteEvent(actor: AuthUser, id: string, ip?: string): Promise<void> {
    const before = await this.eventRow(id);
    if (before.participantCount > 0) throw new ConflictException('People have joined this event. Unpublish it instead.');
    await this.prisma.sponsoredEvent.delete({ where: { id } });
    await this.audit.log(actor.id, 'sponsored_event.delete', { type: 'sponsored_event', id }, { title: before.title }, ip);
  }

  /* ───────────── Reporting (aggregates only: no individual, no location) ───────────── */

  async adReport(id: string) {
    const ad = await this.adRow(id);
    const daily = await this.prisma.adStatDaily.findMany({ where: { adId: id }, orderBy: { day: 'asc' } });
    return {
      ad: adDto(ad),
      totals: { impressions: ad.impressionCount, clicks: ad.clickCount, ctr: ctr(ad.impressionCount, ad.clickCount) },
      daily: daily.map((d) => ({ day: dayOf(d.day), impressions: d.impressions, clicks: d.clicks, ctr: ctr(d.impressions, d.clicks) })),
    };
  }

  async campaignReport(id: string) {
    const campaign = await this.campaignRow(id);
    const [ads, events, daily] = await Promise.all([
      this.prisma.ad.findMany({ where: { campaignId: id }, orderBy: { createdAt: 'asc' }, include: adInclude }),
      this.prisma.sponsoredEvent.findMany({ where: { campaignId: id }, orderBy: { startsAt: 'asc' }, include: eventInclude }),
      this.prisma.adStatDaily.groupBy({ by: ['day'], where: { ad: { campaignId: id } }, _sum: { impressions: true, clicks: true }, orderBy: { day: 'asc' } }),
    ]);
    const impressions = ads.reduce((n, a) => n + a.impressionCount, 0);
    const clicks = ads.reduce((n, a) => n + a.clickCount, 0);
    const completions = events.length ? await this.prisma.sponsoredEventParticipant.count({ where: { event: { campaignId: id }, completedAt: { not: null } } }) : 0;
    return {
      campaign: campaignDto(campaign),
      totals: {
        impressions,
        clicks,
        ctr: ctr(impressions, clicks),
        impressionCap: campaign.impressionCap,
        capUsedPct: campaign.impressionCap ? Math.min(100, Math.round((impressions / campaign.impressionCap) * 1000) / 10) : null,
        eventParticipants: events.reduce((n, e) => n + e.participantCount, 0),
        eventCompletions: completions,
      },
      ads: ads.map(adDto),
      events: events.map(eventDto),
      daily: daily.map((d) => ({ day: dayOf(d.day), impressions: d._sum.impressions ?? 0, clicks: d._sum.clicks ?? 0, ctr: ctr(d._sum.impressions ?? 0, d._sum.clicks ?? 0) })),
    };
  }

  async eventReport(id: string) {
    const event = await this.eventRow(id);
    const [agg, completed, joinsByDay] = await Promise.all([
      this.prisma.sponsoredEventParticipant.aggregate({ where: { eventId: id }, _count: true, _sum: { progress: true }, _avg: { progress: true } }),
      this.prisma.sponsoredEventParticipant.count({ where: { eventId: id, completedAt: { not: null } } }),
      this.prisma.$queryRaw<{ day: Date; joins: number }[]>`SELECT ("joinedAt" AT TIME ZONE 'UTC')::date AS day, count(*)::int AS joins FROM "sponsored_event_participants" WHERE "eventId" = ${id}::uuid GROUP BY 1 ORDER BY 1`,
    ]);
    const participants = agg._count;
    return {
      event: eventDto(event),
      totals: {
        participants,
        completed,
        completionRatePct: participants ? Math.round((completed / participants) * 1000) / 10 : 0,
        totalProgress: Math.round((agg._sum.progress ?? 0) * 100) / 100,
        averageProgress: Math.round((agg._avg.progress ?? 0) * 100) / 100,
      },
      joinsByDay: joinsByDay.map((d) => ({ day: dayOf(d.day), joins: d.joins })),
    };
  }

  /* ───────────── internals ───────────── */

  private async campaignRow(id: string): Promise<CampaignRow> {
    const row = await this.prisma.campaign.findUnique({ where: { id }, include: campaignInclude });
    if (!row) throw new NotFoundException('Campaign not found');
    return row;
  }

  private async adRow(id: string): Promise<AdRow> {
    const row = await this.prisma.ad.findUnique({ where: { id }, include: adInclude });
    if (!row) throw new NotFoundException('Ad not found');
    return row;
  }

  private async eventRow(id: string): Promise<EventRow> {
    const row = await this.prisma.sponsoredEvent.findUnique({ where: { id }, include: eventInclude });
    if (!row) throw new NotFoundException('Sponsored event not found');
    return row;
  }

  /** Creative must be an uploaded image or video that finished processing. */
  private async checkMedia(mediaId: string | undefined): Promise<void> {
    if (!mediaId) return;
    const m = await this.prisma.media.findUnique({ where: { id: mediaId }, select: { status: true } });
    if (!m || m.status === 'DELETED') throw new BadRequestException({ code: 'media_not_found', message: 'Media not found' });
    if (m.status !== 'READY') throw new BadRequestException({ code: 'media_not_ready', message: 'This upload has not finished processing' });
  }
}
