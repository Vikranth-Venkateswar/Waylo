import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { TokenService } from '@nestjs/authentication';
import type { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { createdAtCursorOf, createdAtCursorWhere, type Page, toPage } from '../../common/http/pagination.js';
import { apiToEnum, enumToApi } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { Prisma, UserRole, UserStatus } from '../../generated/prisma/client.js';
import { AccountPurgeService } from '../auth/account-purge.service.js';
import type { adminUsersQuery } from './admin.schemas.js';
import { AuditService } from './audit.service.js';

const adminUserSelect = {
  id: true,
  email: true,
  username: true,
  name: true,
  role: true,
  status: true,
  isVerified: true,
  isPrivate: true,
  emailVerifiedAt: true,
  followerCount: true,
  followingCount: true,
  postCount: true,
  suspendedUntil: true,
  suspensionReason: true,
  deletedAt: true,
  lastSeenAt: true,
  createdAt: true,
} satisfies Prisma.UserSelect;
type AdminUserRow = Prisma.UserGetPayload<{ select: typeof adminUserSelect }>;

export interface AdminUserDto {
  id: string;
  email: string;
  username: string;
  name: string;
  role: string;
  status: string;
  isVerified: boolean;
  isPrivate: boolean;
  emailVerified: boolean;
  followers: number;
  following: number;
  postCount: number;
  suspendedUntil?: string;
  suspensionReason?: string;
  deletedAt?: string;
  lastSeenAt?: string;
  createdAt: string;
}

const toDto = (u: AdminUserRow): AdminUserDto => ({
  id: u.id,
  email: u.email,
  username: u.username,
  name: u.name,
  role: enumToApi(u.role),
  status: enumToApi(u.status),
  isVerified: u.isVerified,
  isPrivate: u.isPrivate,
  emailVerified: u.emailVerifiedAt !== null,
  followers: u.followerCount,
  following: u.followingCount,
  postCount: u.postCount,
  suspendedUntil: u.suspendedUntil?.toISOString(),
  suspensionReason: u.suspensionReason ?? undefined,
  deletedAt: u.deletedAt?.toISOString(),
  lastSeenAt: u.lastSeenAt?.toISOString(),
  createdAt: u.createdAt.toISOString(),
});

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly purgeService: AccountPurgeService,
    private readonly audit: AuditService,
  ) {}

  async list(query: z.infer<typeof adminUsersQuery>): Promise<Page<AdminUserDto>> {
    const q = query.q?.toLowerCase();
    const rows = await this.prisma.user.findMany({
      where: {
        status: query.status ? apiToEnum<UserStatus>(query.status) : undefined,
        role: query.role ? apiToEnum<UserRole>(query.role) : undefined,
        ...(q ? { AND: [{ OR: [{ username: { contains: q } }, { name: { contains: q, mode: 'insensitive' } }, { email: { contains: q } }] }] } : {}),
        ...createdAtCursorWhere(query.cursor),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      select: adminUserSelect,
    });
    return toPage(rows, query.limit, createdAtCursorOf, toDto);
  }

  async detail(id: string) {
    const user = await this.prisma.user.findUnique({ where: { id }, select: adminUserSelect });
    if (!user) throw new NotFoundException('User not found');
    const [activities, groups, devices, reportsAgainst, openReportsAgainst, reportsFiled, recentActions] = await Promise.all([
      this.prisma.activity.count({ where: { userId: id, deletedAt: null } }),
      this.prisma.groupMember.count({ where: { userId: id, status: 'JOINED' } }),
      this.prisma.device.count({ where: { userId: id } }),
      this.prisma.report.count({ where: { targetType: 'USER', targetId: id } }),
      this.prisma.report.count({ where: { targetType: 'USER', targetId: id, status: { in: ['OPEN', 'REVIEWING'] } } }),
      this.prisma.report.count({ where: { reporterId: id } }),
      this.prisma.auditLog.findMany({ where: { targetType: 'user', targetId: id }, orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, action: true, createdAt: true, metadata: true } }),
    ]);
    return {
      ...toDto(user),
      counts: { activities, groups, devices, reportsAgainst, openReportsAgainst, reportsFiled },
      recentActions: recentActions.map((a) => ({ id: a.id, action: a.action, createdAt: a.createdAt.toISOString(), metadata: a.metadata ?? undefined })),
    };
  }

  async suspend(actor: AuthUser, id: string, reason: string, until: Date | undefined, ip?: string): Promise<AdminUserDto> {
    const target = await this.target(actor, id);
    if (target.status === 'DELETED') throw new BadRequestException('This account has been deleted');
    const row = await this.prisma.user.update({
      where: { id },
      data: { status: 'SUSPENDED', suspendedUntil: until ?? null, suspensionReason: reason },
      select: adminUserSelect,
    });
    await this.endAccess(id);
    await this.audit.log(actor.id, 'user.suspend', { type: 'user', id }, { reason, until: until?.toISOString() ?? null }, ip);
    return toDto(row);
  }

  async unsuspend(actor: AuthUser, id: string, ip?: string): Promise<AdminUserDto> {
    const target = await this.target(actor, id);
    if (target.status !== 'SUSPENDED') throw new BadRequestException('This account is not suspended');
    const row = await this.prisma.user.update({ where: { id }, data: { status: 'ACTIVE', suspendedUntil: null, suspensionReason: null }, select: adminUserSelect });
    await this.audit.log(actor.id, 'user.unsuspend', { type: 'user', id }, undefined, ip);
    return toDto(row);
  }

  async setRole(actor: AuthUser, id: string, role: UserRole, ip?: string): Promise<AdminUserDto> {
    if (actor.id === id) throw new ForbiddenException('You cannot change your own role');
    const before = await this.prisma.user.findUnique({ where: { id }, select: { role: true, status: true } });
    if (!before || before.status === 'DELETED') throw new NotFoundException('User not found');
    const row = await this.prisma.user.update({ where: { id }, data: { role }, select: adminUserSelect });
    await this.audit.log(actor.id, 'user.role', { type: 'user', id }, { from: before.role, to: role }, ip);
    return toDto(row);
  }

  async setVerified(actor: AuthUser, id: string, isVerified: boolean, ip?: string): Promise<AdminUserDto> {
    const row = await this.prisma.user.update({ where: { id }, data: { isVerified }, select: adminUserSelect });
    await this.audit.log(actor.id, isVerified ? 'user.verify' : 'user.unverify', { type: 'user', id }, undefined, ip);
    return toDto(row);
  }

  async forceSignOut(actor: AuthUser, id: string, ip?: string): Promise<void> {
    await this.target(actor, id);
    await this.tokens.revokeAll(id);
    await this.audit.log(actor.id, 'user.sign_out', { type: 'user', id }, undefined, ip);
  }

  /**
   * Deletes an account on behalf of its owner or for a policy violation.
   * Default: hidden and signed out now, erased after the normal grace period.
   * `purge`: erased immediately, including stored media.
   */
  async remove(actor: AuthUser, id: string, purge: boolean, ip?: string): Promise<{ purged: boolean }> {
    if (actor.id === id) throw new ForbiddenException('Use the app to delete your own account');
    const user = await this.prisma.user.findUnique({ where: { id }, select: { id: true, status: true, username: true } });
    if (!user) throw new NotFoundException('User not found');
    await this.endAccess(id);
    // Logged first: the target row may no longer exist afterwards.
    await this.audit.log(actor.id, purge ? 'user.purge' : 'user.delete', { type: 'user', id }, { username: user.username }, ip);
    if (purge) {
      await this.purgeService.purge(id);
      return { purged: true };
    }
    if (user.status !== 'DELETED') {
      const now = new Date();
      await this.prisma.user.update({ where: { id }, data: { status: 'DELETED', deletedAt: now, deletionRequestedAt: now } });
    }
    return { purged: false };
  }

  /** Loads the target and enforces that moderators cannot act on staff accounts. */
  private async target(actor: AuthUser, id: string) {
    if (actor.id === id) throw new ForbiddenException('You cannot do this to your own account');
    const user = await this.prisma.user.findUnique({ where: { id }, select: { id: true, role: true, status: true } });
    if (!user) throw new NotFoundException('User not found');
    if (actor.role !== 'ADMIN' && user.role !== 'USER') throw new ForbiddenException('Only an administrator can act on staff accounts');
    return user;
  }

  private async endAccess(userId: string): Promise<void> {
    await this.tokens.revokeAll(userId);
    await this.prisma.device.deleteMany({ where: { userId } });
    await this.prisma.groupMember.updateMany({ where: { userId, sharingLocation: true }, data: { sharingLocation: false, sharingEndedAt: new Date() } });
  }
}
