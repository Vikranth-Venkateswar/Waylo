import { z } from 'zod';
import { pageQuerySchema } from '../../common/http/pagination.js';

const optionalText = (max: number) => z.string().trim().max(max).optional();
const httpsUrl = z.url().max(2000).refine((u) => /^https?:\/\//i.test(u), 'Must be an http(s) URL');
const date = z.coerce.date();
const activityType = z.enum(['motorcycle', 'car', 'cycling', 'running', 'walking', 'hiking']);

/* ───────────── Users ───────────── */
export const adminUsersQuery = pageQuerySchema.extend({
  q: optionalText(100),
  status: z.enum(['active', 'deactivated', 'suspended', 'deleted']).optional(),
  role: z.enum(['user', 'moderator', 'admin']).optional(),
});
export const suspendSchema = z.object({ reason: z.string().trim().min(3).max(500), until: date.optional() }).refine((v) => !v.until || v.until > new Date(), 'until must be in the future');
export const roleSchema = z.object({ role: z.enum(['user', 'moderator', 'admin']) });
export const verifiedSchema = z.object({ isVerified: z.boolean() });
export const deleteUserQuery = z.object({ purge: z.stringbool().default(false) });

/* ───────────── Content ───────────── */
export const CONTENT_KINDS = ['posts', 'comments', 'stories', 'groups', 'communities'] as const;
export const contentKindSchema = z.enum(CONTENT_KINDS);
export const adminContentQuery = pageQuerySchema.extend({
  q: optionalText(100),
  removed: z.enum(['true', 'false', 'all']).default('all'),
  userId: z.uuid().optional(),
});
export const removeSchema = z.object({ reason: z.string().trim().min(3).max(500) });

/* ───────────── Reports ───────────── */
export const adminReportsQuery = pageQuerySchema.extend({
  status: z.enum(['open', 'reviewing', 'actioned', 'dismissed']).optional(),
  targetType: z.enum(['user', 'post', 'comment', 'message', 'group', 'activity', 'story', 'community']).optional(),
});
export const actionReportSchema = z.object({
  resolution: z.string().trim().min(3).max(1000),
  /** Also remove the reported post / comment / story / group / community. */
  removeContent: z.boolean().default(false),
});
export const dismissReportSchema = z.object({ resolution: z.string().trim().min(3).max(1000) });

/* ───────────── Sponsors, campaigns, ads, events ───────────── */
export const sponsorSchema = z.object({
  name: z.string().trim().min(1).max(120),
  website: httpsUrl.optional(),
  contactName: optionalText(120),
  contactEmail: z.email().max(254).optional(),
  logoMediaId: z.uuid().optional(),
  notes: optionalText(2000),
});
export const sponsorUpdateSchema = sponsorSchema.partial().extend({ status: z.enum(['active', 'paused', 'archived']).optional() });

const campaignBase = z.object({
  sponsorId: z.uuid(),
  type: z.enum(['advertising', 'sponsoredJourney', 'sponsoredChallenge', 'sponsoredRide', 'sponsoredEvent']),
  name: z.string().trim().min(1).max(160),
  startsAt: date,
  endsAt: date,
  targeting: z.object({ activityTypes: z.array(activityType).max(6).optional(), regions: z.array(z.string().trim().min(1).max(80)).max(20).optional() }).optional(),
  impressionCap: z.number().int().positive().nullable().optional(),
  notes: optionalText(2000),
});
export const campaignSchema = campaignBase.refine((v) => v.endsAt > v.startsAt, 'endsAt must be after startsAt');
export const campaignUpdateSchema = campaignBase.omit({ sponsorId: true, type: true }).partial();
export const campaignStatusSchema = z.object({ status: z.enum(['draft', 'scheduled', 'active', 'paused', 'ended']) });
export const adminCampaignsQuery = pageQuerySchema.extend({ sponsorId: z.uuid().optional(), status: campaignStatusSchema.shape.status.optional() });

const adBase = z.object({
  campaignId: z.uuid(),
  placement: z.enum(['homeFeed', 'story']),
  headline: z.string().trim().min(1).max(90),
  body: z.string().trim().max(300).optional(),
  mediaId: z.uuid().optional(),
  ctaLabel: z.string().trim().min(1).max(30).optional(),
  ctaUrl: httpsUrl,
  weight: z.number().int().min(1).max(100).optional(),
});
// Defaults live on the create schemas only: on a partial update a default would silently overwrite the stored value.
export const adSchema = adBase.extend({ body: z.string().trim().max(300).default(''), ctaLabel: z.string().trim().min(1).max(30).default('Learn more'), weight: z.number().int().min(1).max(100).default(1) });
export const adUpdateSchema = adBase.omit({ campaignId: true }).partial();
export const adminAdsQuery = pageQuerySchema.extend({ campaignId: z.uuid().optional(), status: z.enum(['draft', 'active', 'paused', 'rejected']).optional() });

const goalType = z.enum(['none', 'distanceKm', 'activityCount', 'movingHours', 'elevationM']);
const eventBase = z.object({
  campaignId: z.uuid(),
  kind: z.enum(['journey', 'challenge', 'ride', 'event']),
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(4000).optional(),
  activityType: activityType.nullable().optional(),
  startsAt: date,
  endsAt: date,
  locationName: optionalText(160),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  routePolyline: optionalText(100_000),
  goalType: goalType.optional(),
  goalValue: z.number().positive().nullable().optional(),
  coverMediaId: z.uuid().optional(),
});
export const eventSchema = eventBase
  .extend({ description: z.string().trim().max(4000).default(''), goalType: goalType.default('none') })
  .refine((v) => v.endsAt > v.startsAt, 'endsAt must be after startsAt')
  .refine((v) => v.goalType === 'none' || (v.goalValue ?? 0) > 0, 'A goal needs a positive goalValue');
export const eventUpdateSchema = eventBase.omit({ campaignId: true }).partial();
export const adminEventsQuery = pageQuerySchema.extend({ campaignId: z.uuid().optional() });

/* ───────────── Insights ───────────── */
export const daysQuery = z.object({ days: z.coerce.number().int().min(1).max(365).default(30) });
export const auditQuery = pageQuerySchema.extend({ actorId: z.uuid().optional(), action: optionalText(80), targetType: optionalText(40), targetId: optionalText(80) });
