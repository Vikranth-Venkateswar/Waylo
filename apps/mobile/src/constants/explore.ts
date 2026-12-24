import type { IconName } from '../components/ui/Icon';
import { BRAND } from './brand';
import type { ExperienceCategory, GearCategory, StayTier, StayType } from '../services/http/explore';

/** The four Explore sections, in the order they are shown. */
export type ExploreSection = 'stays' | 'gear' | 'experiences' | 'communities';

export const EXPLORE_SECTIONS: { key: ExploreSection; title: string; subtitle: string; icon: IconName }[] = [
  { key: 'stays', title: 'Stays', subtitle: 'Hotels, homestays, camps', icon: 'bed-outline' },
  { key: 'gear', title: `${BRAND.name} Gear`, subtitle: 'Riding and travel kit', icon: 'bag-handle-outline' },
  { key: 'experiences', title: 'Experiences', subtitle: 'Treks, tours, adventure', icon: 'trail-sign-outline' },
  { key: 'communities', title: 'Communities', subtitle: 'Clubs, rides and events', icon: 'people-outline' },
];

export const STAY_TYPES: { value: StayType; label: string }[] = [
  { value: 'hotel', label: 'Hotels' },
  { value: 'resort', label: 'Resorts' },
  { value: 'homestay', label: 'Homestays' },
  { value: 'villa', label: 'Villas' },
  { value: 'cottage', label: 'Cottages' },
  { value: 'campsite', label: 'Campsites' },
  { value: 'glamping', label: 'Glamping' },
];

export const stayTypeLabel = (v: StayType): string =>
  ({ hotel: 'Hotel', resort: 'Resort', homestay: 'Homestay', villa: 'Villa', cottage: 'Cottage', campsite: 'Campsite', glamping: 'Glamping' })[v] ?? v;

export const STAY_TIER_LABELS: Record<StayTier, string> = { collection: `${BRAND.name.toUpperCase()} Collection`, select: `${BRAND.name.toUpperCase()} Select` };

export const GEAR_CATEGORIES: { value: GearCategory; label: string }[] = [
  { value: 'helmets', label: 'Helmets' },
  { value: 'jackets', label: 'Jackets' },
  { value: 'gloves', label: 'Gloves' },
  { value: 'boots', label: 'Boots' },
  { value: 'pants', label: 'Riding pants' },
  { value: 'protection', label: 'Protection' },
  { value: 'rain_thermal', label: 'Rain & thermal' },
  { value: 'luggage', label: 'Touring luggage' },
  { value: 'backpacks', label: 'Backpacks' },
  { value: 'camera', label: 'Action camera' },
  { value: 'cycling_outdoor', label: 'Cycling & outdoor' },
  { value: 'accessories', label: 'Travel accessories' },
];

export const gearCategoryLabel = (v: GearCategory): string => GEAR_CATEGORIES.find((c) => c.value === v)?.label ?? v;

export const EXPERIENCE_CATEGORIES: { value: ExperienceCategory; label: string }[] = [
  { value: 'trekking', label: 'Trekking & hiking' },
  { value: 'camping', label: 'Camping & glamping' },
  { value: 'adventure', label: 'Adventure sports' },
  { value: 'tours', label: 'Guided tours' },
  { value: 'nature', label: 'Outdoor & nature' },
  { value: 'water', label: 'Water activities' },
  { value: 'cultural', label: 'Local & cultural' },
];

export const experienceCategoryLabel = (v: ExperienceCategory): string => EXPERIENCE_CATEGORIES.find((c) => c.value === v)?.label ?? v;

/** 90 → "1h 30m", 45 → "45 min", 1440 → "1 day", 2880 → "2 days". */
export function formatMinutes(min: number): string {
  if (min >= 1440 && min % 1440 === 0) return `${min / 1440} day${min === 1440 ? '' : 's'}`;
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}
