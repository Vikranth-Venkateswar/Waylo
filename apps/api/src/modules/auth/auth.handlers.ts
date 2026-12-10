import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  EmailVerificationHandler,
  type EmailVerificationLink,
  type PasswordResetAccount,
  PasswordResetHandler,
  type PasswordResetLink,
} from '@nestjs/authentication';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { env } from '../../config/env.js';
import { MailService } from '../mail/mail.service.js';

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function linkEmail(heading: string, intro: string, action: string, url: string, expiresAt: Date) {
  const mins = Math.max(1, Math.round((expiresAt.getTime() - Date.now()) / 60000));
  const life = mins >= 120 ? `${Math.round(mins / 60)} hours` : `${mins} minutes`;
  return {
    text: `${heading}\n\n${intro}\n\n${action}: ${url}\n\nThis link works once and expires in ${life}. If you did not ask for it, you can ignore this email.\n\n— Waylo`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px"><h2>${escapeHtml(heading)}</h2><p>${escapeHtml(intro)}</p><p><a href="${escapeHtml(url)}" style="display:inline-block;background:#C6F432;color:#0A0C10;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600">${escapeHtml(action)}</a></p><p style="color:#666;font-size:13px">This link works once and expires in ${life}. If you did not ask for it, you can ignore this email.</p></div>`,
  };
}

@Injectable()
export class WayloPasswordResetHandler extends PasswordResetHandler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerHandler('passwordReset', this);
  }

  async findUser(email: string): Promise<PasswordResetAccount | null> {
    const user = await this.prisma.user.findUnique({ where: { email }, select: { id: true, email: true, passwordHash: true, status: true } });
    if (!user || user.status === 'DELETED') return null;
    return { id: user.id, email: user.email, passwordHash: user.passwordHash };
  }

  async send(link: PasswordResetLink): Promise<void> {
    const body = linkEmail('Reset your Waylo password', 'We received a request to reset the password for your Waylo account.', 'Choose a new password', link.url, link.expiresAt);
    await this.mail.send({ to: link.email, subject: 'Reset your Waylo password', ...body });
  }

  async updatePassword(userId: string, passwordHash: string): Promise<void> {
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash } });
  }
}

@Injectable()
export class WayloEmailVerificationHandler extends EmailVerificationHandler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerHandler('emailVerification', this);
  }

  async send(link: EmailVerificationLink): Promise<void> {
    const body = linkEmail('Confirm your email address', 'Welcome to Waylo. Confirm this address to secure your account.', 'Confirm email', link.url, link.expiresAt);
    await this.mail.send({ to: link.email, subject: 'Confirm your Waylo email address', ...body });
  }

  async markVerified(userId: string, email: string): Promise<boolean> {
    // One conditional update: verifies nothing if the address changed since the link was sent.
    const result = await this.prisma.user.updateMany({
      where: { id: userId, email, status: { not: 'DELETED' } },
      data: { emailVerifiedAt: new Date() },
    });
    if (result.count !== 1) return false;
    // The owner's address becomes an administrator only once it is proven to be theirs.
    if (env.ADMIN_BOOTSTRAP_EMAIL && email === env.ADMIN_BOOTSTRAP_EMAIL.toLowerCase()) {
      await this.prisma.user.update({ where: { id: userId }, data: { role: 'ADMIN' } });
    }
    return true;
  }

  override isVerified(user: unknown): boolean {
    return (user as { emailVerified?: boolean } | null)?.emailVerified === true;
  }
}
