import { http } from './index';

/**
 * Explore marketplace: stays, WAYLO Gear and experiences (docs/api/explore.md).
 *
 * Partners list real stays, gear and experiences from their website; the
 * server also holds sample listings marked `isSample`, which are never
 * `bookable` / `purchasable` (the app shows "Coming soon" for them). Booking
 * and ordering go through `marketplace.ts`.
 */

export type StayType = 'hotel' | 'resort' | 'homestay' | 'villa' | 'cottage' | 'campsite' | 'glamping';
export type StayTier = 'collection' | 'select';
export type GearCategory =
  | 'helmets'
  | 'jackets'
  | 'gloves'
  | 'boots'
  | 'pants'
  | 'protection'
  | 'rain_thermal'
  | 'luggage'
  | 'backpacks'
  | 'camera'
  | 'cycling_outdoor'
  | 'accessories';
export type ExperienceCategory = 'trekking' | 'camping' | 'adventure' | 'tours' | 'nature' | 'water' | 'cultural';

export interface StayDto {
  id: string;
  name: string;
  type: StayType;
  tier: StayTier | null;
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
  /** Rooms (or units) the property has. */
  units: number;
  maxGuestsPerUnit: number;
  /** 'HH:mm', Indian time. */
  checkInTime: string;
  checkOutTime: string;
  isSample: boolean;
  bookable: boolean;
}

export interface GearDto {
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
  isWayloBrand: boolean;
  rating: number | null;
  reviewCount: number;
  stock: number;
  /** Delivery charge per order. */
  shippingMinor: number;
  isSample: boolean;
  purchasable: boolean;
}

export interface ExperienceDto {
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
  schedule: { date: string; times: string[] }[];
  /** Seats in each time slot. */
  capacity: number;
  isSample: boolean;
  bookable: boolean;
}

export interface ListingPage<T> {
  items: T[];
  nextCursor: string | null;
}

type ListQuery = { q?: string; cursor?: string; limit?: number };
const enc = encodeURIComponent;

export const exploreApi = {
  stays: (q: ListQuery & { type?: StayType } = {}) => http.get<ListingPage<StayDto>>('/explore/stays', { query: q }),
  stay: (id: string) => http.get<StayDto>(`/explore/stays/${enc(id)}`),
  gear: (q: ListQuery & { category?: GearCategory } = {}) => http.get<ListingPage<GearDto>>('/explore/gear', { query: q }),
  gearItem: (id: string) => http.get<GearDto>(`/explore/gear/${enc(id)}`),
  experiences: (q: ListQuery & { category?: ExperienceCategory } = {}) => http.get<ListingPage<ExperienceDto>>('/explore/experiences', { query: q }),
  experience: (id: string) => http.get<ExperienceDto>(`/explore/experiences/${enc(id)}`),
};
