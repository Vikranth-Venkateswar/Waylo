import { BadRequestException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService, type Tx } from '../../common/prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';

const minor = z.number().int().min(0).max(100_000_000);
const bps = z.number().int().min(0).max(10_000);

/**
 * Every admin-editable monetisation setting, with its validation and the
 * value used until an administrator changes it. Amounts are in paise.
 */
export const SETTINGS = {
  /** Smallest payout a creator may request (₹500). */
  'payout.minWithdrawalMinor': { schema: minor, default: 50_000 },
  /** Tax deducted at source from payouts, in basis points. 0 until the owner's accountant sets it. */
  'payout.tdsBps': { schema: bps, default: 0 },
  /** Days an earning stays pending (refund window) before it becomes available. */
  'earnings.holdDays': { schema: z.number().int().min(0).max(120), default: 7 },
  /** GST included in prices charged to users, in basis points. 0 until the owner's accountant sets it. */
  'tax.gstBps': { schema: bps, default: 0 },
  /** Waylo's share of a partner booking (stays, experiences), in basis points (1000 = 10 %). */
  'marketplace.commissionBps': { schema: bps, default: 1_000 },
  /** Minutes a booking holds rooms or seats while the guest pays. */
  'marketplace.holdMinutes': { schema: z.number().int().min(5).max(120), default: 15 },
  'subscription.minPriceMinor': { schema: minor, default: 4_900 },
  'subscription.maxPriceMinor': { schema: minor, default: 999_900 },
  /** Master switches. */
  'monetisation.subscriptionsEnabled': { schema: z.boolean(), default: true },
  'monetisation.liveEnabled': { schema: z.boolean(), default: true },
  /** When true, a creator must be approved by an administrator before earning. */
  'monetisation.requireCreatorApproval': { schema: z.boolean(), default: true },
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]['schema']>;
export type AllSettings = { [K in SettingKey]: SettingValue<K> };

export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[];

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async get<K extends SettingKey>(key: K, db: Tx | PrismaService = this.prisma): Promise<SettingValue<K>> {
    const row = await db.platformSetting.findUnique({ where: { key } });
    return this.parse(key, row?.value);
  }

  async all(): Promise<AllSettings> {
    const rows = await this.prisma.platformSetting.findMany();
    const stored = new Map(rows.map((r) => [r.key, r.value]));
    const out: Record<string, unknown> = {};
    for (const key of SETTING_KEYS) out[key] = this.parse(key, stored.get(key));
    return out as AllSettings;
  }

  /** Validates and stores one setting. Callers (admin routes) write the audit entry. */
  async set(key: string, value: unknown, updatedById: string): Promise<{ key: SettingKey; previous: unknown; value: unknown }> {
    if (!(key in SETTINGS)) throw new BadRequestException(`Unknown setting "${key}"`);
    const k = key as SettingKey;
    const parsed = SETTINGS[k].schema.safeParse(value);
    if (!parsed.success) throw new BadRequestException(`Invalid value for "${key}"`);
    const previous = await this.get(k);
    await this.prisma.platformSetting.upsert({
      where: { key },
      create: { key, value: parsed.data as Prisma.InputJsonValue, updatedById },
      update: { value: parsed.data as Prisma.InputJsonValue, updatedById },
    });
    return { key: k, previous, value: parsed.data };
  }

  private parse<K extends SettingKey>(key: K, stored: unknown): SettingValue<K> {
    if (stored !== undefined && stored !== null) {
      const parsed = SETTINGS[key].schema.safeParse(stored);
      if (parsed.success) return parsed.data as SettingValue<K>;
    }
    return SETTINGS[key].default as SettingValue<K>;
  }
}
