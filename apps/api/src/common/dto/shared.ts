import { env } from '../../config/env.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { BUNNY_VARIANT, bunnyPlayback } from '../../modules/media/bunny-stream.service.js';

/* ───────────── Media ───────────── */

/** Public URL of an object in the media bucket (CDN when configured). */
export function mediaUrl(key: string): string {
  const safe = key.split('/').map(encodeURIComponent).join('/');
  if (env.MEDIA_CDN_URL) return `${env.MEDIA_CDN_URL.replace(/\/$/, '')}/${safe}`;
  if (env.S3_ENDPOINT) return `${env.S3_ENDPOINT.replace(/\/$/, '')}/${env.S3_BUCKET}/${safe}`;
  return `https://${env.S3_BUCKET}.s3.${env.S3_REGION}.amazonaws.com/${safe}`;
}

export const mediaSelect = {
  id: true,
  type: true,
  status: true,
  storageKey: true,
  thumbnailKey: true,
  variants: true,
  width: true,
  height: true,
  durationSec: true,
} satisfies Prisma.MediaSelect;
export type MediaRow = Prisma.MediaGetPayload<{ select: typeof mediaSelect }>;

/** Matches the mobile app's `Media` model. */
export interface MediaDto {
  id: string;
  type: 'image' | 'video';
  uri: string;
  /** Smaller 480p rendition of a video, for mobile data. Absent for images and older videos. */
  uriLow?: string;
  thumbnailUri?: string;
  durationSec?: number;
  /** width / height */
  aspect?: number;
  status: string;
}

export function toMediaDto(m: MediaRow): MediaDto {
  const variants = (m.variants ?? {}) as Record<string, string>;
  // Hosted on Bunny Stream once its encode finished: adaptive HLS from Bunny's CDN.
  const bunny = m.type === 'VIDEO' && m.status === 'READY' && variants[BUNNY_VARIANT] ? bunnyPlayback(variants[BUNNY_VARIANT]) : null;
  if (bunny) {
    return { id: m.id, type: 'video', uri: bunny.hls, thumbnailUri: bunny.thumbnail, durationSec: m.durationSec ?? undefined, aspect: m.width && m.height ? m.width / m.height : undefined, status: 'ready' };
  }
  // Prefer a processed rendition when it exists; fall back to the original upload.
  const best = m.type === 'IMAGE' ? (variants.lg ?? variants.md) : variants.video720;
  return {
    id: m.id,
    type: m.type === 'IMAGE' ? 'image' : 'video',
    uri: mediaUrl(best ?? m.storageKey),
    uriLow: m.type === 'VIDEO' && variants.video480 ? mediaUrl(variants.video480) : undefined,
    thumbnailUri: m.thumbnailKey ? mediaUrl(m.thumbnailKey) : variants.sm ? mediaUrl(variants.sm) : undefined,
    durationSec: m.durationSec ?? undefined,
    aspect: m.width && m.height ? m.width / m.height : undefined,
    status: m.status.toLowerCase(),
  };
}

/* ───────────── Users ───────────── */

export const userSummarySelect = {
  id: true,
  username: true,
  name: true,
  isVerified: true,
  avatar: { select: mediaSelect },
} satisfies Prisma.UserSelect;
export type UserSummaryRow = Prisma.UserGetPayload<{ select: typeof userSummarySelect }>;

/** Matches the mobile app's `UserSummary` model. */
export interface UserSummaryDto {
  id: string;
  username: string;
  name: string;
  /** Stable number derived from the id; the app uses it for the gradient avatar fallback. */
  avatarSeed: number;
  avatarUri?: string;
  isVerified: boolean;
}

export function seedFromId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % 1000;
}

export function toUserSummary(u: UserSummaryRow): UserSummaryDto {
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    avatarSeed: seedFromId(u.id),
    avatarUri: u.avatar && u.avatar.status !== 'DELETED' ? toMediaDto(u.avatar).uri : undefined,
    isVerified: u.isVerified,
  };
}
