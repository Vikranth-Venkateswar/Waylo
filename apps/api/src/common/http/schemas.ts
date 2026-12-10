import { z } from 'zod';

/** Route parameter that must be a UUID: `@Param('id', { schema: uuidSchema }) id: string`. */
export const uuidSchema = z.uuid();

export const latSchema = z.number().min(-90).max(90);
export const lngSchema = z.number().min(-180).max(180);
export const latLngSchema = z.object({ latitude: latSchema, longitude: lngSchema });

export const activityTypeSchema = z.enum(['motorcycle', 'car', 'cycling', 'running', 'walking', 'hiking']);
export const visibilitySchema = z.enum(['public', 'followers', 'private']);
export const contentCategorySchema = z.enum(['motorcycle', 'car', 'cycling', 'running', 'walking', 'hiking', 'general']);

/** DB enums are UPPER_SNAKE; the API speaks camelCase strings ("groupUpdate"). */
export function enumToApi<T extends string>(value: T): string {
  return value.toLowerCase().replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
}

export function apiToEnum<T extends string>(value: string): T {
  return value.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase() as T;
}
