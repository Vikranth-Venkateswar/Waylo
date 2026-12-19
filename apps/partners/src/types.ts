/**
 * Response shapes from the API (apps/api/src/modules/marketplace/marketplace.mappers.ts
 * and explore.mappers.ts). Enum values are lowercase snake_case.
 */

export const STAY_TYPES = ['hotel', 'resort', 'homestay', 'villa', 'cottage', 'campsite', 'glamping'] as const;
export const GEAR_CATEGORIES = ['helmets', 'jackets', 'gloves', 'boots', 'pants', 'protection', 'rain_thermal', 'luggage', 'backpacks', 'camera', 'cycling_outdoor', 'accessories'] as const;
export const EXPERIENCE_CATEGORIES = ['trekking', 'camping', 'adventure', 'tours', 'nature', 'water', 'cultural'] as const;

export type StayType = (typeof STAY_TYPES)[number];
export type GearCategory = (typeof GEAR_CATEGORIES)[number];
export type ExperienceCategory = (typeof EXPERIENCE_CATEGORIES)[number];

const LABELS: Record<string, string> = {
  rain_thermal: 'Rain & thermal',
  cycling_outdoor: 'Cycling & outdoor',
};
/** 'rain_thermal' → 'Rain & thermal', 'homestay' → 'Homestay'. */
export const enumLabel = (v: string) => LABELS[v] ?? v.charAt(0).toUpperCase() + v.slice(1).replace(/_/g, ' ');

export interface PartnerProfile {
  businessName: string;
  phone: string;
  email: string;
  city: string;
  about: string;
  createdAt: string;
}

interface Manage {
  published: boolean;
  hidden: boolean;
  hiddenReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OwnStay extends Manage {
  id: string;
  name: string;
  type: StayType;
  city: string;
  region: string;
  locationName: string;
  lat: number | null;
  lng: number | null;
  description: string;
  priceFromMinor: number;
  currency: string;
  amenities: string[];
  images: string[];
  rating: number | null;
  reviewCount: number;
  hostName: string;
  units: number;
  maxGuestsPerUnit: number;
  checkInTime: string;
  checkOutTime: string;
  bookable: boolean;
}

export interface OwnGear extends Manage {
  id: string;
  name: string;
  brand: string;
  category: GearCategory;
  priceMinor: number;
  mrpMinor: number | null;
  currency: string;
  description: string;
  highlights: string[];
  images: string[];
  sellerName: string;
  rating: number | null;
  reviewCount: number;
  stock: number;
  shippingMinor: number;
  purchasable: boolean;
}

export interface ScheduleDay {
  date: string;
  times: string[];
}

export interface OwnExperience extends Manage {
  id: string;
  name: string;
  category: ExperienceCategory;
  city: string;
  region: string;
  locationName: string;
  lat: number | null;
  lng: number | null;
  description: string;
  priceMinor: number;
  currency: string;
  durationMinutes: number;
  images: string[];
  included: string[];
  requirements: string[];
  operator: { name: string; verified: boolean };
  cancellationPolicy: string;
  rating: number | null;
  reviewCount: number;
  schedule: ScheduleDay[];
  capacity: number;
  bookable: boolean;
}

export type ListingKind = 'stays' | 'gear' | 'experiences';
export type AnyListing = OwnStay | OwnGear | OwnExperience;

export interface UserSummary {
  id: string;
  username: string;
  name: string;
  avatarUri?: string;
  isVerified: boolean;
}

export type BookingStatus = 'pendingPayment' | 'confirmed' | 'cancelled' | 'completed' | 'expired';

export interface Booking {
  id: string;
  code: string;
  kind: 'stay' | 'experience';
  status: BookingStatus;
  listing: { id: string | null; name: string; image: string | null; locationName: string | null; city: string | null };
  startDate: string;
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
  guest?: UserSummary;
}

export type GearOrderStatus = 'placed' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';

export interface GearOrder {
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
  buyer?: UserSummary;
}

export interface Summary {
  listings: { stays: number; gear: number; experiences: number };
  upcomingBookings: number;
  bookingsLast30Days: number;
  openOrders: number;
  lowStockProducts: number;
  earnings: { currency: string; pendingMinor: number; availableMinor: number; marketplaceTotalMinor: number };
}

export interface LedgerEntry {
  id: string;
  /** earning, release, refundReversal, chargebackReversal, payoutHold, payoutRelease, payoutPaid, adjustment */
  type: string;
  /** pending, available, paidOut */
  bucket: string;
  source: string;
  amountMinor: number;
  currency: string;
  grossMinor?: number;
  taxMinor?: number;
  commissionMinor?: number;
  commissionPercent?: number;
  description: string;
  availableAt?: string;
  createdAt: string;
}

export interface Earnings {
  balances: { currency: string; pendingMinor: number; availableMinor: number; paidOutMinor: number; marketplaceTotalMinor: number };
  entries: { items: LedgerEntry[]; nextCursor: string | null };
}
