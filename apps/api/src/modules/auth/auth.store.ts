import { Injectable } from '@nestjs/common';
import {
  AuthenticationStorage,
  type EmailTokenPurpose,
  type EmailTokenRecord,
  type EmailTokenStore,
  type RefreshTokenRecord,
  type RefreshTokenStore,
  type SessionRecord,
  type SessionStore,
} from '@nestjs/authentication';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';

const MAX_EMAIL_TOKENS_PER_USER = 5;

/**
 * Keeps refresh tokens and emailed tokens in PostgreSQL, so sign-ins survive
 * restarts and work across several API instances. Tokens are stored only as
 * SHA-256 hashes (the `id` the auth package hands us).
 */
@Injectable()
export class PrismaAuthStore implements RefreshTokenStore, EmailTokenStore, SessionStore {
  constructor(
    private readonly prisma: PrismaService,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({ refreshTokens: this, emailTokens: this, sessions: this });
  }

  /* ───────────── Browser sessions ─────────────
   * Waylo clients sign in with bearer tokens only; cookie sessions are never
   * created. The auth package still asks for a session store (password reset
   * ends "every session"), so this is a deliberate empty store, not a cache.
   */

  async getSession(_id: string): Promise<SessionRecord | undefined> {
    return undefined;
  }

  async createSession(_record: SessionRecord): Promise<void> {
    throw new Error('Cookie sessions are not enabled: Waylo signs clients in with bearer tokens');
  }

  async touchSession(_id: string, _lastActiveAt: Date): Promise<void> {}

  async deleteSession(_id: string): Promise<boolean> {
    return false;
  }

  async listUserSessions(_userId: string): Promise<SessionRecord[]> {
    return [];
  }

  async deleteUserSessions(_userId: string): Promise<void> {}

  /* ───────────── Refresh tokens ───────────── */

  async getRefreshToken(id: string): Promise<RefreshTokenRecord | undefined> {
    const row = await this.prisma.refreshToken.findUnique({ where: { id } });
    if (!row) return undefined;
    return {
      id: row.id,
      familyId: row.familyId,
      userId: row.userId,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      familyExpiresAt: row.familyExpiresAt,
      ...(row.usedAt ? { usedAt: row.usedAt } : {}),
      ...(row.claims ? { claims: row.claims as Record<string, unknown> } : {}),
    };
  }

  async saveRefreshToken(record: RefreshTokenRecord): Promise<void> {
    await this.prisma.refreshToken.create({
      data: {
        id: record.id,
        familyId: record.familyId,
        userId: record.userId,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
        familyExpiresAt: record.familyExpiresAt,
        usedAt: record.usedAt ?? null,
        claims: (record.claims as Prisma.InputJsonValue | undefined) ?? undefined,
      },
    });
    // Keep the tables bounded: drop this user's dead families and stale revocations.
    await this.prisma.refreshToken.deleteMany({ where: { userId: record.userId, familyExpiresAt: { lt: record.createdAt } } });
    await this.prisma.revokedTokenFamily.deleteMany({ where: { expiresAt: { lt: record.createdAt } } });
  }

  async markRefreshTokenUsed(id: string, at: Date): Promise<boolean> {
    // One conditional write: exactly one of several concurrent calls wins.
    const result = await this.prisma.refreshToken.updateMany({ where: { id, usedAt: null }, data: { usedAt: at } });
    return result.count === 1;
  }

  async revokeRefreshTokenFamily(familyId: string): Promise<void> {
    const newest = await this.prisma.refreshToken.findFirst({
      where: { familyId },
      orderBy: { familyExpiresAt: 'desc' },
      select: { familyExpiresAt: true },
    });
    const expiresAt = newest?.familyExpiresAt ?? new Date(Date.now() + 365 * 24 * 3600 * 1000);
    await this.prisma.revokedTokenFamily.upsert({ where: { familyId }, create: { familyId, expiresAt }, update: {} });
  }

  async isRefreshTokenFamilyRevoked(familyId: string): Promise<boolean> {
    return (await this.prisma.revokedTokenFamily.findUnique({ where: { familyId }, select: { familyId: true } })) !== null;
  }

  async revokeUserRefreshTokens(userId: string): Promise<void> {
    const families = await this.prisma.refreshToken.groupBy({
      by: ['familyId'],
      where: { userId },
      _max: { familyExpiresAt: true },
    });
    if (families.length === 0) return;
    await this.prisma.revokedTokenFamily.createMany({
      data: families.map((f) => ({ familyId: f.familyId, expiresAt: f._max.familyExpiresAt ?? new Date() })),
      skipDuplicates: true,
    });
  }

  /* ───────────── Emailed tokens (password reset, email verification) ───────────── */

  async saveEmailToken(record: EmailTokenRecord): Promise<void> {
    await this.prisma.emailToken.create({
      data: {
        id: record.id,
        purpose: record.purpose,
        userId: record.userId,
        email: record.email,
        fingerprint: record.fingerprint ?? null,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
      },
    });
    await this.prisma.emailToken.deleteMany({ where: { expiresAt: { lte: record.createdAt } } });
    // Cap outstanding tokens per user and purpose: anyone can request a reset link.
    const extra = await this.prisma.emailToken.findMany({
      where: { userId: record.userId, purpose: record.purpose },
      orderBy: { expiresAt: 'desc' },
      skip: MAX_EMAIL_TOKENS_PER_USER,
      select: { id: true },
    });
    if (extra.length) await this.prisma.emailToken.deleteMany({ where: { id: { in: extra.map((e) => e.id) } } });
  }

  async consumeEmailToken(id: string, purpose: EmailTokenPurpose): Promise<EmailTokenRecord | undefined> {
    // Atomic get-and-delete: a link works once however many requests present it.
    const rows = await this.prisma.$queryRaw<
      { id: string; purpose: string; userId: string; email: string; fingerprint: string | null; createdAt: Date; expiresAt: Date }[]
    >`DELETE FROM "email_tokens" WHERE "id" = ${id} AND "purpose" = ${purpose} RETURNING "id", "purpose", "userId"::text AS "userId", "email", "fingerprint", "createdAt", "expiresAt"`;
    const row = rows[0];
    if (!row) return undefined;
    return {
      id: row.id,
      purpose: row.purpose as EmailTokenPurpose,
      userId: row.userId,
      email: row.email,
      ...(row.fingerprint ? { fingerprint: row.fingerprint } : {}),
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
    };
  }

  async deleteUserEmailTokens(userId: string, purpose: EmailTokenPurpose): Promise<void> {
    await this.prisma.emailToken.deleteMany({ where: { userId, purpose } });
  }
}
