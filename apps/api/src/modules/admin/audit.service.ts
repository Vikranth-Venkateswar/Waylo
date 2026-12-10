import { Injectable } from '@nestjs/common';
import { toUserSummary, type UserSummaryDto, userSummarySelect } from '../../common/dto/shared.js';
import { createdAtCursorOf, createdAtCursorWhere, type Page, type PageQuery, toPage } from '../../common/http/pagination.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';

export interface AuditEntryDto {
  id: string;
  actor?: UserSummaryDto;
  action: string;
  targetType?: string;
  targetId?: string;
  metadata?: unknown;
  ip?: string;
  createdAt: string;
}

/** Append-only log of administrative actions. Every mutating /admin route writes one entry. */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(actorId: string, action: string, target: { type: string; id: string } | null, metadata?: Record<string, unknown>, ip?: string): Promise<void> {
    await this.prisma.auditLog.create({
      data: { actorId, action, targetType: target?.type ?? null, targetId: target?.id ?? null, metadata: (metadata as Prisma.InputJsonValue | undefined) ?? undefined, ip: ip ?? null },
    });
  }

  async list(filter: { actorId?: string; action?: string; targetType?: string; targetId?: string }, page: PageQuery): Promise<Page<AuditEntryDto>> {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        actorId: filter.actorId,
        action: filter.action ? { startsWith: filter.action } : undefined,
        targetType: filter.targetType,
        targetId: filter.targetId,
        ...createdAtCursorWhere(page.cursor),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
      include: { actor: { select: userSummarySelect } },
    });
    return toPage(rows, page.limit, createdAtCursorOf, (r) => ({
      id: r.id,
      actor: r.actor ? toUserSummary(r.actor) : undefined,
      action: r.action,
      targetType: r.targetType ?? undefined,
      targetId: r.targetId ?? undefined,
      metadata: r.metadata ?? undefined,
      ip: r.ip ?? undefined,
      createdAt: r.createdAt.toISOString(),
    }));
  }
}
