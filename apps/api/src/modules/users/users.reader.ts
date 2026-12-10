import { Injectable } from '@nestjs/common';
import { type MediaDto, mediaSelect, toMediaDto, toUserSummary, type UserSummaryDto, userSummarySelect } from '../../common/dto/shared.js';
import { enumToApi } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';

export const userProfileSelect = {
  ...userSummarySelect,
  bio: true,
  locationText: true,
  website: true,
  vehicle: true,
  isPrivate: true,
  isCreator: true,
  followerCount: true,
  followingCount: true,
  postCount: true,
  interests: true,
  showActivityTotals: true,
  status: true,
  createdAt: true,
  cover: { select: mediaSelect },
} satisfies Prisma.UserSelect;
export type UserProfileRow = Prisma.UserGetPayload<{ select: typeof userProfileSelect }>;

export interface ActivityTotalDto {
  type: string;
  count: number;
  distanceKm: number;
}

/** Matches the mobile app's `User` model. */
export interface UserDto extends UserSummaryDto {
  bio: string;
  location: string;
  cover?: MediaDto;
  isCreator: boolean;
  isPrivate: boolean;
  followers: number;
  following: number;
  postCount: number;
  interests: string[];
  activityTotals: ActivityTotalDto[];
  joinedAt: string;
  website?: string;
  vehicle?: string;
  /** Set while the user is broadcasting live. */
  liveSessionId?: string;
  /** Present when the creator offers subscriptions: the monthly price. The viewer's own status comes from GET /users/:id/subscription-plan. */
  subscription?: { priceMinor: number; currency: string };
}

type ProfileExtras = Pick<UserDto, 'liveSessionId' | 'subscription'>;

/** The signed-in user's own profile: the public profile plus account details. */
export interface MeDto extends UserDto {
  email: string;
  emailVerified: boolean;
  phone?: string;
  role: string;
  settings: {
    defaultActivityVisibility: string;
    hideRouteEndsM: number;
    showActivityTotals: boolean;
    allowMessagesFrom: string;
    notificationPrefs: Record<string, boolean>;
    pushPaused: boolean;
  };
}

/** Read-side helper other modules use to turn user rows into API profiles. */
@Injectable()
export class UsersReader {
  constructor(private readonly prisma: PrismaService) {}

  /** Completed, non-deleted activity totals per type for the given users. */
  async activityTotals(userIds: string[]): Promise<Map<string, ActivityTotalDto[]>> {
    const out = new Map<string, ActivityTotalDto[]>();
    if (userIds.length === 0) return out;
    const rows = await this.prisma.activity.groupBy({
      by: ['userId', 'type'],
      where: { userId: { in: userIds }, status: 'COMPLETED', deletedAt: null },
      _count: { _all: true },
      _sum: { distanceM: true },
    });
    for (const r of rows) {
      const list = out.get(r.userId) ?? [];
      list.push({ type: enumToApi(r.type), count: r._count._all, distanceKm: Math.round(((r._sum.distanceM ?? 0) / 1000) * 10) / 10 });
      out.set(r.userId, list);
    }
    return out;
  }

  /**
   * Monetisation facts shown on a profile, for many users in two queries:
   * live now and subscriptions offered.
   */
  async profileExtras(userIds: string[]): Promise<Map<string, ProfileExtras>> {
    const out = new Map<string, ProfileExtras>();
    if (userIds.length === 0) return out;
    const of = (id: string) => out.get(id) ?? out.set(id, {}).get(id)!;
    const [live, plans] = await Promise.all([
      this.prisma.liveSession.findMany({ where: { hostId: { in: userIds }, status: { in: ['LIVE', 'INTERRUPTED'] } }, select: { id: true, hostId: true } }),
      this.prisma.subscriptionPlan.findMany({
        where: { creatorId: { in: userIds }, enabled: true, creator: { creatorProfile: { eligibility: 'APPROVED' } } },
        select: { creatorId: true, priceMinor: true, currency: true },
      }),
    ]);
    for (const l of live) of(l.hostId).liveSessionId = l.id;
    for (const p of plans) of(p.creatorId).subscription = { priceMinor: p.priceMinor, currency: p.currency };
    return out;
  }

  toUserDto(row: UserProfileRow, totals: ActivityTotalDto[] | undefined, includeTotals: boolean): UserDto {
    return {
      ...toUserSummary(row),
      bio: row.bio,
      location: row.locationText,
      cover: row.cover && row.cover.status !== 'DELETED' ? toMediaDto(row.cover) : undefined,
      isCreator: row.isCreator,
      isPrivate: row.isPrivate,
      followers: row.followerCount,
      following: row.followingCount,
      postCount: row.postCount,
      interests: row.interests.map(enumToApi),
      activityTotals: includeTotals ? (totals ?? []).sort((a, b) => b.distanceKm - a.distanceKm) : [],
      joinedAt: row.createdAt.toISOString(),
      website: row.website ?? undefined,
      vehicle: row.vehicle ?? undefined,
    };
  }

  /** Maps many rows with one query for the totals (no N+1). `viewerId` sees their own hidden totals. */
  async toUserDtos(rows: UserProfileRow[], viewerId: string | null): Promise<UserDto[]> {
    const [totals, extras] = await Promise.all([
      this.activityTotals(rows.filter((r) => r.showActivityTotals || r.id === viewerId).map((r) => r.id)),
      this.profileExtras(rows.map((r) => r.id)),
    ]);
    return rows.map((r) => ({ ...this.toUserDto(r, totals.get(r.id), r.showActivityTotals || r.id === viewerId), ...extras.get(r.id) }));
  }

  async me(userId: string): Promise<MeDto | null> {
    const row = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        ...userProfileSelect,
        email: true,
        emailVerifiedAt: true,
        phone: true,
        role: true,
        defaultActivityVisibility: true,
        hideRouteEndsM: true,
        allowMessagesFrom: true,
        notificationPrefs: true,
        pushPaused: true,
      },
    });
    if (!row) return null;
    const [totals, extras] = await Promise.all([this.activityTotals([userId]), this.profileExtras([userId])]);
    return {
      ...this.toUserDto(row, totals.get(userId), true),
      ...extras.get(userId),
      email: row.email,
      emailVerified: row.emailVerifiedAt !== null,
      phone: row.phone ?? undefined,
      role: enumToApi(row.role),
      settings: {
        defaultActivityVisibility: enumToApi(row.defaultActivityVisibility),
        hideRouteEndsM: row.hideRouteEndsM,
        showActivityTotals: row.showActivityTotals,
        allowMessagesFrom: row.allowMessagesFrom,
        // Stored under NotificationType enum names; the API speaks camelCase ("followRequest").
        notificationPrefs: Object.fromEntries(Object.entries((row.notificationPrefs ?? {}) as Record<string, boolean>).map(([k, v]) => [enumToApi(k), v])),
        pushPaused: row.pushPaused,
      },
    };
  }
}
