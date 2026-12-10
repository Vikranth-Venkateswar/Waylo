import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../common/prisma/prisma.service.js';
import type { NotificationType, PushProvider } from '../../../generated/prisma/client.js';
import { ApnsAdapter, ExpoAdapter, FcmAdapter, type PushAdapter, type PushMessage } from './push.adapters.js';

export interface SendPushOptions {
  /** The preference that governs this push. Omit for pushes no preference covers. */
  type?: NotificationType;
  /** Safety alerts ignore preferences and the pause switch. */
  force?: boolean;
}

/**
 * Delivers push notifications to a user's registered devices through
 * whichever providers are configured. With no credentials at all this is a
 * logged no-op, so the rest of the API behaves the same in development.
 *
 * Never logs device tokens or message text.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  /** Keyed by provider. Tests swap in fakes. */
  readonly adapters = new Map<PushProvider, PushAdapter>([
    ['FCM', new FcmAdapter()],
    ['APNS', new ApnsAdapter()],
    ['EXPO', new ExpoAdapter()],
  ]);
  private readonly warned = new Set<string>();

  constructor(private readonly prisma: PrismaService) {}

  /** Which providers have credentials (booleans only; shown on the admin health page). */
  status(): Record<string, boolean> {
    return Object.fromEntries([...this.adapters].map(([k, a]) => [k.toLowerCase(), a.configured]));
  }

  /** Resolves to the number of devices the providers accepted. Never throws. */
  async sendToUser(userId: string, message: PushMessage, options: SendPushOptions = {}): Promise<number> {
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { status: true, pushPaused: true, notificationPrefs: true, devices: { select: { pushToken: true, provider: true } } },
      });
      if (!user || user.status !== 'ACTIVE' || user.devices.length === 0) return 0;
      if (!options.force) {
        if (user.pushPaused) return 0;
        const prefs = (user.notificationPrefs ?? {}) as Record<string, boolean>;
        if (options.type && prefs[options.type] === false) return 0;
      }
      const badge = message.badge ?? (await this.prisma.notification.count({ where: { userId, readAt: null } }));
      let sent = 0;
      const dead: string[] = [];
      for (const [provider, adapter] of this.adapters) {
        const tokens = user.devices.filter((d) => d.provider === provider).map((d) => d.pushToken);
        if (tokens.length === 0) continue;
        if (!adapter.configured) {
          if (!this.warned.has(provider)) {
            this.warned.add(provider);
            this.logger.log(`push provider ${provider} is not configured; its devices are skipped`);
          }
          continue;
        }
        try {
          const result = await adapter.send(tokens, { ...message, badge });
          sent += result.sent;
          dead.push(...result.invalidTokens);
        } catch (e) {
          this.logger.warn(`push via ${provider} failed: ${e instanceof Error ? e.name : 'error'}`);
        }
      }
      if (dead.length) await this.prisma.device.deleteMany({ where: { pushToken: { in: dead } } });
      return sent;
    } catch (e) {
      this.logger.warn(`sendToUser failed: ${e instanceof Error ? e.message : String(e)}`);
      return 0;
    }
  }
}
