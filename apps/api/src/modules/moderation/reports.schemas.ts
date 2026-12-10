import { z } from 'zod';

export const REPORT_REASONS = ['spam', 'harassment', 'hate', 'nudity', 'violence', 'dangerousActivity', 'impersonation', 'privacy', 'scam', 'other'] as const;
export const REPORT_TARGETS = ['user', 'post', 'comment', 'message', 'group', 'activity', 'story', 'community', 'liveSession', 'liveComment', 'subscription'] as const;

export const createReportSchema = z.object({
  targetType: z.enum(REPORT_TARGETS),
  targetId: z.uuid(),
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().max(1000).optional(),
});
export type CreateReportInput = z.infer<typeof createReportSchema>;
