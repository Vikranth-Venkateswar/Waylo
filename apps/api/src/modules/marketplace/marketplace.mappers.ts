import { toUserSummary, type UserSummaryDto, userSummarySelect } from '../../common/dto/shared.js';
import { enumToApi } from '../../common/http/schemas.js';
import type { Booking, Experience, GearOrder, GearProduct, PartnerProfile, Prisma, Stay } from '../../generated/prisma/client.js';
import { type ExperienceDto, type GearDto, type StayDto, toExperienceDto, toGearDto, toStayDto } from '../explore/explore.mappers.js';
import { freeCancellationOpen, isoDate, startInstant } from './calendar.js';

/* ───────────── Partner profile ───────────── */

export interface PartnerProfileDto {
  businessName: string;
  phone: string;
  email: string;
  city: string;
  about: string;
  createdAt: string;
}

export const toPartnerProfileDto = (p: PartnerProfile): PartnerProfileDto => ({
  businessName: p.businessName,
  phone: p.phone,
  email: p.email,
  city: p.city,
  about: p.about,
  createdAt: p.createdAt.toISOString(),
});

/* ───────────── The partner's own listings ───────────── */

/** What the partner sees about their own listing, on top of what guests see. */
interface ManageFields {
  published: boolean;
  hidden: boolean;
  hiddenReason: string | null;
  createdAt: string;
  updatedAt: string;
}

const manage = (row: { published: boolean; hiddenAt: Date | null; hiddenReason: string | null; createdAt: Date; updatedAt: Date }): ManageFields => ({
  published: row.published,
  hidden: row.hiddenAt !== null,
  hiddenReason: row.hiddenAt ? row.hiddenReason : null,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

export type OwnStayDto = StayDto & ManageFields;
export type OwnGearDto = GearDto & ManageFields;
export type OwnExperienceDto = ExperienceDto & ManageFields;

export const toOwnStayDto = (row: Stay): OwnStayDto => ({ ...toStayDto(row), ...manage(row) });
export const toOwnGearDto = (row: GearProduct): OwnGearDto => ({ ...toGearDto(row), ...manage(row) });
export const toOwnExperienceDto = (row: Experience): OwnExperienceDto => ({ ...toExperienceDto(row), ...manage(row) });

/* ───────────── Bookings ───────────── */

export const bookingInclude = {
  stay: { select: { id: true, imageUrls: true, locationName: true, city: true, checkInTime: true, checkOutTime: true } },
  experience: { select: { id: true, imageUrls: true, locationName: true, city: true, durationMinutes: true } },
  guest: { select: userSummarySelect },
  partner: { select: { partnerProfile: true } },
} satisfies Prisma.BookingInclude;

export type BookingRow = Prisma.BookingGetPayload<{ include: typeof bookingInclude }>;

export interface BookingDto {
  id: string;
  code: string;
  kind: 'stay' | 'experience';
  status: 'pendingPayment' | 'confirmed' | 'cancelled' | 'completed' | 'expired';
  listing: { id: string | null; name: string; image: string | null; locationName: string | null; city: string | null };
  /** Stay: check-in. Experience: the day. 'YYYY-MM-DD'. */
  startDate: string;
  /** Stay: check-out. */
  endDate: string | null;
  /** Experience slot, or the stay's check-in time. */
  startTime: string | null;
  /** Stay check-out time. */
  endTime: string | null;
  nights: number;
  rooms: number;
  guests: number;
  unitPriceMinor: number;
  amountMinor: number;
  currency: string;
  refundMinor: number;
  contactName: string;
  contactPhone: string;
  note: string;
  paymentOrderId: string | null;
  /** Until when unpaid rooms or seats are held. */
  holdExpiresAt: string | null;
  /** True while the guest may still cancel for a full refund. */
  freeCancellation: boolean;
  cancelledBy: 'guest' | 'partner' | 'system' | null;
  cancelReason: string | null;
  createdAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  completedAt: string | null;
  /** The host, for the guest. Contact details only once confirmed. */
  partner?: { name: string; phone: string | null; email: string | null };
  /** The guest, for the partner. */
  guest?: UserSummaryDto;
}

export function bookingStart(b: Pick<Booking, 'startDate' | 'slotTime' | 'kind'> & { stay?: { checkInTime: string } | null }): Date {
  return startInstant(isoDate(b.startDate), b.slotTime ?? b.stay?.checkInTime ?? '12:00');
}

export function toBookingDto(b: BookingRow, viewer: 'guest' | 'partner', now = new Date()): BookingDto {
  const listing = b.stay ?? b.experience;
  const profile = b.partner.partnerProfile;
  const live = b.status === 'CONFIRMED' || b.status === 'COMPLETED';
  return {
    id: b.id,
    code: b.code,
    kind: b.kind === 'STAY' ? 'stay' : 'experience',
    status: enumToApi(b.status) as BookingDto['status'],
    listing: { id: listing?.id ?? null, name: b.listingName, image: listing?.imageUrls[0] ?? null, locationName: listing?.locationName ?? null, city: listing?.city ?? null },
    startDate: isoDate(b.startDate),
    endDate: b.endDate ? isoDate(b.endDate) : null,
    startTime: b.slotTime ?? b.stay?.checkInTime ?? null,
    endTime: b.kind === 'STAY' ? (b.stay?.checkOutTime ?? null) : null,
    nights: b.nights,
    rooms: b.kind === 'STAY' ? b.units : 0,
    guests: b.guests,
    unitPriceMinor: b.unitPriceMinor,
    amountMinor: b.amountMinor,
    currency: b.currency,
    refundMinor: b.refundMinor,
    contactName: b.contactName,
    contactPhone: b.contactPhone,
    note: b.note,
    paymentOrderId: b.paymentOrderId,
    holdExpiresAt: b.status === 'PENDING_PAYMENT' && b.holdExpiresAt ? b.holdExpiresAt.toISOString() : null,
    freeCancellation: (b.status === 'CONFIRMED' && freeCancellationOpen(bookingStart(b), now)) || b.status === 'PENDING_PAYMENT',
    cancelledBy: (b.cancelledBy as BookingDto['cancelledBy']) ?? null,
    cancelReason: b.cancelReason,
    createdAt: b.createdAt.toISOString(),
    confirmedAt: b.confirmedAt?.toISOString() ?? null,
    cancelledAt: b.cancelledAt?.toISOString() ?? null,
    completedAt: b.completedAt?.toISOString() ?? null,
    ...(viewer === 'guest'
      ? { partner: { name: profile?.businessName ?? 'Host', phone: live ? (profile?.phone ?? null) : null, email: live ? (profile?.email ?? null) : null } }
      : { guest: toUserSummary(b.guest) }),
  };
}

/* ───────────── Gear orders ───────────── */

export const gearOrderInclude = {
  product: { select: { id: true, imageUrls: true, brand: true } },
  buyer: { select: userSummarySelect },
  seller: { select: { partnerProfile: true } },
} satisfies Prisma.GearOrderInclude;

export type GearOrderRow = Prisma.GearOrderGetPayload<{ include: typeof gearOrderInclude }>;

export interface GearOrderDto {
  id: string;
  code: string;
  status: 'placed' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';
  product: { id: string | null; name: string; brand: string | null; image: string | null };
  quantity: number;
  unitPriceMinor: number;
  shippingMinor: number;
  /** Paid in cash on delivery. */
  amountMinor: number;
  currency: string;
  paymentMethod: 'cashOnDelivery';
  delivery: { name: string; phone: string; addressLine: string; city: string; state: string; pincode: string };
  note: string;
  trackingInfo: string;
  cancelledBy: 'buyer' | 'seller' | null;
  cancelReason: string | null;
  createdAt: string;
  confirmedAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  seller?: { name: string; phone: string | null };
  buyer?: UserSummaryDto;
}

export function toGearOrderDto(o: GearOrderRow, viewer: 'buyer' | 'seller'): GearOrderDto {
  const profile = o.seller.partnerProfile;
  return {
    id: o.id,
    code: o.code,
    status: enumToApi(o.status) as GearOrderDto['status'],
    product: { id: o.product?.id ?? null, name: o.productName, brand: o.product?.brand ?? null, image: o.product?.imageUrls[0] ?? null },
    quantity: o.quantity,
    unitPriceMinor: o.unitPriceMinor,
    shippingMinor: o.shippingMinor,
    amountMinor: o.amountMinor,
    currency: o.currency,
    paymentMethod: 'cashOnDelivery',
    delivery: { name: o.deliveryName, phone: o.deliveryPhone, addressLine: o.addressLine, city: o.city, state: o.state, pincode: o.pincode },
    note: o.note,
    trackingInfo: o.trackingInfo,
    cancelledBy: (o.cancelledBy as GearOrderDto['cancelledBy']) ?? null,
    cancelReason: o.cancelReason,
    createdAt: o.createdAt.toISOString(),
    confirmedAt: o.confirmedAt?.toISOString() ?? null,
    shippedAt: o.shippedAt?.toISOString() ?? null,
    deliveredAt: o.deliveredAt?.toISOString() ?? null,
    cancelledAt: o.cancelledAt?.toISOString() ?? null,
    ...(viewer === 'buyer' ? { seller: { name: profile?.businessName ?? 'Seller', phone: o.status !== 'CANCELLED' ? (profile?.phone ?? null) : null } } : { buyer: toUserSummary(o.buyer) }),
  };
}
