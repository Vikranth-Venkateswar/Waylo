import { z } from 'zod';

export const mediaPurposeSchema = z.enum(['post', 'story', 'avatar', 'cover', 'activity', 'message', 'ad', 'exclusive', 'listing']);

export const createUploadSchema = z.object({
  type: z.enum(['image', 'video']),
  contentType: z.string().trim().toLowerCase().max(100),
  sizeBytes: z.number().int().positive(),
  purpose: mediaPurposeSchema.default('post'),
});
export type CreateUploadInput = z.infer<typeof createUploadSchema>;
