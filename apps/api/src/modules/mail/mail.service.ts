import { Injectable, Logger } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../../config/env.js';

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/**
 * Sends transactional email. The provider is chosen by MAIL_PROVIDER:
 * - `console` (default): logs the message and keeps it in memory. No account needed.
 * - `smtp`: any SMTP service (Amazon SES SMTP, Resend, Postmark, Mailgun, a mailbox …).
 *
 * To add an HTTP API provider later, implement another branch in `send()`;
 * nothing else in the codebase knows how mail is delivered.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter?: Transporter;
  /** Messages "sent" by the console provider, newest last. Used by tests and local development. */
  readonly outbox: OutgoingMail[] = [];

  async send(mail: OutgoingMail): Promise<void> {
    if (env.MAIL_PROVIDER === 'smtp') {
      if (!env.SMTP_HOST) throw new Error('MAIL_PROVIDER=smtp requires SMTP_HOST');
      this.transporter ??= nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE,
        auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS ?? '' } : undefined,
      });
      await this.transporter.sendMail({ from: env.MAIL_FROM, ...mail });
      return;
    }
    this.outbox.push(mail);
    if (this.outbox.length > 200) this.outbox.shift();
    // The body can contain a sign-in link: log only who and what, never the content.
    this.logger.log(`[console mail] to=${mail.to} subject="${mail.subject}"`);
  }
}
