/**
 * Shapes returned by the API (see docs/api/*.md) and the mappers that turn
 * them into the app's models. Mappers are tolerant: optional fields the server
 * omits get neutral defaults, never invented values.
 */
import type { ActivityTotal, ActivityType, Media, User, UserSummary, Visibility } from '../../types/models';

export interface MediaDto {
  id: string;
  type: 'image' | 'video';
  uri?: string;
  thumbnailUri?: string;
  durationSec?: number;
  aspect?: number;
  status?: string;
}

export interface UserSummaryDto {
  id: string;
  username: string;
  name: string;
  avatarSeed?: number;
  avatarUri?: string | null;
  isVerified?: boolean;
}

export interface UserDto extends UserSummaryDto {
  bio?: string | null;
  location?: string | null;
  cover?: MediaDto | null;
  isCreator?: boolean;
  isPrivate?: boolean;
  followers?: number;
  following?: number;
  postCount?: number;
  interests?: ActivityType[];
  activityTotals?: ActivityTotal[];
  joinedAt?: string;
  website?: string | null;
  vehicle?: string | null;
}

export interface MeSettingsDto {
  defaultActivityVisibility?: Visibility;
  hideRouteEndsM?: number;
  showActivityTotals?: boolean;
  allowMessagesFrom?: string;
  notificationPrefs?: Record<string, boolean>;
  pushPaused?: boolean;
}

export interface MeDto extends UserDto {
  email: string;
  emailVerified: boolean;
  phone?: string | null;
  role?: string;
  settings?: MeSettingsDto;
}

export interface TokensDto {
  accessToken: string;
  refreshToken: string;
  expiresIn?: number;
}

export interface AuthResultDto {
  user: MeDto;
  tokens: TokensDto;
}

/** Stable small number from an id, for the generated avatar / cover when the server sends none. */
export function seedFrom(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % 1000;
}

export function mapMedia(dto: MediaDto): Media {
  // A video's uri is the video itself; its poster frame is shown until it plays.
  if (dto.type === 'video') return { id: dto.id, type: 'video', uri: dto.uri, posterUri: dto.thumbnailUri, durationSec: dto.durationSec, aspect: dto.aspect };
  return { id: dto.id, type: dto.type, uri: dto.uri ?? dto.thumbnailUri, durationSec: dto.durationSec, aspect: dto.aspect };
}

export function mapUserSummary(dto: UserSummaryDto): UserSummary {
  return {
    id: dto.id,
    username: dto.username,
    name: dto.name,
    avatarSeed: dto.avatarSeed ?? seedFrom(dto.id),
    avatarUri: dto.avatarUri ?? undefined,
    isVerified: dto.isVerified ?? false,
  };
}

export function mapUser(dto: UserDto): User {
  return {
    ...mapUserSummary(dto),
    bio: dto.bio ?? '',
    location: dto.location ?? '',
    // No cover uploaded yet: the profile header falls back to a neutral generated backdrop.
    cover: dto.cover?.uri ? mapMedia(dto.cover) : { id: `cover_${dto.id}`, type: 'image', scene: 'mountainRoad', seed: seedFrom(dto.id), aspect: 16 / 9 },
    isCreator: dto.isCreator ?? false,
    isPrivate: dto.isPrivate ?? false,
    followers: dto.followers ?? 0,
    following: dto.following ?? 0,
    postCount: dto.postCount ?? 0,
    interests: dto.interests ?? [],
    activityTotals: dto.activityTotals ?? [],
    joinedAt: dto.joinedAt ?? new Date(0).toISOString(),
    website: dto.website ?? undefined,
    vehicle: dto.vehicle ?? undefined,  };
}

/** Account facts that are not part of the public profile. */
export interface Account {
  email: string;
  emailVerified: boolean;
  phone?: string;
  role: string;
  settings: MeSettingsDto;
}

export function mapAccount(dto: MeDto): Account {
  return { email: dto.email, emailVerified: !!dto.emailVerified, phone: dto.phone ?? undefined, role: dto.role ?? 'user', settings: dto.settings ?? {} };
}
