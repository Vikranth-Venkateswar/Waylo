import { z } from 'zod';
import { pageQuerySchema } from '../../common/http/pagination.js';
import { uuidSchema } from '../../common/http/schemas.js';

export const attachmentSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('image'), mediaId: uuidSchema }),
  z.object({ kind: z.literal('post'), postId: uuidSchema }),
  z.object({ kind: z.literal('activity'), activityId: uuidSchema }),
  z.object({ kind: z.literal('group'), groupId: uuidSchema }),
]);
export type AttachmentInput = z.infer<typeof attachmentSchema>;

export const sendMessageSchema = z
  .object({
    /** Chosen by the device; a retried send with the same value returns the first message. */
    clientId: z.string().trim().min(1).max(64).optional(),
    text: z.string().trim().min(1).max(4000).optional(),
    attachment: attachmentSchema.optional(),
  })
  .refine((v) => v.text !== undefined || v.attachment !== undefined, 'A message needs text or an attachment');
export type SendMessageInput = z.infer<typeof sendMessageSchema>;

export const openDirectSchema = z.object({ userId: uuidSchema });
export const createGroupConversationSchema = z.object({
  title: z.string().trim().min(1).max(80),
  memberIds: z.array(uuidSchema).min(1).max(49),
});
export const addMembersSchema = z.object({ memberIds: z.array(uuidSchema).min(1).max(49) });
export const updateConversationSchema = z
  .object({ title: z.string().trim().min(1).max(80).optional(), muted: z.boolean().optional() })
  .refine((v) => v.title !== undefined || v.muted !== undefined, 'Nothing to update');
export const listConversationsSchema = pageQuerySchema.extend({
  /** `requests` lists message requests; the default lists the inbox. */
  box: z.enum(['inbox', 'requests']).default('inbox'),
});
