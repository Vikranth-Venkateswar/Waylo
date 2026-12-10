import { http } from './index';

/** Reports to the moderation team (docs/api/media-ads-admin.md). */
export const REPORT_REASONS = [
  { value: 'spam', label: 'Spam' },
  { value: 'harassment', label: 'Harassment or bullying' },
  { value: 'hate', label: 'Hate speech' },
  { value: 'nudity', label: 'Nudity or sexual content' },
  { value: 'violence', label: 'Violence' },
  { value: 'dangerousActivity', label: 'Dangerous riding or activity' },
  { value: 'impersonation', label: 'Pretending to be someone else' },
  { value: 'privacy', label: 'Shares private information' },
  { value: 'scam', label: 'Scam or fraud' },
  { value: 'other', label: 'Something else' },
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number]['value'];
export type ReportTarget = 'user' | 'post' | 'comment' | 'message' | 'group' | 'activity' | 'story' | 'community' | 'liveSession' | 'liveComment' | 'subscription';

export interface ReportResult {
  id?: string;
  status?: string;
  alreadyReported?: boolean;
}

export const reportsApi = {
  create: (body: { targetType: ReportTarget; targetId: string; reason: ReportReason; details?: string }) => http.post<ReportResult>('/reports', body),
  mine: () => http.get<{ items: unknown[] }>('/reports/mine'),
};
