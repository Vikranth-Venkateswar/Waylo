import { z } from 'zod';
import { pageQuerySchema } from '../../common/http/pagination.js';
import { activityTypeSchema, uuidSchema } from '../../common/http/schemas.js';

export const createCommunitySchema = z.object({
  name: z.string().trim().min(3).max(60),
  description: z.string().trim().max(1000).default(''),
  activityType: activityTypeSchema.nullable().optional(),
  isPrivate: z.boolean().default(false),
  coverMediaId: uuidSchema.nullable().optional(),
});
export type CreateCommunityInput = z.infer<typeof createCommunitySchema>;

export const updateCommunitySchema = z
  .object({
    name: z.string().trim().min(3).max(60),
    description: z.string().trim().max(1000),
    activityType: activityTypeSchema.nullable(),
    isPrivate: z.boolean(),
    coverMediaId: uuidSchema.nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });
export type UpdateCommunityInput = z.infer<typeof updateCommunitySchema>;

export const communityListQuerySchema = pageQuerySchema.extend({
  q: z.string().trim().max(60).optional(),
  activityType: activityTypeSchema.optional(),
});
export type CommunityListQuery = z.infer<typeof communityListQuerySchema>;

/** A community is addressed by its id or its slug. */
export const communityRefSchema = z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9-]+$/);

export const memberRoleSchema = z.object({ role: z.enum(['moderator', 'member']) });
export type MemberRoleInput = z.infer<typeof memberRoleSchema>;
