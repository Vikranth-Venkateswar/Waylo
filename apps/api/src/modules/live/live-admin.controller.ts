import { Body, Controller, Get, HttpCode, Ip, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { Roles } from '../../common/auth/roles.js';
import { createdAtCursorOf, createdAtCursorWhere, toPage } from '../../common/http/pagination.js';
import { apiToEnum, uuidSchema } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { LiveSessionStatus } from '../../generated/prisma/client.js';
import { AuditService } from '../admin/audit.service.js';
import { LiveStreamService } from './live-stream.service.js';
import { sessionInclude } from './live.dto.js';
import { adminSessionsQuerySchema, reasonSchema } from './live.schemas.js';

const id = { schema: uuidSchema };

/** Staff moderation of live sessions. */
@ApiTags('admin')
@Roles('ADMIN', 'MODERATOR')
@Controller('admin/live')
export class LiveAdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stream: LiveStreamService,
    private readonly audit: AuditService,
  ) {}

  /** All sessions, newest first, each with its number of open reports. `reported=true` keeps only reported ones. */
  @Get('sessions')
  async sessions(@Query({ schema: adminSessionsQuerySchema }) q: z.infer<typeof adminSessionsQuerySchema>) {
    const reportedIds = q.reported
      ? (await this.prisma.report.findMany({ where: { targetType: 'LIVE_SESSION', status: { in: ['OPEN', 'REVIEWING'] } }, select: { targetId: true }, distinct: ['targetId'], take: 1000 })).map((r) => r.targetId)
      : undefined;
    const rows = await this.prisma.liveSession.findMany({
      where: { status: q.status ? apiToEnum<LiveSessionStatus>(q.status) : undefined, hostId: q.hostId, id: reportedIds ? { in: reportedIds } : undefined, ...createdAtCursorWhere(q.cursor) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      include: sessionInclude,
    });
    const counts = rows.length
      ? await this.prisma.report.groupBy({ by: ['targetId'], where: { targetType: 'LIVE_SESSION', targetId: { in: rows.map((r) => r.id) }, status: { in: ['OPEN', 'REVIEWING'] } }, _count: { _all: true } })
      : [];
    const openReports = new Map(counts.map((c) => [c.targetId, c._count._all]));
    return toPage(rows, q.limit, createdAtCursorOf, (r) => ({ ...this.stream.dto(r), hostStatus: r.host.status.toLowerCase(), openReports: openReports.get(r.id) ?? 0, terminatedById: r.terminatedById ?? undefined }));
  }

  @Get('sessions/:id')
  async session(@Param('id', id) sessionId: string) {
    const s = await this.prisma.liveSession.findUnique({ where: { id: sessionId }, include: sessionInclude });
    if (!s) throw new NotFoundException('Live session not found');
    const [openReports, comments] = await Promise.all([
      this.prisma.report.count({ where: { targetType: 'LIVE_SESSION', targetId: sessionId, status: { in: ['OPEN', 'REVIEWING'] } } }),
      this.prisma.liveComment.count({ where: { sessionId } }),
    ]);
    return {
      ...this.stream.dto(s),
      hostStatus: s.host.status.toLowerCase(),
      openReports,
      commentCount: comments,
    };
  }

  /** Takes a session off air immediately. Viewers are told and disconnected from it. */
  @HttpCode(200)
  @Post('sessions/:id/terminate')
  async terminate(@CurrentUser() actor: AuthUser, @Param('id', id) sessionId: string, @Body({ schema: reasonSchema }) body: z.infer<typeof reasonSchema>, @Ip() ip: string) {
    const s = await this.prisma.liveSession.findUnique({ where: { id: sessionId }, select: { id: true, hostId: true } });
    if (!s) throw new NotFoundException('Live session not found');
    const terminated = await this.stream.close(sessionId, 'TERMINATED', body.reason, actor.id);
    if (terminated) await this.audit.log(actor.id, 'live.session.terminate', { type: 'liveSession', id: sessionId }, { reason: body.reason, hostId: s.hostId }, ip);
    return { terminated };
  }

  @HttpCode(204)
  @Post('sessions/:id/comments/:commentId/hide')
  async hideComment(@CurrentUser() actor: AuthUser, @Param('id', id) sessionId: string, @Param('commentId', id) commentId: string, @Ip() ip: string) {
    await this.stream.hideComment(sessionId, commentId, actor.id, true);
    await this.audit.log(actor.id, 'live.comment.hide', { type: 'liveComment', id: commentId }, { sessionId }, ip);
  }
}
