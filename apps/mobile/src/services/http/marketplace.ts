/**
 * Booking stays and experiences, and ordering gear (apps/api/src/modules/marketplace).
 *
 *  - Availability: GET /explore/stays/:id/availability, GET /explore/experiences/:id/slots
 *  - Bookings: POST /bookings (Idempotency-Key) → { booking, payment }. 201 is a HOLD,
 *    not a booking: it is confirmed only when the server confirms the payment.
 *  - Gear orders: POST /gear-orders (Idempotency-Key), cash on delivery, no payment step.
 *
 * Only the guest / buyer side lives here; partners use their own website.
 */
import { http } from './index';
import type { BookingStatus, GearOrderStatus } from '../../utils/booking';

const enc = encodeURIComponent;

export interface PageDto<T> {
  items: T[];
  nextCursor: string | null;
}

export interface StayAvailabilityDto {
  checkIn: string;
  checkOut: string;
  nights: number;
  roomsLeft: number;
  totalRooms: number;
  maxGuestsPerRoom: number;
  pricePerNightMinor: number;
  currency: string;
}

export interface ExperienceSlotsDto {
  capacity: number;
  priceMinor: number;
  currency: string;
  slots: { date: string; time: string; seatsLeft: number }[];
}

export interface BookingDto {
  id: string;
  code: string;
  kind: 'stay' | 'experience';
  status: BookingStatus;
  listing: { id: string | null; name: string; image: string | null; locationName: string | null; city: string | null };
  /** Stay: check-in. Experience: the day. */
  startDate: string;
  /** Stay: check-out. */
  endDate: string | null;
  startTime: string | null;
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
  holdExpiresAt: string | null;
  freeCancellation: boolean;
  cancelledBy: 'guest' | 'partner' | 'system' | null;
  cancelReason: string | null;
  createdAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  completedAt: string | null;
  /** Contact details only once confirmed. */
  partner?: { name: string; phone: string | null; email: string | null };
}

export interface BookingPaymentDto {
  orderId: string;
  amountMinor: number;
  currency: string;
  provider?: string;
  /** True with the server's development (mock) provider: no money moves. */
  testMode: boolean;
  checkout: Record<string, unknown>;
}

export interface CreatedBookingDto {
  booking: BookingDto;
  payment: BookingPaymentDto;
}

export interface GearOrderDto {
  id: string;
  code: string;
  status: GearOrderStatus;
  product: { id: string | null; name: string; brand: string | null; image: string | null };
  quantity: number;
  unitPriceMinor: number;
  shippingMinor: number;
  amountMinor: number;
  currency: string;
  paymentMethod: 'cashOnDelivery';
  delivery: DeliveryAddress;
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
}

export interface DeliveryAddress {
  name: string;
  phone: string;
  addressLine: string;
  city: string;
  state: string;
  pincode: string;
}

interface Contact {
  contactName: string;
  contactPhone: string;
  note?: string;
}

export type CreateBookingInput =
  | ({ kind: 'stay'; listingId: string; checkIn: string; checkOut: string; rooms: number; guests: number } & Contact)
  | ({ kind: 'experience'; listingId: string; date: string; time: string; people: number } & Contact);

export interface CreateGearOrderInput {
  productId: string;
  quantity: number;
  delivery: DeliveryAddress;
  note?: string;
}

const withKey = (key: string) => ({ headers: { 'Idempotency-Key': key } });

/** Trims the free-text fields the way the server will, so a retry sends the same body. */
export function bookingBody(input: CreateBookingInput): CreateBookingInput {
  return { ...input, contactName: input.contactName.trim(), contactPhone: input.contactPhone.trim(), note: (input.note ?? '').trim() };
}

export function gearOrderBody(input: CreateGearOrderInput): CreateGearOrderInput {
  const d = input.delivery;
  return {
    ...input,
    delivery: { name: d.name.trim(), phone: d.phone.trim(), addressLine: d.addressLine.trim(), city: d.city.trim(), state: d.state.trim(), pincode: d.pincode.trim() },
    note: (input.note ?? '').trim(),
  };
}

export const marketplaceApi = {
  stayAvailability: (stayId: string, checkIn: string, checkOut: string) =>
    http.get<StayAvailabilityDto>(`/explore/stays/${enc(stayId)}/availability`, { query: { checkIn, checkOut } }),
  experienceSlots: (experienceId: string) => http.get<ExperienceSlotsDto>(`/explore/experiences/${enc(experienceId)}/slots`),

  /** Holds the rooms or seats and opens a payment. Reuse `idempotencyKey` when retrying the same attempt. */
  createBooking: (input: CreateBookingInput, idempotencyKey: string) => http.post<CreatedBookingDto>('/bookings', bookingBody(input), withKey(idempotencyKey)),
  myBookings: (query: { when?: 'upcoming' | 'past'; cursor?: string | null; limit?: number } = {}) => http.get<PageDto<BookingDto>>('/bookings/mine', { query }),
  booking: (id: string) => http.get<BookingDto>(`/bookings/${enc(id)}`),
  cancelBooking: (id: string, reason?: string) => http.post<BookingDto>(`/bookings/${enc(id)}/cancel`, reason ? { reason } : {}),

  placeGearOrder: (input: CreateGearOrderInput, idempotencyKey: string) => http.post<GearOrderDto>('/gear-orders', gearOrderBody(input), withKey(idempotencyKey)),
  myGearOrders: (query: { cursor?: string | null; limit?: number } = {}) => http.get<PageDto<GearOrderDto>>('/gear-orders/mine', { query }),
  gearOrder: (id: string) => http.get<GearOrderDto>(`/gear-orders/${enc(id)}`),
  cancelGearOrder: (id: string, reason?: string) => http.post<GearOrderDto>(`/gear-orders/${enc(id)}/cancel`, reason ? { reason } : {}),
};
