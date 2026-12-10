import { z } from 'zod';

/**
 * The ONLY places an advertisement may appear. There is deliberately no
 * placement for activity tracking, maps, live group rides or emergency
 * screens: the API cannot serve an ad there.
 */
export const AD_PLACEMENTS = ['homeFeed', 'story'] as const;

export const nextAdsQuerySchema = z.object({
  placement: z.enum(AD_PLACEMENTS),
  count: z.coerce.number().int().min(1).max(3).default(1),
});
export type NextAdsQuery = z.infer<typeof nextAdsQuerySchema>;

export const sponsoredEventsQuerySchema = z.object({
  kind: z.enum(['journey', 'challenge', 'ride', 'event']).optional(),
  activityType: z.enum(['motorcycle', 'car', 'cycling', 'running', 'walking', 'hiking']).optional(),
  /** `active` = running now, `upcoming` = not started, `all` = both (default). Ended events are never listed. */
  when: z.enum(['active', 'upcoming', 'all']).default('all'),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().max(512).optional(),
});
export type SponsoredEventsQuery = z.infer<typeof sponsoredEventsQuerySchema>;
