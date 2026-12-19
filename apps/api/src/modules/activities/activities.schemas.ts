import { z } from 'zod';
import { activityTypeSchema, latSchema, lngSchema, visibilitySchema } from '../../common/http/schemas.js';

/** Where the rider is heading. Chosen by the rider; never a preset route. */
const destinationSchema = z.object({ name: z.string().trim().min(1).max(160), latitude: latSchema, longitude: lngSchema });

/** A client timestamp: epoch milliseconds or an ISO-8601 string. */
const timestamp = z.union([z.number().int().positive(), z.iso.datetime({ offset: true })]).transform((v) => new Date(v));
const optNum = z.number().finite().nullish();

export const createActivitySchema = z.object({
  /** Device-generated id (UUID recommended). Re-sending the same value returns the same activity. */
  clientId: z.string().trim().min(8).max(64).optional(),
  type: activityTypeSchema,
  title: z.string().trim().max(120).optional(),
  description: z.string().trim().max(2000).optional(),
  visibility: visibilitySchema.optional(),
  destination: destinationSchema.optional(),
  /** Set when the activity is this user's part of a group ride. */
  groupId: z.uuid().optional(),
  /** Create as DRAFT (still being set up) instead of READY. */
  draft: z.boolean().optional(),
  /** `simulated` marks demo / test recordings; they are labelled as such everywhere. */
  source: z.enum(['device', 'simulated']).optional(),
});
export type CreateActivityInput = z.infer<typeof createActivitySchema>;

export const transitionSchema = z.object({ at: timestamp.optional() }).optional();
export type TransitionInput = z.infer<typeof transitionSchema>;

export const finishSchema = z
  .object({
    at: timestamp.optional(),
    title: z.string().trim().max(120).optional(),
    description: z.string().trim().max(2000).optional(),
    visibility: visibilitySchema.optional(),
  })
  .optional();
export type FinishInput = z.infer<typeof finishSchema>;

export const updateActivitySchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).nullable(),
    visibility: visibilitySchema,
    type: activityTypeSchema,
    /** Change or clear (null) the destination, also while recording. */
    destination: destinationSchema.nullable(),
  })
  .partial();
export type UpdateActivityInput = z.infer<typeof updateActivitySchema>;

export const MAX_POINTS_PER_BATCH = 1000;

export const pointSchema = z.object({
  /** Monotonic per-activity sequence number assigned by the device, starting at 0. */
  seq: z.number().int().min(0).max(2_000_000_000),
  /** When the fix was taken: epoch milliseconds (preferred) or ISO-8601. */
  t: z.union([z.number().int().positive(), z.iso.datetime({ offset: true }).transform((v) => new Date(v).getTime())]),
  lat: latSchema,
  lng: lngSchema,
  /** Altitude in metres. Omit when the device has none. */
  alt: optNum,
  /** Speed in m/s from the location API. Omit or send null when unavailable. */
  speed: optNum,
  heading: optNum,
  /** Horizontal accuracy radius in metres. */
  acc: optNum,
  altAcc: optNum,
  // Real sensor readings only.
  cadence: optNum,
  power: optNum,
  hr: optNum,
  /** True for markers recorded while the activity was paused. */
  paused: z.boolean().optional(),
});
export type PointInput = z.infer<typeof pointSchema>;

export const pointsBatchSchema = z.object({ points: z.array(pointSchema).min(1).max(MAX_POINTS_PER_BATCH) });

const stopCategory = z.enum(['food', 'fuel', 'rest', 'photo', 'mechanical', 'traffic', 'other']);

export const createStopSchema = z.object({
  name: z.string().trim().max(120).optional(),
  category: stopCategory.optional(),
  note: z.string().trim().max(1000).optional(),
  latitude: latSchema,
  longitude: lngSchema,
  arrivedAt: timestamp,
  departedAt: timestamp.optional(),
});
export type CreateStopInput = z.infer<typeof createStopSchema>;

export const updateStopSchema = z
  .object({
    name: z.string().trim().max(120),
    category: stopCategory,
    note: z.string().trim().max(1000).nullable(),
    arrivedAt: timestamp,
    departedAt: timestamp,
  })
  .partial();
export type UpdateStopInput = z.infer<typeof updateStopSchema>;

export const mergeStopsSchema = z.object({ stopIds: z.array(z.uuid()).min(2).max(10) });

export const attachMediaSchema = z.object({ mediaId: z.uuid(), latitude: latSchema.optional(), longitude: lngSchema.optional() });

export const listActivitiesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().max(512).optional(),
  type: activityTypeSchema.optional(),
  /** Owner only. Default: completed. */
  status: z.enum(['draft', 'ready', 'recording', 'paused', 'completed', 'discarded']).optional(),
});
export type ListActivitiesQuery = z.infer<typeof listActivitiesQuerySchema>;

export const feedQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().max(512).optional(),
  type: activityTypeSchema.optional(),
  /** `following`: only people the caller follows (and the caller). Default: everything visible. */
  scope: z.enum(['all', 'following']).default('all'),
});
export type FeedQuery = z.infer<typeof feedQuerySchema>;

export const analyticsQuerySchema = z.object({
  period: z.enum(['day', 'week', 'month', 'year']).default('week'),
  type: z.union([activityTypeSchema, z.literal('all')]).default('all'),
  /** Minutes to add to UTC to get the user's local time (India = 330). Buckets follow local days. */
  tzOffsetMin: z.coerce.number().int().min(-840).max(840).default(0),
});
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;

/** `:id` in /users/:id/... may be a UUID or the literal "me". */
export const userIdOrMeSchema = z.union([z.literal('me'), z.uuid()]);
