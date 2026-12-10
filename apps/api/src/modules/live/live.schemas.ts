import { z } from 'zod';
import { pageQuerySchema } from '../../common/http/pagination.js';
import { contentCategorySchema } from '../../common/http/schemas.js';

export const MAX_COMMENT_LENGTH = 300;
export const REACTIONS = ['heart', 'fire', 'clap', 'wow', 'laugh'] as const;

export const createSessionSchema = z.object({
  title: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).default(''),
  category: contentCategorySchema.default('general'),
  subscribersOnly: z.boolean().default(false),
  commentsEnabled: z.boolean().default(true),
  /** The host agrees to the session being recorded. Recording still only happens when the streaming provider supports it. */
  recordingConsent: z.boolean().default(false),
});
export type CreateSessionInput = z.infer<typeof createSessionSchema>;

export const updateSessionSchema = z
  .object({
    title: z.string().trim().min(1).max(100),
    description: z.string().trim().max(500),
    commentsEnabled: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');
export type UpdateSessionInput = z.infer<typeof updateSessionSchema>;

export const discoverQuerySchema = pageQuerySchema.extend({ category: contentCategorySchema.optional() });
export const adminSessionsQuerySchema = pageQuerySchema.extend({
  status: z.enum(['created', 'live', 'interrupted', 'ended', 'terminated']).optional(),
  hostId: z.uuid().optional(),
  reported: z.stringbool().optional(),
});

export const reasonSchema = z.object({ reason: z.string().trim().min(3).max(300) });

/* ───────────── Socket payloads ───────────── */

export const rtSessionSchema = z.object({ sessionId: z.uuid() });
export const rtCommentSchema = z.object({ sessionId: z.uuid(), text: z.string().trim().min(1).max(MAX_COMMENT_LENGTH), replyToId: z.uuid().optional() });
export const rtLikeSchema = z.object({ sessionId: z.uuid(), reaction: z.enum(REACTIONS).default('heart') });
