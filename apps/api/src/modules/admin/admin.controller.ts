import { Body, Controller, Delete, Get, HttpCode, Ip, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { Roles } from '../../common/auth/roles.js';
import { apiToEnum, uuidSchema } from '../../common/http/schemas.js';
import type { UserRole } from '../../generated/prisma/client.js';
import { AdminContentService, type ContentKind } from './admin-content.service.js';
import { AdminCostsService } from './admin-costs.service.js';
import { AdminInsightsService } from './admin-insights.service.js';
import { AdminReportsService } from './admin-reports.service.js';
import { AdminUsersService } from './admin-users.service.js';
import {
  actionReportSchema,
  adminContentQuery,
  adminReportsQuery,
  adminUsersQuery,
  auditQuery,
  contentKindSchema,
  daysQuery,
  deleteUserQuery,
  dismissReportSchema,
  removeSchema,
  roleSchema,
  suspendSchema,
  verifiedSchema,
} from './admin.schemas.js';
import { AuditService } from './audit.service.js';

/**
 * Staff routes. Moderators handle people, content and reports; anything
 * marked `@Roles('ADMIN')` (roles, verification, deletion, the audit log) is
 * for administrators only. Every mutation writes an audit entry.
 */
@ApiTags('admin')
@Roles('ADMIN', 'MODERATOR')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly users: AdminUsersService,
    private readonly content: AdminContentService,
    private readonly reports: AdminReportsService,
    private readonly insights: AdminInsightsService,
    private readonly audit: AuditService,
    private readonly costsService: AdminCostsService,
  ) {}

  /** Who is signed in to the dashboard, and what they may do. */
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return { id: user.id, name: user.name, username: user.username, email: user.email, role: user.role.toLowerCase() };
  }

  /* ───────────── Users ───────────── */

  @Get('users')
  listUsers(@Query({ schema: adminUsersQuery }) query: z.infer<typeof adminUsersQuery>) {
    return this.users.list(query);
  }

  @Get('users/:id')
  user(@Param('id', { schema: uuidSchema }) id: string) {
    return this.users.detail(id);
  }

  @Post('users/:id/suspend')
  @HttpCode(200)
  suspend(@CurrentUser() actor: AuthUser, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: suspendSchema }) body: z.infer<typeof suspendSchema>, @Ip() ip: string) {
    return this.users.suspend(actor, id, body.reason, body.until, ip);
  }

  @Post('users/:id/unsuspend')
  @HttpCode(200)
  unsuspend(@CurrentUser() actor: AuthUser, @Param('id', { schema: uuidSchema }) id: string, @Ip() ip: string) {
    return this.users.unsuspend(actor, id, ip);
  }

  @Post('users/:id/sign-out')
  @HttpCode(204)
  async signOut(@CurrentUser() actor: AuthUser, @Param('id', { schema: uuidSchema }) id: string, @Ip() ip: string): Promise<void> {
    await this.users.forceSignOut(actor, id, ip);
  }

  @Roles('ADMIN')
  @Patch('users/:id/role')
  role(@CurrentUser() actor: AuthUser, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: roleSchema }) body: z.infer<typeof roleSchema>, @Ip() ip: string) {
    return this.users.setRole(actor, id, apiToEnum<UserRole>(body.role), ip);
  }

  @Roles('ADMIN')
  @Patch('users/:id/verified')
  verified(@CurrentUser() actor: AuthUser, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: verifiedSchema }) body: z.infer<typeof verifiedSchema>, @Ip() ip: string) {
    return this.users.setVerified(actor, id, body.isVerified, ip);
  }

  @Roles('ADMIN')
  @Delete('users/:id')
  removeUser(@CurrentUser() actor: AuthUser, @Param('id', { schema: uuidSchema }) id: string, @Query({ schema: deleteUserQuery }) query: z.infer<typeof deleteUserQuery>, @Ip() ip: string) {
    return this.users.remove(actor, id, query.purge, ip);
  }

  /* ───────────── Content ───────────── */

  @Get('content/:kind')
  listContent(@Param('kind', { schema: contentKindSchema }) kind: ContentKind, @Query({ schema: adminContentQuery }) query: z.infer<typeof adminContentQuery>) {
    return this.content.list(kind, query);
  }

  @Post('content/:kind/:id/remove')
  @HttpCode(200)
  removeContent(
    @CurrentUser() actor: AuthUser,
    @Param('kind', { schema: contentKindSchema }) kind: ContentKind,
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: removeSchema }) body: z.infer<typeof removeSchema>,
    @Ip() ip: string,
  ) {
    return this.content.remove(actor, kind, id, body.reason, ip);
  }

  @Post('content/:kind/:id/restore')
  @HttpCode(200)
  restoreContent(@CurrentUser() actor: AuthUser, @Param('kind', { schema: contentKindSchema }) kind: ContentKind, @Param('id', { schema: uuidSchema }) id: string, @Ip() ip: string) {
    return this.content.restore(actor, kind, id, ip);
  }

  /* ───────────── Reports ───────────── */

  @Get('reports')
  listReports(@Query({ schema: adminReportsQuery }) query: z.infer<typeof adminReportsQuery>) {
    return this.reports.list(query);
  }

  @Get('reports/:id')
  report(@Param('id', { schema: uuidSchema }) id: string) {
    return this.reports.detail(id);
  }

  @Post('reports/:id/review')
  @HttpCode(200)
  reviewReport(@CurrentUser() actor: AuthUser, @Param('id', { schema: uuidSchema }) id: string, @Ip() ip: string) {
    return this.reports.review(actor, id, ip);
  }

  @Post('reports/:id/action')
  @HttpCode(200)
  actionReport(@CurrentUser() actor: AuthUser, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: actionReportSchema }) body: z.infer<typeof actionReportSchema>, @Ip() ip: string) {
    return this.reports.action(actor, id, body.resolution, body.removeContent, ip);
  }

  @Post('reports/:id/dismiss')
  @HttpCode(200)
  dismissReport(@CurrentUser() actor: AuthUser, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: dismissReportSchema }) body: z.infer<typeof dismissReportSchema>, @Ip() ip: string) {
    return this.reports.dismiss(actor, id, body.resolution, ip);
  }

  /* ───────────── Insights ───────────── */

  @Get('analytics/overview')
  overview(@Query({ schema: daysQuery }) query: z.infer<typeof daysQuery>) {
    return this.insights.overview(query.days);
  }

  @Get('system/health')
  health() {
    return this.insights.health();
  }

  /** Media hosting costs (R2 + Bunny) against the monthly budget. */
  @Roles('ADMIN')
  @Get('costs')
  costs() {
    return this.costsService.summary();
  }

  @Roles('ADMIN')
  @Get('audit-logs')
  auditLogs(@Query({ schema: auditQuery }) query: z.infer<typeof auditQuery>) {
    return this.audit.list({ actorId: query.actorId, action: query.action, targetType: query.targetType, targetId: query.targetId }, { limit: query.limit, cursor: query.cursor });
  }
}
