import { z } from 'zod';
import { pageQuerySchema } from '../../common/http/pagination.js';
import { uuidSchema } from '../../common/http/schemas.js';

export const updatePlanSchema = z
  .object({
    enabled: z.boolean(),
    /** Monthly price in paise. */
    priceMinor: z.number().int().positive(),
    benefits: z.string().trim().max(1000),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdatePlanInput = z.infer<typeof updatePlanSchema>;

/** Client-generated key that makes a retried "subscribe" return the same payment instead of a second one. */
export const idempotencyKeySchema = z.string().trim().min(8).max(200);

export const subscribersQuerySchema = pageQuerySchema.extend({ status: z.enum(['active', 'cancelling', 'ended']).optional() });
export const mySubscriptionsQuerySchema = pageQuerySchema.extend({ active: z.stringbool().optional() });

export const adminPlansQuerySchema = pageQuerySchema.extend({ enabled: z.stringbool().optional() });
export const adminSubscriptionsQuerySchema = pageQuerySchema.extend({
  status: z.enum(['pending', 'active', 'pastDue', 'cancelled', 'expired', 'revoked']).optional(),
  creatorId: uuidSchema.optional(),
  subscriberId: uuidSchema.optional(),
});
export const adminTransactionsQuerySchema = pageQuerySchema.extend({ creatorId: uuidSchema.optional(), subscriberId: uuidSchema.optional() });
export const adminRevokeSchema = z.object({ reason: z.string().trim().min(3).max(500) });
