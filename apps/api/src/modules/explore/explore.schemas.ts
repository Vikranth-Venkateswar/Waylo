import { z } from 'zod';
import { pageQuerySchema } from '../../common/http/pagination.js';

// Enum values travel as lowercase snake_case: 'glamping', 'rain_thermal', 'collection'.
export const stayTypes = ['hotel', 'resort', 'homestay', 'villa', 'cottage', 'campsite', 'glamping'] as const;
export const stayTiers = ['collection', 'select'] as const;
export const gearCategories = [
  'helmets',
  'jackets',
  'gloves',
  'boots',
  'pants',
  'protection',
  'rain_thermal',
  'luggage',
  'backpacks',
  'camera',
  'cycling_outdoor',
  'accessories',
] as const;
export const experienceCategories = ['trekking', 'camping', 'adventure', 'tours', 'nature', 'water', 'cultural'] as const;

const searchSchema = z.string().trim().max(60).optional();

export const stayListQuerySchema = pageQuerySchema.extend({ type: z.enum(stayTypes).optional(), q: searchSchema });
export type StayListQuery = z.infer<typeof stayListQuerySchema>;

export const gearListQuerySchema = pageQuerySchema.extend({ category: z.enum(gearCategories).optional(), q: searchSchema });
export type GearListQuery = z.infer<typeof gearListQuerySchema>;

export const experienceListQuerySchema = pageQuerySchema.extend({ category: z.enum(experienceCategories).optional(), q: searchSchema });
export type ExperienceListQuery = z.infer<typeof experienceListQuerySchema>;
