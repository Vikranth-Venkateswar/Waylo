import { ConflictException, ForbiddenException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { EmailVerificationService, PasswordHasher, PasswordResetService, RefreshTokenError, TokenService } from '@nestjs/authentication';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { env } from '../../config/env.js';
import { Prisma } from '../../generated/prisma/client.js';
import { type MeDto, UsersReader } from '../users/users.reader.js';
import type { LoginInput, RegisterInput } from './auth.schemas.js';

export interface TokensDto {
  accessToken: string;
  refreshToken: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
}
export interface SessionDto {
  user: MeDto;
  tokens: TokensDto;
}

/** Days a deleted account is kept (signed out and hidden) before everything is erased. */
export const ACCOUNT_DELETION_GRACE_DAYS = 30;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly hasher: PasswordHasher,
    private readonly tokens: TokenService,
    private readonly emailVerification: EmailVerificationService,
    private readonly passwordReset: PasswordResetService,
    private readonly users: UsersReader,
    private readonly events: EventEmitter2,
  ) {}

  async register(input: RegisterInput): Promise<SessionDto> {
    const passwordHash = await this.hasher.hash(input.password);
    let userId: string;
    try {
      const created = await this.prisma.user.create({
        data: { email: input.email, username: input.username, name: input.name, passwordHash },
        select: { id: true },
      });
      userId = created.id;
    } catch (e) {
      // Insert and map the unique violation (a lookup first would race).
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const target = JSON.stringify(e.meta ?? {});
        const field = target.includes('username') ? 'username' : 'email';
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: field === 'username' ? 'username_taken' : 'email_taken',
          message: field === 'username' ? 'That username is already taken' : 'An account with this email already exists',
        });
      }
      throw e;
    }
    await this.sendVerification(userId, input.email);
    return this.session(userId, 'password');
  }

  async login(input: LoginInput): Promise<SessionDto> {
    const found = await this.prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true, passwordHash: true, status: true, suspendedUntil: true, suspensionReason: true, emailVerifiedAt: true },
    });
    // Always run the hash check (a dummy hash when there is no account) so timing
    // does not reveal which addresses are registered.
    const valid = await this.hasher.verify(input.password, found?.passwordHash ?? undefined);
    if (!valid || !found || found.status === 'DELETED') throw new UnauthorizedException('Invalid email or password');

    if (found.status === 'SUSPENDED') {
      if (found.suspendedUntil && found.suspendedUntil <= new Date()) {
        await this.prisma.user.update({ where: { id: found.id }, data: { status: 'ACTIVE', suspendedUntil: null, suspensionReason: null } });
      } else {
        throw new ForbiddenException({
          statusCode: 403,
          error: 'Forbidden',
          code: 'account_suspended',
          message: 'This account has been suspended',
          until: found.suspendedUntil?.toISOString() ?? null,
        });
      }
    }
    if (env.REQUIRE_VERIFIED_EMAIL && !found.emailVerifiedAt) {
      throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'email_unverified', message: 'Confirm your email address to sign in' });
    }
    // Signing in again reactivates a deactivated account.
    if (found.status === 'DEACTIVATED') {
      await this.prisma.user.update({ where: { id: found.id }, data: { status: 'ACTIVE', deactivatedAt: null } });
    }
    if (found.passwordHash && this.hasher.needsRehash(found.passwordHash)) {
      await this.prisma.user.update({ where: { id: found.id }, data: { passwordHash: await this.hasher.hash(input.password) } });
    }
    await this.prisma.user.update({ where: { id: found.id }, data: { lastSeenAt: new Date() } });
    return this.session(found.id, 'password');
  }

  async refresh(refreshToken: string): Promise<TokensDto> {
    try {
      const pair = await this.tokens.refresh(refreshToken);
      return { accessToken: pair.accessToken, refreshToken: pair.refreshToken, expiresIn: pair.expiresIn };
    } catch (e) {
      if (e instanceof RefreshTokenError) {
        throw new UnauthorizedException({ statusCode: 401, error: 'Unauthorized', code: 'invalid_refresh_token', message: 'Session expired. Sign in again.' });
      }
      throw e;
    }
  }

  async logout(refreshToken: string): Promise<void> {
    await this.tokens.revoke(refreshToken);
  }

  async logoutEverywhere(userId: string): Promise<void> {
    await this.tokens.revokeAll(userId);
  }

  async resendVerification(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, emailVerifiedAt: true } });
    if (!user || user.emailVerifiedAt) return;
    await this.sendVerification(userId, user.email);
  }

  /** True when the token verified an address. */
  async verifyEmail(token: string): Promise<boolean> {
    return (await this.emailVerification.verify(token)) !== null;
  }

  /** Always answers the same way, whether or not the address has an account. */
  requestPasswordReset(email: string): void {
    this.passwordReset.request(email);
  }

  /** True when the password was changed. Signs the user out everywhere. */
  async resetPassword(token: string, password: string): Promise<boolean> {
    return (await this.passwordReset.reset(token, password)) !== null;
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<TokensDto> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    const valid = await this.hasher.verify(currentPassword, user?.passwordHash ?? undefined);
    if (!valid || !user) throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'wrong_password', message: 'Current password is incorrect' });
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await this.hasher.hash(newPassword) } });
    await this.tokens.revokeAll(userId);
    const pair = await this.tokens.issue(userId, { method: 'password' });
    return { accessToken: pair.accessToken, refreshToken: pair.refreshToken, expiresIn: pair.expiresIn };
  }

  /** Hides the account and signs it out everywhere. Signing in again restores it. */
  async deactivate(userId: string, password: string): Promise<void> {
    await this.requirePassword(userId, password);
    await this.prisma.user.update({ where: { id: userId }, data: { status: 'DEACTIVATED', deactivatedAt: new Date() } });
    await this.endAllAccess(userId);
    this.events.emit('account.deactivated', { userId });
  }

  /**
   * Account deletion: the account disappears and is signed out immediately,
   * and every row and media file is erased after the grace period by
   * AccountPurgeService (or at once with `purgeNow`).
   */
  async requestDeletion(userId: string, password: string): Promise<{ purgeAfter: string }> {
    await this.requirePassword(userId, password);
    const now = new Date();
    await this.prisma.user.update({ where: { id: userId }, data: { status: 'DELETED', deletedAt: now, deletionRequestedAt: now } });
    await this.endAllAccess(userId);
    this.events.emit('account.deleted', { userId });
    return { purgeAfter: new Date(now.getTime() + ACCOUNT_DELETION_GRACE_DAYS * 86_400_000).toISOString() };
  }

  private async requirePassword(userId: string, password: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    const valid = await this.hasher.verify(password, user?.passwordHash ?? undefined);
    if (!valid || !user) throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'wrong_password', message: 'Password is incorrect' });
  }

  private async endAllAccess(userId: string): Promise<void> {
    await this.tokens.revokeAll(userId);
    await this.prisma.device.deleteMany({ where: { userId } });
    // Live location sharing must never outlive the account's access.
    await this.prisma.groupMember.updateMany({ where: { userId, sharingLocation: true }, data: { sharingLocation: false, sharingEndedAt: new Date() } });
  }

  private async sendVerification(userId: string, email: string): Promise<void> {
    try {
      await this.emailVerification.send({ id: userId, email });
    } catch (e) {
      // Registration must not fail because the mail provider is down; the user can ask again.
      this.logger.warn(`Could not send verification email: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private async session(userId: string, method: string): Promise<SessionDto> {
    const pair = await this.tokens.issue(userId, { method });
    const user = await this.users.me(userId);
    if (!user) throw new UnauthorizedException();
    return { user, tokens: { accessToken: pair.accessToken, refreshToken: pair.refreshToken, expiresIn: pair.expiresIn } };
  }
}
