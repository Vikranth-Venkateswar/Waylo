import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { toUserSummary, type UserSummaryDto, userSummarySelect } from '../../common/dto/shared.js';
import { createdAtCursorOf, createdAtCursorWhere, type Page, toPage } from '../../common/http/pagination.js';
import { apiToEnum, enumToApi } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { Prisma, ReportStatus, ReportTargetType } from '../../generated/prisma/client.js';
import { AdminContentService, type ContentKind } from './admin-content.service.js';
import type { adminReportsQuery } from './admin.schemas.js';
import { AuditService } from './audit.service.js';

const reportInclude = { reporter: { select: userSummarySelect }, resolvedBy: { select: userSummarySelect } } satisfies Prisma.ReportInclude;
type ReportRow = Prisma.ReportGetPayload<{ include: typeof reportInclude }>;

export interface AdminReportDto {
  id: string;
  targetType: string;
  targetId: string;
  reason: string;
  details?: string;
  status: string;
  reporter: UserSummaryDto;
  resolvedBy?: UserSummaryDto;
  resolution?: string;
  createdAt: string;
  resolvedAt?: string;
}

/** What the moderator needs to judge a report without leaving the queue. */
export interface ReportTargetPreview {
  exists: boolean;
  owner?: UserSummaryDto;
  text?: string;
  removed?: boolean;
}

const REMOVABLE: Partial<Record<ReportTargetType, ContentKind>> = { POST: 'posts', COMMENT: 'comments', STORY: 'stories', GROUP: 'groups', COMMUNITY: 'communities' };

const toDto = (r: ReportRow): AdminReportDto => ({
  id: r.id,
  targetType: enumToApi(r.targetType),
  targetId: r.targetId,
  reason: r.reason,
  details: r.details ?? undefined,
  status: enumToApi(r.status),
  reporter: toUserSummary(r.reporter),
  resolvedBy: r.resolvedBy ? toUserSummary(r.resolvedBy) : undefined,
  resolution: r.resolution ?? undefined,
  createdAt: r.createdAt.toISOString(),
  resolvedAt: r.resolvedAt?.toISOString(),
});

@Injectable()
export class AdminReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly content: AdminContentService,
    private readonly audit: AuditService,
  ) {}

  async list(query: z.infer<typeof adminReportsQuery>): Promise<Page<AdminReportDto>> {
    const rows = await this.prisma.report.findMany({
      where: {
        status: query.status ? apiToEnum<ReportStatus>(query.status) : undefined,
        targetType: query.targetType ? apiToEnum<ReportTargetType>(query.targetType) : undefined,
        ...createdAtCursorWhere(query.cursor),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      include: reportInclude,
    });
    return toPage(rows, query.limit, createdAtCursorOf, toDto);
  }

  async detail(id: string) {
    const report = await this.load(id);
    const [target, otherReports] = await Promise.all([
      this.preview(report.targetType, report.targetId),
      this.prisma.report.count({ where: { targetType: report.targetType, targetId: report.targetId, id: { not: id } } }),
    ]);
    return { ...toDto(report), target, otherReportsOnTarget: otherReports, canRemoveContent: report.targetType in REMOVABLE };
  }

  async review(actor: AuthUser, id: string, ip?: string): Promise<AdminReportDto> {
    const report = await this.load(id);
    if (report.status !== 'OPEN') throw new BadRequestException('Only an open report can be taken for review');
    const row = await this.prisma.report.update({ where: { id }, data: { status: 'REVIEWING' }, include: reportInclude });
    await this.audit.log(actor.id, 'report.review', { type: 'report', id }, undefined, ip);
    return toDto(row);
  }

  async action(actor: AuthUser, id: string, resolution: string, removeContent: boolean, ip?: string): Promise<AdminReportDto & { contentRemoved: boolean }> {
    const report = await this.open(id);
    let contentRemoved = false;
    if (removeContent) {
      const kind = REMOVABLE[report.targetType];
      const type = enumToApi(report.targetType);
      if (!kind) throw new BadRequestException(`A reported ${type} cannot be removed from here; suspend the account instead`);
      contentRemoved = (await this.content.setRemoved(kind, report.targetId, new Date(), `Report ${id}: ${resolution}`.slice(0, 500))) === true;
      if (contentRemoved) await this.audit.log(actor.id, `${type}.remove`, { type, id: report.targetId }, { reason: resolution, reportId: id }, ip);
    }
    // Every open report about the same thing is settled by the same decision.
    await this.prisma.report.updateMany({
      where: { targetType: report.targetType, targetId: report.targetId, status: { in: ['OPEN', 'REVIEWING'] } },
      data: { status: 'ACTIONED', resolution, resolvedById: actor.id, resolvedAt: new Date() },
    });
    await this.audit.log(actor.id, 'report.action', { type: 'report', id }, { resolution, contentRemoved }, ip);
    return { ...toDto(await this.load(id)), contentRemoved };
  }

  async dismiss(actor: AuthUser, id: string, resolution: string, ip?: string): Promise<AdminReportDto> {
    await this.open(id);
    const row = await this.prisma.report.update({ where: { id }, data: { status: 'DISMISSED', resolution, resolvedById: actor.id, resolvedAt: new Date() }, include: reportInclude });
    await this.audit.log(actor.id, 'report.dismiss', { type: 'report', id }, { resolution }, ip);
    return toDto(row);
  }

  private async load(id: string): Promise<ReportRow> {
    const report = await this.prisma.report.findUnique({ where: { id }, include: reportInclude });
    if (!report) throw new NotFoundException('Report not found');
    return report;
  }

  private async open(id: string): Promise<ReportRow> {
    const report = await this.load(id);
    if (report.status === 'ACTIONED' || report.status === 'DISMISSED') throw new BadRequestException('This report has already been resolved');
    return report;
  }

  /** Message bodies are deliberately not shown: private conversations stay private even from staff. */
  private async preview(type: ReportTargetType, id: string): Promise<ReportTargetPreview> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return { exists: false };
    const p = this.prisma;
    const gone: ReportTargetPreview = { exists: false };
    const join = (...parts: (string | null)[]) => parts.filter(Boolean).join(' — ');
    switch (type) {
      case 'USER': {
        const u = await p.user.findUnique({ where: { id }, select: { ...userSummarySelect, status: true } });
        return u ? { exists: true, owner: toUserSummary(u), text: `Account status: ${enumToApi(u.status)}`, removed: u.status !== 'ACTIVE' } : gone;
      }
      case 'POST': {
        const r = await p.post.findUnique({ where: { id }, select: { caption: true, removedAt: true, deletedAt: true, author: { select: userSummarySelect } } });
        return r ? { exists: !r.deletedAt, owner: toUserSummary(r.author), text: r.caption, removed: r.removedAt !== null } : gone;
      }
      case 'COMMENT': {
        const r = await p.comment.findUnique({ where: { id }, select: { text: true, removedAt: true, deletedAt: true, author: { select: userSummarySelect } } });
        return r ? { exists: !r.deletedAt, owner: toUserSummary(r.author), text: r.text, removed: r.removedAt !== null } : gone;
      }
      case 'STORY': {
        const r = await p.story.findUnique({ where: { id }, select: { caption: true, removedAt: true, deletedAt: true, author: { select: userSummarySelect } } });
        return r ? { exists: !r.deletedAt, owner: toUserSummary(r.author), text: r.caption ?? '', removed: r.removedAt !== null } : gone;
      }
      case 'GROUP': {
        const r = await p.group.findUnique({ where: { id }, select: { name: true, description: true, removedAt: true, organiser: { select: userSummarySelect } } });
        return r ? { exists: true, owner: toUserSummary(r.organiser), text: join(r.name, r.description), removed: r.removedAt !== null } : gone;
      }
      case 'COMMUNITY': {
        const r = await p.community.findUnique({ where: { id }, select: { name: true, description: true, removedAt: true, owner: { select: userSummarySelect } } });
        return r ? { exists: true, owner: toUserSummary(r.owner), text: join(r.name, r.description), removed: r.removedAt !== null } : gone;
      }
      case 'ACTIVITY': {
        const r = await p.activity.findUnique({ where: { id }, select: { title: true, description: true, deletedAt: true, user: { select: userSummarySelect } } });
        return r ? { exists: !r.deletedAt, owner: toUserSummary(r.user), text: join(r.title, r.description) } : gone;
      }
      case 'MESSAGE': {
        const r = await p.message.findUnique({ where: { id }, select: { sender: { select: userSummarySelect } } });
        return r ? { exists: true, owner: r.sender ? toUserSummary(r.sender) : undefined, text: '(message content is not shown to staff)' } : gone;
      }
      case 'LIVE_SESSION': {
        const r = await p.liveSession.findUnique({ where: { id }, select: { title: true, description: true, status: true, host: { select: userSummarySelect } } });
        return r ? { exists: true, owner: toUserSummary(r.host), text: join(r.title, r.description, `Status: ${enumToApi(r.status)}`), removed: r.status === 'TERMINATED' } : gone;
      }
      case 'LIVE_COMMENT': {
        const r = await p.liveComment.findUnique({ where: { id }, select: { text: true, hiddenAt: true, user: { select: userSummarySelect } } });
        return r ? { exists: true, owner: toUserSummary(r.user), text: r.text, removed: r.hiddenAt !== null } : gone;
      }
      case 'SUBSCRIPTION': {
        const r = await p.subscription.findUnique({ where: { id }, select: { status: true, creator: { select: userSummarySelect } } });
        return r ? { exists: true, owner: toUserSummary(r.creator), text: `Subscription — status: ${enumToApi(r.status)}` } : gone;
      }
    }
  }
}
