import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { createdAtCursorOf, createdAtCursorWhere, type Page, type PageQuery, toPage } from '../../common/http/pagination.js';
import { apiToEnum, enumToApi } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { Report, ReportTargetType } from '../../generated/prisma/client.js';
import type { CreateReportInput } from './reports.schemas.js';

export interface ReportDto {
  id: string;
  targetType: string;
  targetId: string;
  reason: string;
  details?: string;
  status: string;
  resolution?: string;
  createdAt: string;
  resolvedAt?: string;
}

export function toReportDto(r: Report): ReportDto {
  return {
    id: r.id,
    targetType: enumToApi(r.targetType),
    targetId: r.targetId,
    reason: r.reason,
    details: r.details ?? undefined,
    status: enumToApi(r.status),
    resolution: r.resolution ?? undefined,
    createdAt: r.createdAt.toISOString(),
    resolvedAt: r.resolvedAt?.toISOString(),
  };
}

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Files a report. A reporter has at most one open report per target: filing
   * again returns the existing one (`created: false`) instead of adding rows.
   */
  async create(reporterId: string, input: CreateReportInput): Promise<{ report: ReportDto; created: boolean }> {
    const targetType = apiToEnum<ReportTargetType>(input.targetType);
    await this.assertTarget(reporterId, targetType, input.targetId);
    const existing = await this.prisma.report.findFirst({
      where: { reporterId, targetType, targetId: input.targetId, status: { in: ['OPEN', 'REVIEWING'] } },
    });
    if (existing) return { report: toReportDto(existing), created: false };
    const row = await this.prisma.report.create({
      data: { reporterId, targetType, targetId: input.targetId, reason: input.reason, details: input.details ?? null },
    });
    return { report: toReportDto(row), created: true };
  }

  async mine(reporterId: string, page: PageQuery): Promise<Page<ReportDto>> {
    const rows = await this.prisma.report.findMany({
      where: { reporterId, ...createdAtCursorWhere(page.cursor) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
    });
    return toPage(rows, page.limit, createdAtCursorOf, toReportDto);
  }

  /** The target must exist, and be something this reporter can actually have seen. */
  private async assertTarget(reporterId: string, type: ReportTargetType, id: string): Promise<void> {
    const p = this.prisma;
    let found = false;
    switch (type) {
      case 'USER':
        if (id === reporterId) throw new BadRequestException('You cannot report yourself');
        found = (await p.user.count({ where: { id, status: { not: 'DELETED' } } })) > 0;
        break;
      case 'POST':
        found = (await p.post.count({ where: { id, deletedAt: null } })) > 0;
        break;
      case 'COMMENT':
        found = (await p.comment.count({ where: { id, deletedAt: null } })) > 0;
        break;
      case 'STORY':
        found = (await p.story.count({ where: { id, deletedAt: null } })) > 0;
        break;
      case 'ACTIVITY':
        found = (await p.activity.count({ where: { id, deletedAt: null } })) > 0;
        break;
      case 'GROUP':
        found = (await p.group.count({ where: { id } })) > 0;
        break;
      case 'COMMUNITY':
        found = (await p.community.count({ where: { id } })) > 0;
        break;
      case 'MESSAGE':
        // Only someone in the conversation can report one of its messages.
        found = (await p.message.count({ where: { id, deletedAt: null, conversation: { members: { some: { userId: reporterId } } } } })) > 0;
        break;
      case 'LIVE_SESSION':
        found = (await p.liveSession.count({ where: { id } })) > 0;
        break;
      case 'LIVE_COMMENT':
        found = (await p.liveComment.count({ where: { id } })) > 0;
        break;
      case 'SUBSCRIPTION':
        // Only the subscriber or the creator can report a subscription.
        found = (await p.subscription.count({ where: { id, OR: [{ subscriberId: reporterId }, { creatorId: reporterId }] } })) > 0;
        break;
    }
    if (!found) throw new NotFoundException('The reported item does not exist');
  }
}
