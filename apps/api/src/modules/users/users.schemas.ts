import { z } from 'zod';
import { pageQuerySchema } from '../../common/http/pagination.js';
import { activityTypeSchema, latSchema, lngSchema, uuidSchema, visibilitySchema } from '../../common/http/schemas.js';
import { usernameSchema } from '../auth/auth.schemas.js';

const website = z
  .string()
  .trim()
  .max(200)
  .refine((v) => v === '' || /^https?:\/\/[^\s]+$/i.test(v), 'Website must start with http:// or https://');

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    username: usernameSchema,
    bio: z.string().trim().max(300),
    location: z.string().trim().max(80),
    /** Empty string or null clears it. */
    website: website.nullable(),
    vehicle: z.string().trim().max(80).nullable(),
    interests: z.array(activityTypeSchema).max(6),
    isPrivate: z.boolean(),
    /** null removes the picture. */
    avatarMediaId: uuidSchema.nullable(),
    coverMediaId: uuidSchema.nullable(),
  })
  .partial();
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const notificationTypeSchema = z.enum([
  'follow',
  'followRequest',
  'like',
  'comment',
  'mention',
  'message',
  'groupInvite',
  'joinRequest',
  'groupUpdate',
  'separation',
  'emergency',
  'activityComplete',
  'system',
]);

export const updateSettingsSchema = z
  .object({
    defaultActivityVisibility: visibilitySchema,
    hideRouteEndsM: z.number().int().min(0).max(5000),
    showActivityTotals: z.boolean(),
    allowMessagesFrom: z.enum(['everyone', 'following', 'none']),
    /** Merged into the stored preferences: `{ "like": false }` turns likes off, `true` back on. */
    notificationPrefs: z.partialRecord(notificationTypeSchema, z.boolean()),
    pushPaused: z.boolean(),
  })
  .partial();
export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;

export const createZoneSchema = z.object({
  label: z.string().trim().min(1).max(40),
  latitude: latSchema,
  longitude: lngSchema,
  radiusM: z.number().int().min(100).max(5000).default(500),
});
export const updateZoneSchema = createZoneSchema.partial();
export type CreateZoneInput = z.infer<typeof createZoneSchema>;
export type UpdateZoneInput = z.infer<typeof updateZoneSchema>;

export const userSearchSchema = pageQuerySchema.extend({ q: z.string().trim().min(1).max(60) });
export type UserSearchQuery = z.infer<typeof userSearchSchema>;

export const usernameParamSchema = z.string().trim().toLowerCase().min(1).max(30);
