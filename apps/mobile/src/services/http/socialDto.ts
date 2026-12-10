/**
 * Shapes of the social API (docs/api/social.md, docs/api/media-ads-admin.md)
 * and their mappers to the app's models. Pure TypeScript so it is unit tested.
 *
 * Counts: the app shows `count + (mine ? 1 : 0)` from the social store, so the
 * mappers take the viewer's own like out of `likeCount` and report the
 * viewer's state through `reportViewer`.
 */
import type { ActivityPreview, Comment, ContentCategory, GroupPreview, Hashtag, Post, PostKind, SponsoredAd, Story, StoryItem, User } from '../../types/models';
import { mapMedia, mapUser, mapUserSummary, type MediaDto, type UserDto, type UserSummaryDto } from './dto';
import { reportViewer } from './viewerState';

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface RelationshipDto {
  following: 'none' | 'pending' | 'accepted';
  followsYou: boolean;
  blocked: boolean;
}

export interface UserWithRelationshipDto extends UserDto {
  relationship?: RelationshipDto;
}

export interface PostDto {
  id: string;
  author: UserSummaryDto;
  kind: PostKind;
  media: MediaDto[];
  caption: string;
  hashtags: string[];
  location?: string | null;
  createdAt: string;
  likeCount: number;
  commentCount: number;
  shareCount: number;
  saveCount?: number;
  viewCount?: number;
  category: ContentCategory;
  visibility?: string;
  communityId?: string;
  activity?: Omit<ActivityPreview, 'simulated'> & { simulated?: boolean };
  group?: GroupPreview;
  recommended?: boolean;
  viewer?: { liked: boolean; saved: boolean };
  audience?: 'public' | 'subscribers';
  locked?: boolean;
  lockedPreview?: { mediaCount: number; mediaTypes: ('image' | 'video')[]; subscription?: { creatorId: string; priceMinor: number; currency: string; period: 'month' } | null };
}

export interface CommentDto {
  id: string;
  postId: string;
  author: UserSummaryDto;
  text: string;
  createdAt: string;
  likeCount: number;
  parentId?: string | null;
  replyCount?: number;
  viewer?: { liked: boolean };
}

export interface StoryItemDto {
  id: string;
  media: MediaDto;
  createdAt: string;
  expiresAt?: string;
  caption?: string | null;
  activity?: PostDto['activity'];
  seen?: boolean;
}

export interface StoryDto {
  id: string;
  user: UserSummaryDto;
  items: StoryItemDto[];
  seen?: boolean;
}

export interface PrivacyZoneDto {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  radiusM: number;
  createdAt: string;
}

export interface CommunityDto {
  id: string;
  slug: string;
  name: string;
  description: string;
  activityType?: string;
  isPrivate: boolean;
  cover?: MediaDto;
  owner: UserSummaryDto;
  memberCount: number;
  createdAt: string;
  viewer: { status: 'none' | 'pending' | 'member'; role?: 'owner' | 'moderator' | 'member' };
}

export interface SponsorDto {
  name: string;
  logoUri?: string;
  website?: string;
}

export interface AdDto {
  id: string;
  placement: 'homeFeed' | 'story';
  sponsored: true;
  /** Always shown next to the ad, e.g. "Sponsored". */
  label: string;
  sponsor: SponsorDto;
  headline: string;
  body?: string;
  media?: MediaDto;
  ctaLabel?: string;
  ctaUrl?: string;
}

export interface SponsoredEventDto {
  id: string;
  kind: 'challenge' | 'ride' | string;
  sponsored: true;
  label: string;
  sponsor: SponsorDto;
  title: string;
  description: string;
  activityType?: string;
  startsAt: string;
  endsAt: string;
  state: string;
  locationName?: string;
  goal?: { type: string; value: number; unit: string };
  cover?: MediaDto;
  participantCount: number;
  me: { joined: boolean; progress: number; completed: boolean };
}

const mapPreview = (a: NonNullable<PostDto['activity']>): ActivityPreview => ({ ...a, routePreview: a.routePreview ?? [], simulated: a.simulated ?? false });

/** Videos show their poster frame; images show the image itself. */
const mapPostMedia = (m: MediaDto) => {
  const media = mapMedia(m);
  return m.type === 'video' ? { ...media, uri: m.thumbnailUri ?? undefined } : media;
};

/**
 * Exclusive-content fields. A locked post never carries a caption or media
 * (the server sends none); anything that slipped through is dropped here too.
 */
export function mapAudience(dto: Pick<PostDto, 'audience' | 'locked' | 'lockedPreview'>): Pick<Post, 'audience' | 'locked' | 'lockedPreview'> {
  if (!dto.locked) return dto.audience === 'subscribers' ? { audience: 'subscribers' } : {};
  const p = dto.lockedPreview;
  return {
    audience: 'subscribers',
    locked: true,
    lockedPreview: { mediaCount: p?.mediaCount ?? 0, mediaTypes: p?.mediaTypes ?? [], subscription: p?.subscription ?? undefined },
  };
}

export function mapPost(dto: PostDto): Post {
  const liked = !!dto.viewer?.liked;
  return {
    id: dto.id,
    author: mapUserSummary(dto.author),
    kind: dto.kind,
    media: dto.locked ? [] : (dto.media ?? []).map(mapPostMedia),
    caption: dto.locked ? '' : (dto.caption ?? ''),
    hashtags: dto.locked ? [] : (dto.hashtags ?? []),
    location: dto.locked ? undefined : (dto.location ?? undefined),
    createdAt: dto.createdAt,
    likeCount: Math.max(0, (dto.likeCount ?? 0) - (liked ? 1 : 0)),
    commentCount: dto.commentCount ?? 0,
    shareCount: dto.shareCount ?? 0,
    category: dto.category ?? 'general',
    activity: dto.activity ? mapPreview(dto.activity) : undefined,
    group: dto.group,
    recommended: dto.recommended || undefined,
    viewCount: dto.viewCount || undefined,
    ...mapAudience(dto),
  };
}

export function mapPosts(dtos: PostDto[]): Post[] {
  reportViewer({ posts: dtos.filter((d) => d.viewer).map((d) => ({ id: d.id, liked: !!d.viewer!.liked, saved: !!d.viewer!.saved })) });
  return dtos.map(mapPost);
}

export function mapComments(dtos: CommentDto[]): Comment[] {
  reportViewer({ comments: dtos.filter((d) => d.viewer).map((d) => ({ id: d.id, liked: !!d.viewer!.liked })) });
  return dtos.map((d) => ({
    id: d.id,
    postId: d.postId,
    author: mapUserSummary(d.author),
    text: d.text,
    createdAt: d.createdAt,
    likeCount: Math.max(0, (d.likeCount ?? 0) - (d.viewer?.liked ? 1 : 0)),
    parentId: d.parentId ?? undefined,
  }));
}

export function mapUsers(dtos: UserWithRelationshipDto[]): User[] {
  reportViewer({
    users: dtos.filter((d) => d.relationship).map((d) => ({ id: d.id, following: d.relationship!.following, blocked: d.relationship!.blocked })),
  });
  return dtos.map(mapUser);
}

const mapStoryItem = (i: StoryItemDto): StoryItem => ({
  id: i.id,
  media: mapPostMedia(i.media),
  createdAt: i.createdAt,
  caption: i.caption ?? undefined,
  activity: i.activity ? mapPreview(i.activity) : undefined,
});

export function mapStories(dtos: StoryDto[]): Story[] {
  const withItems = dtos.filter((s) => (s.items ?? []).length > 0);
  reportViewer({ stories: withItems.map((s) => ({ id: s.id, seen: !!s.seen })) });
  return withItems.map((s) => ({ id: s.id, user: mapUserSummary(s.user), items: s.items.map(mapStoryItem) }));
}

const CATEGORIES: ContentCategory[] = ['motorcycle', 'car', 'cycling', 'running', 'walking', 'hiking', 'general'];
export const mapHashtag = (h: { tag: string; postCount: number; category?: string }): Hashtag => ({
  tag: h.tag,
  postCount: h.postCount ?? 0,
  category: CATEGORIES.includes(h.category as ContentCategory) ? (h.category as ContentCategory) : 'general',
});

export const mapAd = (ad: AdDto): SponsoredAd => ({
  id: ad.id,
  placement: ad.placement,
  label: ad.label || 'Sponsored',
  sponsor: { name: ad.sponsor?.name ?? '', logoUri: ad.sponsor?.logoUri, website: ad.sponsor?.website },
  headline: ad.headline,
  body: ad.body || undefined,
  media: ad.media ? mapPostMedia(ad.media) : undefined,
  ctaLabel: ad.ctaLabel || undefined,
  ctaUrl: ad.ctaUrl || undefined,
});

/** A sponsored story shown between people's stories. Carries the ad so the viewer can label it. */
export function adToStory(ad: SponsoredAd): Story | undefined {
  if (!ad.media?.uri) return undefined;
  return {
    id: `ad_${ad.id}`,
    user: { id: `sponsor_${ad.id}`, username: 'sponsored', name: ad.sponsor.name, avatarSeed: 0, avatarUri: ad.sponsor.logoUri },
    items: [{ id: `ad_item_${ad.id}`, media: ad.media, createdAt: new Date().toISOString(), caption: ad.headline }],
    ad,
  };
}
