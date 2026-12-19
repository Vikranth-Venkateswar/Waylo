import type { Experience, GearProduct, Stay } from '../../generated/prisma/client.js';
import type { experienceCategories, gearCategories, stayTiers, stayTypes } from './explore.schemas.js';

// Listings a partner owns can be booked (stays, experiences: paid online) or
// ordered (gear: cash on delivery). Waylo's own sample rows never can; the app
// shows "Coming soon" for them.

/** True when a guest can book or order it: a real partner listing, live and not hidden. */
export const isBookable = (row: { isSample: boolean; ownerId: string | null; published: boolean; hiddenAt: Date | null }) =>
  !row.isSample && row.ownerId !== null && row.published && row.hiddenAt === null;

export interface StayDto {
  id: string;
  name: string;
  type: (typeof stayTypes)[number];
  tier: (typeof stayTiers)[number] | null;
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
  isSample: boolean;
  bookable: boolean;
}

export interface GearDto {
  id: string;
  name: string;
  brand: string;
  category: (typeof gearCategories)[number];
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
  shippingMinor: number;
  isSample: boolean;
  purchasable: boolean;
}

export interface ScheduleDay {
  date: string;
  times: string[];
}

export interface ExperienceDto {
  id: string;
  name: string;
  category: (typeof experienceCategories)[number];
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
  isSample: boolean;
  bookable: boolean;
}

/** 'RAIN_THERMAL' → 'rain_thermal'. */
export const enumOut = <T extends string>(value: string): T => value.toLowerCase() as T;
/** 'rain_thermal' → 'RAIN_THERMAL'. */
export const enumIn = <T extends string>(value: string): T => value.toUpperCase() as T;

/** Keeps only well-formed `{ date: 'YYYY-MM-DD', times: ['HH:mm'] }` entries, in date order. */
export function parseSchedule(raw: unknown): ScheduleDay[] {
  if (!Array.isArray(raw)) return [];
  const days: ScheduleDay[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const { date, times } = entry as { date?: unknown; times?: unknown };
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const slots = Array.isArray(times) ? times.filter((t): t is string => typeof t === 'string' && /^\d{2}:\d{2}$/.test(t)).sort() : [];
    days.push({ date, times: slots });
  }
  return days.sort((a, b) => a.date.localeCompare(b.date));
}

export function toStayDto(row: Stay): StayDto {
  return {
    id: row.id,
    name: row.name,
    type: enumOut(row.type),
    tier: row.tier ? enumOut(row.tier) : null,
    city: row.city,
    region: row.region,
    locationName: row.locationName,
    lat: row.lat,
    lng: row.lng,
    description: row.description,
    priceFromMinor: row.priceFromMinor,
    currency: row.currency,
    amenities: row.amenities,
    images: row.imageUrls,
    rating: row.rating,
    reviewCount: row.reviewCount,
    hostName: row.hostName,
    units: row.units,
    maxGuestsPerUnit: row.maxGuestsPerUnit,
    checkInTime: row.checkInTime,
    checkOutTime: row.checkOutTime,
    isSample: row.isSample,
    bookable: isBookable(row),
  };
}

export function toGearDto(row: GearProduct): GearDto {
  return {
    id: row.id,
    name: row.name,
    brand: row.brand,
    category: enumOut(row.category),
    priceMinor: row.priceMinor,
    mrpMinor: row.mrpMinor !== null && row.mrpMinor > row.priceMinor ? row.mrpMinor : null,
    currency: row.currency,
    description: row.description,
    highlights: row.highlights,
    images: row.imageUrls,
    sellerName: row.sellerName,
    isWayloBrand: row.isWayloBrand,
    rating: row.rating,
    reviewCount: row.reviewCount,
    stock: row.stock,
    shippingMinor: row.shippingMinor,
    isSample: row.isSample,
    purchasable: isBookable(row) && row.stock > 0,
  };
}

export function toExperienceDto(row: Experience): ExperienceDto {
  return {
    id: row.id,
    name: row.name,
    category: enumOut(row.category),
    city: row.city,
    region: row.region,
    locationName: row.locationName,
    lat: row.lat,
    lng: row.lng,
    description: row.description,
    priceMinor: row.priceMinor,
    currency: row.currency,
    durationMinutes: row.durationMinutes,
    images: row.imageUrls,
    included: row.included,
    requirements: row.requirements,
    operator: { name: row.operatorName, verified: row.operatorVerified },
    cancellationPolicy: row.cancellationPolicy,
    rating: row.rating,
    reviewCount: row.reviewCount,
    schedule: parseSchedule(row.schedule),
    capacity: row.capacity,
    isSample: row.isSample,
    bookable: isBookable(row),
  };
}
