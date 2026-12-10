import { type MediaDto, type MediaRow, toMediaDto } from '../../common/dto/shared.js';
import type { StorageService } from './storage.service.js';

/**
 * Object keys under this prefix hold subscribers-only media. The bucket policy
 * and the CDN must NOT serve it (only `u/*` is public); these objects are only
 * ever handed out as short-lived presigned URLs to viewers the API has checked.
 */
export const PRIVATE_PREFIX = 'x/';
export const PUBLIC_PREFIX = 'u/';
/** Long enough to watch a video, short enough that a shared link soon dies. */
export const PROTECTED_URL_TTL_SEC = 30 * 60;

export const isPrivateKey = (key: string | null | undefined): boolean => !!key && key.startsWith(PRIVATE_PREFIX);

/** The same key under the other prefix. */
export function rekey(key: string, toPrivate: boolean): string {
  const from = toPrivate ? PUBLIC_PREFIX : PRIVATE_PREFIX;
  const to = toPrivate ? PRIVATE_PREFIX : PUBLIC_PREFIX;
  return key.startsWith(from) ? to + key.slice(from.length) : key;
}

/** `toMediaDto`, but every URL of a private object is a presigned, expiring one. */
export async function toMediaDtoSigned(storage: StorageService, m: MediaRow): Promise<MediaDto> {
  const dto = toMediaDto(m);
  if (!isPrivateKey(m.storageKey)) return dto;
  const variants = (m.variants ?? {}) as Record<string, string>;
  const best = (m.type === 'IMAGE' ? (variants.lg ?? variants.md) : variants.video720) ?? m.storageKey;
  const thumb = m.thumbnailKey ?? variants.sm;
  const [uri, thumbnailUri] = await Promise.all([storage.presignGet(best, PROTECTED_URL_TTL_SEC), thumb ? storage.presignGet(thumb, PROTECTED_URL_TTL_SEC) : undefined]);
  return { ...dto, uri, thumbnailUri };
}
