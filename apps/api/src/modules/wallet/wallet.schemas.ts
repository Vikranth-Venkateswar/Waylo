import { z } from 'zod';
import { pageQuerySchema } from '../../common/http/pagination.js';

const upper = (s: string) => s.trim().toUpperCase();

/** PAN: five letters, four digits, one letter (AAAPL1234C). The fourth letter is the holder type. */
export const panSchema = z.string().transform(upper).pipe(z.string().regex(/^[A-Z]{3}[ABCFGHLJPT][A-Z][0-9]{4}[A-Z]$/, 'Enter a valid PAN'));
/** IFSC: four letters, a zero, six alphanumerics (HDFC0001234). */
export const ifscSchema = z.string().transform(upper).pipe(z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid IFSC'));
export const bankAccountSchema = z.string().transform((s) => s.replace(/\s+/g, '')).pipe(z.string().regex(/^[0-9]{9,18}$/, 'Enter a valid bank account number'));
export const gstinSchema = z.string().transform(upper).pipe(z.string().regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'Enter a valid GSTIN'));

export const kycSubmitSchema = z.object({
  legalName: z.string().trim().min(2).max(120),
  pan: panSchema,
  bankAccountNumber: bankAccountSchema,
  bankIfsc: ifscSchema,
  bankAccountName: z.string().trim().min(2).max(120),
  gstin: gstinSchema.nullish(),
});
export type KycSubmitInput = z.infer<typeof kycSubmitSchema>;

export const ledgerSources = ['subscription', 'ads', 'marketplace', 'payout', 'adjustment'] as const;
export const ledgerQuerySchema = pageQuerySchema.extend({ source: z.enum(ledgerSources).optional() });
export type LedgerQuery = z.infer<typeof ledgerQuerySchema>;

export const payoutRequestSchema = z.object({ amountMinor: z.number().int().positive().max(100_000_000) });

/* ───────────── Admin ───────────── */

const bps = z.number().int().min(0).max(10_000);
const date = z.iso.datetime({ offset: true }).transform((s) => new Date(s));

export const programmeCreateSchema = z
  .object({
    key: z.string().trim().regex(/^[a-z][a-z0-9-]{1,39}$/, 'Lower-case letters, digits and dashes'),
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(500).default(''),
    opensAt: date.nullish(),
    closesAt: date.nullish(),
    isFounding: z.boolean().default(false),
    isDefault: z.boolean().default(false),
    active: z.boolean().default(true),
    subscriptionPlatformBps: bps,
    adsPlatformBps: bps.default(10_000),
  })
  .refine((p) => !p.opensAt || !p.closesAt || p.closesAt > p.opensAt, { message: 'closesAt must be after opensAt', path: ['closesAt'] });
export type ProgrammeCreateInput = z.infer<typeof programmeCreateSchema>;

export const programmeUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(500).optional(),
  opensAt: date.nullable().optional(),
  closesAt: date.nullable().optional(),
  isFounding: z.boolean().optional(),
  isDefault: z.literal(true).optional(),
  active: z.boolean().optional(),
  subscriptionPlatformBps: bps.optional(),
  adsPlatformBps: bps.optional(),
});
export type ProgrammeUpdateInput = z.infer<typeof programmeUpdateSchema>;

export const settingUpdateSchema = z.object({ value: z.union([z.number(), z.boolean(), z.string()]) });
export const noteSchema = z.object({ note: z.string().trim().max(500).optional() });
export const reasonSchema = z.object({ reason: z.string().trim().min(3).max(500) });
export const setProgrammeSchema = z.object({ programmeId: z.uuid(), reason: z.string().trim().min(3).max(500) });

export const adjustmentSchema = z.object({
  amountMinor: z.number().int().min(-100_000_000).max(100_000_000).refine((n) => n !== 0, 'Amount cannot be zero'),
  bucket: z.enum(['pending', 'available']).default('available'),
  reason: z.string().trim().min(5).max(500),
  /** Client-generated; the same key never creates a second adjustment. */
  idempotencyKey: z.string().trim().min(8).max(100),
});

export const refundSchema = z.object({ amountMinor: z.number().int().positive().optional(), reason: z.string().trim().min(3).max(500) });

export const adminCreatorsQuery = pageQuerySchema.extend({
  eligibility: z.enum(['notApplied', 'pending', 'approved', 'suspended']).optional(),
  kyc: z.enum(['notSubmitted', 'pending', 'verified', 'rejected']).optional(),
  programmeId: z.uuid().optional(),
  q: z.string().trim().max(80).optional(),
});
export const adminPayoutsQuery = pageQuerySchema.extend({
  status: z.enum(['requested', 'approved', 'processing', 'paid', 'failed', 'rejected', 'cancelled']).optional(),
  creatorId: z.uuid().optional(),
});
export const adminPaymentsQuery = pageQuerySchema.extend({
  purpose: z.enum(['subscription', 'booking']).optional(),
  status: z.enum(['created', 'paid', 'failed', 'partiallyRefunded', 'refunded', 'disputed', 'chargeback']).optional(),
  payerId: z.uuid().optional(),
  creatorId: z.uuid().optional(),
});
export const webhookEventsQuery = pageQuerySchema.extend({ outcome: z.enum(['processed', 'ignored']).optional(), type: z.string().trim().max(80).optional() });
export const suspiciousQuery = z.object({ days: z.coerce.number().int().min(1).max(90).default(30), rapidCount: z.coerce.number().int().min(2).max(1000).default(10) });
export const taxReportQuery = z.object({ financialYear: z.string().regex(/^\d{4}-\d{2}$/).optional(), format: z.enum(['json', 'csv']).default('json') });
