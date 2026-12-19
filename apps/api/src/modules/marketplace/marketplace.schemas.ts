import { z } from 'zod';
import { pageQuerySchema } from '../../common/http/pagination.js';
import { experienceCategories, gearCategories, stayTypes } from '../explore/explore.schemas.js';
import { isValidDate, TIME_RE } from './calendar.js';

const text = (max: number) => z.string().trim().max(max);
const name = z.string().trim().min(2).max(120);
const rupeesMinor = z.number().int().min(100).max(100_000_000); // ₹1 … ₹10,00,000
const list = (maxItems: number, maxLen = 80) => z.array(z.string().trim().min(1).max(maxLen)).max(maxItems);
const dateSchema = z.string().refine(isValidDate, 'Use a date like 2026-12-31');
const timeSchema = z.string().regex(TIME_RE, 'Use a time like 09:30');
const phone = z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid phone number');

export const idempotencyKeySchema = z.string().trim().min(8).max(200);

/* ───────────── Partner profile ───────────── */

export const partnerProfileSchema = z.object({
  businessName: name,
  phone,
  email: z.email().max(200),
  city: text(80).default(''),
  about: text(2000).default(''),
});
export type PartnerProfileInput = z.infer<typeof partnerProfileSchema>;

/* ───────────── Listings ───────────── */

/** A photo already on the listing (by URL) or a new upload (by media id, purpose "listing"). */
const photoSchema = z.union([z.object({ mediaId: z.uuid() }), z.object({ url: z.url().max(1000) })]);
const photos = z.array(photoSchema).max(12);

const placeFields = {
  city: z.string().trim().min(2).max(80),
  region: z.string().trim().min(2).max(80),
  locationName: z.string().trim().min(2).max(160),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
};

export const stayInputSchema = z.object({
  name,
  type: z.enum(stayTypes),
  ...placeFields,
  description: text(5000).default(''),
  priceFromMinor: rupeesMinor,
  amenities: list(30, 60).default([]),
  photos: photos.default([]),
  units: z.number().int().min(1).max(500),
  maxGuestsPerUnit: z.number().int().min(1).max(30),
  checkInTime: timeSchema.default('12:00'),
  checkOutTime: timeSchema.default('11:00'),
  published: z.boolean().default(true),
});
export type StayInput = z.infer<typeof stayInputSchema>;
export const stayPatchSchema = stayInputSchema.partial();
export type StayPatch = z.infer<typeof stayPatchSchema>;

export const gearInputSchema = z.object({
  name,
  brand: z.string().trim().min(1).max(80),
  category: z.enum(gearCategories),
  priceMinor: rupeesMinor,
  mrpMinor: rupeesMinor.nullable().optional(),
  description: text(5000).default(''),
  highlights: list(12, 160).default([]),
  photos: photos.default([]),
  stock: z.number().int().min(0).max(100_000),
  shippingMinor: z.number().int().min(0).max(1_000_000).default(0),
  published: z.boolean().default(true),
});
export type GearInput = z.infer<typeof gearInputSchema>;
export const gearPatchSchema = gearInputSchema.partial();
export type GearPatch = z.infer<typeof gearPatchSchema>;

export const scheduleSchema = z
  .array(z.object({ date: dateSchema, times: z.array(timeSchema).min(1).max(12) }))
  .max(366)
  .refine((days) => new Set(days.map((d) => d.date)).size === days.length, 'Each date can appear only once');

export const experienceInputSchema = z.object({
  name,
  category: z.enum(experienceCategories),
  ...placeFields,
  description: text(5000).default(''),
  priceMinor: rupeesMinor,
  durationMinutes: z.number().int().min(15).max(60 * 24 * 14),
  included: list(20, 160).default([]),
  requirements: list(20, 160).default([]),
  cancellationPolicy: text(1000).default(''),
  photos: photos.default([]),
  capacity: z.number().int().min(1).max(1000),
  schedule: scheduleSchema.default([]),
  published: z.boolean().default(true),
});
export type ExperienceInput = z.infer<typeof experienceInputSchema>;
export const experiencePatchSchema = experienceInputSchema.partial();
export type ExperiencePatch = z.infer<typeof experiencePatchSchema>;

export const listingKinds = ['stays', 'gear', 'experiences'] as const;
export type ListingKind = (typeof listingKinds)[number];

/* ───────────── Bookings ───────────── */

const contact = { contactName: z.string().trim().min(2).max(80), contactPhone: phone, note: text(500).default('') };

export const createBookingSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('stay'), listingId: z.uuid(), checkIn: dateSchema, checkOut: dateSchema, rooms: z.number().int().min(1).max(50), guests: z.number().int().min(1).max(200), ...contact }),
  z.object({ kind: z.literal('experience'), listingId: z.uuid(), date: dateSchema, time: timeSchema, people: z.number().int().min(1).max(50), ...contact }),
]);
export type CreateBookingInput = z.infer<typeof createBookingSchema>;

export const bookingStatuses = ['pendingPayment', 'confirmed', 'cancelled', 'completed', 'expired'] as const;

export const myBookingsQuerySchema = pageQuerySchema.extend({ when: z.enum(['upcoming', 'past']).optional() });
export type MyBookingsQuery = z.infer<typeof myBookingsQuerySchema>;

export const partnerBookingsQuerySchema = pageQuerySchema.extend({
  status: z.enum(bookingStatuses).optional(),
  kind: z.enum(['stay', 'experience']).optional(),
  when: z.enum(['upcoming', 'past']).optional(),
  q: z.string().trim().max(60).optional(),
});
export type PartnerBookingsQuery = z.infer<typeof partnerBookingsQuerySchema>;

export const reasonSchema = z.object({ reason: z.string().trim().min(3).max(300) });
export const optionalReasonSchema = z.object({ reason: z.string().trim().max(300).optional() });

export const stayAvailabilityQuerySchema = z.object({ checkIn: dateSchema, checkOut: dateSchema });

/* ───────────── Gear orders ───────────── */

export const createGearOrderSchema = z.object({
  productId: z.uuid(),
  quantity: z.number().int().min(1).max(20),
  delivery: z.object({
    name: z.string().trim().min(2).max(80),
    phone,
    addressLine: z.string().trim().min(5).max(300),
    city: z.string().trim().min(2).max(80),
    state: z.string().trim().min(2).max(80),
    pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a 6-digit PIN code'),
  }),
  note: text(500).default(''),
});
export type CreateGearOrderInput = z.infer<typeof createGearOrderSchema>;

export const gearOrderStatuses = ['placed', 'confirmed', 'shipped', 'delivered', 'cancelled'] as const;
export const gearOrdersQuerySchema = pageQuerySchema.extend({ status: z.enum(gearOrderStatuses).optional(), q: z.string().trim().max(60).optional() });
export type GearOrdersQuery = z.infer<typeof gearOrdersQuerySchema>;

export const shipSchema = z.object({ trackingInfo: z.string().trim().max(300).default('') });

/* ───────────── Admin ───────────── */

export const adminListingsQuerySchema = pageQuerySchema.extend({
  kind: z.enum(listingKinds).default('stays'),
  q: z.string().trim().max(60).optional(),
  hidden: z.enum(['true', 'false']).optional(),
  owned: z.enum(['true', 'false']).optional(),
});
export type AdminListingsQuery = z.infer<typeof adminListingsQuerySchema>;
