import { z } from 'zod';
import { pageQuerySchema } from '../../common/http/pagination.js';
import { contentCategorySchema, uuidSchema, visibilitySchema } from '../../common/http/schemas.js';

export const postKindSchema = z.enum(['photo', 'carousel', 'video', 'reel', 'activity', 'groupUpdate']);

const hashtag = z
  .string()
  .trim()
  .transform((v) => v.replace(/^#/, '').toLowerCase())
  .pipe(z.string().regex(/^[\p{L}\p{N}_]{1,50}$/u, 'Invalid hashtag'));

/** Who an otherwise visible post is for. "subscribers" = exclusive content. */
export const audienceSchema = z.enum(['public', 'subscribers']);

export const createPostSchema = z.object({
  kind: postKindSchema,
  mediaIds: z.array(uuidSchema).max(10).default([]),
  caption: z.string().trim().max(2200).default(''),
  /** Extra hashtags on top of the ones written in the caption. */
  hashtags: z.array(hashtag).max(30).default([]),
  location: z.string().trim().max(120).optional(),
  /** Defaults to the shared activity's type, otherwise "general". */
  category: contentCategorySchema.optional(),
  visibility: visibilitySchema.default('public'),
  audience: audienceSchema.default('public'),
  activityId: uuidSchema.optional(),
  groupId: uuidSchema.optional(),
  communityId: uuidSchema.optional(),
});
export type CreatePostInput = z.infer<typeof createPostSchema>;

export const updatePostSchema = z
  .object({
    caption: z.string().trim().max(2200),
    visibility: visibilitySchema,
    audience: audienceSchema,
    location: z.string().trim().max(120).nullable(),
    category: contentCategorySchema,
  })
  .partial();
export type UpdatePostInput = z.infer<typeof updatePostSchema>;

export const sharePostSchema = z.object({ channel: z.enum(['message', 'external', 'story']).default('external') });

export const userPostsQuerySchema = pageQuerySchema.extend({ kind: postKindSchema.optional() });
export type UserPostsQuery = z.infer<typeof userPostsQuerySchema>;

export const exploreQuerySchema = pageQuerySchema.extend({ category: z.union([contentCategorySchema, z.literal('all')]).default('all') });
export type ExploreQuery = z.infer<typeof exploreQuerySchema>;

export const searchQuerySchema = z.object({ q: z.string().trim().min(1).max(80), limit: z.coerce.number().int().min(1).max(30).default(10) });
export type SearchQuery = z.infer<typeof searchQuerySchema>;

export const postSearchQuerySchema = pageQuerySchema.extend({ q: z.string().trim().min(1).max(80) });
export type PostSearchQuery = z.infer<typeof postSearchQuerySchema>;

export const hashtagListQuerySchema = z.object({ q: z.string().trim().max(50).optional(), limit: z.coerce.number().int().min(1).max(50).default(30) });
export type HashtagListQuery = z.infer<typeof hashtagListQuerySchema>;

export const tagParamSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/^#/, '').toLowerCase())
  .pipe(z.string().min(1).max(50));

export const commentsQuerySchema = pageQuerySchema.extend({
  /** true: every comment and reply in one chronological list (what the mobile thread view uses). */
  flat: z.stringbool().default(false),
});
export type CommentsQuery = z.infer<typeof commentsQuerySchema>;

export const createCommentSchema = z.object({ text: z.string().trim().min(1).max(1000), parentId: uuidSchema.optional() });
export type CreateCommentInput = z.infer<typeof createCommentSchema>;

export const createStorySchema = z.object({ mediaId: uuidSchema, caption: z.string().trim().max(300).optional(), activityId: uuidSchema.optional() });
export type CreateStoryInput = z.infer<typeof createStorySchema>;

/** Hashtags written in free text: "#MonsoonRide" → "monsoonride". */
export function extractHashtags(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/(?:^|[^\p{L}\p{N}_&])#([\p{L}\p{N}_]{1,50})/gu)) out.add(m[1]!.toLowerCase());
  return [...out];
}

/** Usernames mentioned in free text: "@asha.rider" → "asha.rider". */
export function extractMentions(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/(?:^|[^a-zA-Z0-9._@])@([a-zA-Z0-9._]{3,30})/g)) out.add(m[1]!.toLowerCase().replace(/\.+$/, ''));
  return [...out].filter((u) => u.length >= 3).slice(0, 20);
}
