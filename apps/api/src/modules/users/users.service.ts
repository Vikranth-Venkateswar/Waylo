import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AccessService } from '../../common/access/access.service.js';
import { encodeCursor, type Page, type PageQuery } from '../../common/http/pagination.js';
import { apiToEnum } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { type ActivityType, Prisma, type Visibility } from '../../generated/prisma/client.js';
import { offsetCursor } from './paging.js';
import { type MeDto, type UserDto, type UserProfileRow, userProfileSelect, UsersReader } from './users.reader.js';
import type { CreateZoneInput, UpdateProfileInput, UpdateSettingsInput, UpdateZoneInput, UserSearchQuery } from './users.schemas.js';

export interface RelationshipDto {
  /** The viewer's follow of this user. */
  following: 'none' | 'pending' | 'accepted';
  /** True when this user follows the viewer (accepted). */
  followsYou: boolean;
  /** True when the viewer has blocked this user. */
  blocked: boolean;
}

export interface UserWithRelationshipDto extends UserDto {
  relationship: RelationshipDto;
}

export interface PrivacyZoneDto {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  radiusM: number;
  createdAt: string;
}

const MAX_ZONES = 10;
const NO_RELATIONSHIP: RelationshipDto = { following: 'none', followsYou: false, blocked: false };

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly reader: UsersReader,
    private readonly events: EventEmitter2,
  ) {}

  /** Route privacy settings changed: the activities module rebuilds the routes other people can see. Awaited so the old routes are gone before we answer. */
  private async privacyChanged(userId: string): Promise<void> {
    await this.events.emitAsync('privacy.changed', { userId });
  }

  /* ───────────── Relationship + DTO mapping (batched, no N+1) ───────────── */

  async relationships(viewerId: string | null, ids: string[]): Promise<Map<string, RelationshipDto>> {
    const out = new Map<string, RelationshipDto>();
    for (const id of ids) out.set(id, { ...NO_RELATIONSHIP });
    if (!viewerId || ids.length === 0) return out;
    const [mine, theirs, blocks] = await Promise.all([
      this.prisma.follow.findMany({ where: { followerId: viewerId, followingId: { in: ids } }, select: { followingId: true, status: true } }),
      this.prisma.follow.findMany({ where: { followerId: { in: ids }, followingId: viewerId, status: 'ACCEPTED' }, select: { followerId: true } }),
      this.prisma.block.findMany({ where: { blockerId: viewerId, blockedId: { in: ids } }, select: { blockedId: true } }),
    ]);
    for (const f of mine) out.get(f.followingId)!.following = f.status === 'ACCEPTED' ? 'accepted' : 'pending';
    for (const f of theirs) out.get(f.followerId)!.followsYou = true;
    for (const b of blocks) out.get(b.blockedId)!.blocked = true;
    return out;
  }

  /** Profiles with the viewer's relationship. Activity totals of private accounts are hidden from non-followers. */
  async toDtos(rows: UserProfileRow[], viewerId: string | null): Promise<UserWithRelationshipDto[]> {
    const [dtos, rels] = await Promise.all([this.reader.toUserDtos(rows, viewerId), this.relationships(viewerId, rows.map((r) => r.id))]);
    return dtos.map((dto, i) => {
      const relationship = rels.get(dto.id) ?? { ...NO_RELATIONSHIP };
      const row = rows[i]!;
      const hidden = row.isPrivate && row.id !== viewerId && relationship.following !== 'accepted';
      return { ...dto, activityTotals: hidden ? [] : dto.activityTotals, relationship };
    });
  }

  /* ───────────── Profiles ───────────── */

  async getById(id: string, viewerId: string | null): Promise<UserWithRelationshipDto> {
    return this.getWhere({ id }, viewerId);
  }

  async getByUsername(username: string, viewerId: string | null): Promise<UserWithRelationshipDto> {
    return this.getWhere({ username }, viewerId);
  }

  private async getWhere(where: Prisma.UserWhereUniqueInput, viewerId: string | null): Promise<UserWithRelationshipDto> {
    const row = await this.prisma.user.findUnique({ where, select: userProfileSelect });
    if (!row || row.status !== 'ACTIVE') throw new NotFoundException('User not found');
    // Someone who blocked the viewer does not exist for the viewer.
    if (viewerId && viewerId !== row.id) {
      const blockedByThem = await this.prisma.block.findUnique({ where: { blockerId_blockedId: { blockerId: row.id, blockedId: viewerId } }, select: { blockerId: true } });
      if (blockedByThem) throw new NotFoundException('User not found');
    }
    return (await this.toDtos([row], viewerId))[0]!;
  }

  /** Loads an active user other code is about to act on; 404 when missing, inactive or hidden by a block. */
  async requireVisibleUser(id: string, viewerId: string | null): Promise<{ id: string; isPrivate: boolean; status: string }> {
    const row = await this.prisma.user.findUnique({ where: { id }, select: { id: true, isPrivate: true, status: true } });
    if (!row || row.status !== 'ACTIVE') throw new NotFoundException('User not found');
    if (viewerId && viewerId !== id) {
      const blockedByThem = await this.prisma.block.findUnique({ where: { blockerId_blockedId: { blockerId: id, blockedId: viewerId } }, select: { blockerId: true } });
      if (blockedByThem) throw new NotFoundException('User not found');
    }
    return row;
  }

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<MeDto> {
    for (const [field, mediaId] of [
      ['avatarMediaId', input.avatarMediaId],
      ['coverMediaId', input.coverMediaId],
    ] as const) {
      if (!mediaId) continue;
      const media = await this.prisma.media.findFirst({
        where: { id: mediaId, ownerId: userId, type: 'IMAGE', status: { in: ['UPLOADED', 'PROCESSING', 'READY'] }, deletedAt: null },
        select: { id: true },
      });
      if (!media) throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'invalid_media', message: `${field} must be one of your uploaded images` });
    }

    const before = await this.prisma.user.findUnique({ where: { id: userId }, select: { isPrivate: true } });
    if (!before) throw new NotFoundException();
    const data: Prisma.UserUncheckedUpdateInput = {
      name: input.name,
      username: input.username,
      bio: input.bio,
      locationText: input.location,
      website: input.website === undefined ? undefined : input.website || null,
      vehicle: input.vehicle === undefined ? undefined : input.vehicle || null,
      interests: input.interests?.map((i) => apiToEnum<ActivityType>(i)),
      isPrivate: input.isPrivate,
      avatarMediaId: input.avatarMediaId,
      coverMediaId: input.coverMediaId,
    };
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.user.update({ where: { id: userId }, data });
        // Going public accepts everyone who was waiting for approval.
        if (before.isPrivate && input.isPrivate === false) {
          const pending = await tx.follow.findMany({ where: { followingId: userId, status: 'PENDING' }, select: { followerId: true } });
          if (pending.length) {
            await tx.follow.updateMany({ where: { followingId: userId, status: 'PENDING' }, data: { status: 'ACCEPTED' } });
            await tx.user.update({ where: { id: userId }, data: { followerCount: { increment: pending.length } } });
            await tx.user.updateMany({ where: { id: { in: pending.map((p) => p.followerId) } }, data: { followingCount: { increment: 1 } } });
          }
        }
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'username_taken', message: 'That username is already taken' });
      }
      throw e;
    }
    return this.requireMe(userId);
  }

  async updateSettings(userId: string, input: UpdateSettingsInput): Promise<MeDto> {
    let notificationPrefs: Prisma.InputJsonValue | undefined;
    if (input.notificationPrefs) {
      const current = await this.prisma.user.findUnique({ where: { id: userId }, select: { notificationPrefs: true } });
      const merged: Record<string, boolean> = { ...((current?.notificationPrefs ?? {}) as Record<string, boolean>) };
      for (const [key, enabled] of Object.entries(input.notificationPrefs)) {
        const dbKey = apiToEnum<string>(key); // stored under the NotificationType enum name
        if (enabled === false) merged[dbKey] = false;
        else delete merged[dbKey]; // a missing key means enabled
      }
      notificationPrefs = merged;
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        defaultActivityVisibility: input.defaultActivityVisibility ? apiToEnum<Visibility>(input.defaultActivityVisibility) : undefined,
        hideRouteEndsM: input.hideRouteEndsM,
        showActivityTotals: input.showActivityTotals,
        allowMessagesFrom: input.allowMessagesFrom,
        notificationPrefs,
        pushPaused: input.pushPaused,
      },
    });
    if (input.hideRouteEndsM !== undefined) await this.privacyChanged(userId);
    return this.requireMe(userId);
  }

  private async requireMe(userId: string): Promise<MeDto> {
    const me = await this.reader.me(userId);
    if (!me) throw new NotFoundException();
    return me;
  }

  /* ───────────── Privacy zones ───────────── */

  private zoneDto(z: { id: string; label: string; lat: number; lng: number; radiusM: number; createdAt: Date }): PrivacyZoneDto {
    return { id: z.id, label: z.label, latitude: z.lat, longitude: z.lng, radiusM: z.radiusM, createdAt: z.createdAt.toISOString() };
  }
  private readonly zoneSelect = { id: true, label: true, lat: true, lng: true, radiusM: true, createdAt: true } as const;

  async listZones(userId: string): Promise<{ items: PrivacyZoneDto[] }> {
    const rows = await this.prisma.privacyZone.findMany({ where: { userId }, orderBy: { createdAt: 'asc' }, select: this.zoneSelect });
    return { items: rows.map((r) => this.zoneDto(r)) };
  }

  async createZone(userId: string, input: CreateZoneInput): Promise<PrivacyZoneDto> {
    if ((await this.prisma.privacyZone.count({ where: { userId } })) >= MAX_ZONES) {
      throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'zone_limit', message: `You can have at most ${MAX_ZONES} privacy zones` });
    }
    const row = await this.prisma.privacyZone.create({
      data: { userId, label: input.label, lat: input.latitude, lng: input.longitude, radiusM: input.radiusM },
      select: this.zoneSelect,
    });
    await this.privacyChanged(userId);
    return this.zoneDto(row);
  }

  async updateZone(userId: string, zoneId: string, input: UpdateZoneInput): Promise<PrivacyZoneDto> {
    const existing = await this.prisma.privacyZone.findFirst({ where: { id: zoneId, userId }, select: { id: true } });
    if (!existing) throw new NotFoundException('Privacy zone not found');
    const row = await this.prisma.privacyZone.update({
      where: { id: zoneId },
      data: { label: input.label, lat: input.latitude, lng: input.longitude, radiusM: input.radiusM },
      select: this.zoneSelect,
    });
    await this.privacyChanged(userId);
    return this.zoneDto(row);
  }

  async deleteZone(userId: string, zoneId: string): Promise<void> {
    const result = await this.prisma.privacyZone.deleteMany({ where: { id: zoneId, userId } });
    if (result.count === 0) throw new NotFoundException('Privacy zone not found');
    await this.privacyChanged(userId);
  }

  /* ───────────── Discovery ───────────── */

  /** People the viewer does not follow yet: shared interests first, then the most followed. */
  async suggested(viewerId: string, page: PageQuery): Promise<Page<UserWithRelationshipDto>> {
    const offset = offsetCursor(page.cursor);
    const [me, blocked, followed] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: viewerId }, select: { interests: true } }),
      this.access.blockedIds(viewerId),
      this.prisma.follow.findMany({ where: { followerId: viewerId }, select: { followingId: true } }),
    ]);
    const exclude = [viewerId, ...blocked, ...followed.map((f) => f.followingId)];
    const base: Prisma.UserWhereInput = { status: 'ACTIVE', id: { notIn: exclude } };
    const interests = me?.interests ?? [];
    const select = userProfileSelect;
    const orderBy: Prisma.UserOrderByWithRelationInput[] = [{ followerCount: 'desc' }, { id: 'asc' }];
    // Two ordered tiers read as one list: users sharing an interest, then everyone else.
    const sharedWhere: Prisma.UserWhereInput = interests.length ? { ...base, interests: { hasSome: interests } } : { ...base, id: { in: [] } };
    const restWhere: Prisma.UserWhereInput = interests.length ? { ...base, NOT: { interests: { hasSome: interests } } } : base;
    const sharedCount = await this.prisma.user.count({ where: sharedWhere });
    const take = page.limit + 1;
    let rows: UserProfileRow[] = [];
    if (offset < sharedCount) rows = await this.prisma.user.findMany({ where: sharedWhere, orderBy, skip: offset, take, select });
    if (rows.length < take) {
      const restSkip = Math.max(0, offset - sharedCount);
      rows = rows.concat(await this.prisma.user.findMany({ where: restWhere, orderBy, skip: restSkip, take: take - rows.length, select }));
    }
    const hasMore = rows.length > page.limit;
    const slice = rows.slice(0, page.limit);
    return { items: await this.toDtos(slice, viewerId), nextCursor: hasMore ? encodeCursor({ o: offset + slice.length }) : null };
  }

  /** Username / name search using the trigram indexes; best matches first. */
  async search(viewerId: string | null, query: UserSearchQuery): Promise<Page<UserWithRelationshipDto>> {
    const offset = offsetCursor(query.cursor);
    const q = query.q.replace(/^@/, '').toLowerCase();
    if (!q) return { items: [], nextCursor: null };
    const blocked = await this.access.blockedIds(viewerId);
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const exclude = blocked.length ? Prisma.sql`AND "id" NOT IN (${Prisma.join(blocked.map((b) => Prisma.sql`${b}::uuid`))})` : Prisma.empty;
    const ids = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT "id"::text AS "id" FROM "users"
      WHERE "status" = 'ACTIVE' AND ("username" ILIKE ${like} OR "name" ILIKE ${like}) ${exclude}
      ORDER BY ("username" = ${q}) DESC, ("username" LIKE ${`${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`}) DESC,
               GREATEST(similarity("username", ${q}), similarity(lower("name"), ${q})) DESC, "followerCount" DESC, "id" ASC
      LIMIT ${query.limit + 1} OFFSET ${offset}`;
    const hasMore = ids.length > query.limit;
    const pageIds = ids.slice(0, query.limit).map((r) => r.id);
    const rows = await this.prisma.user.findMany({ where: { id: { in: pageIds } }, select: userProfileSelect });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const ordered = pageIds.map((id) => byId.get(id)).filter((r): r is UserProfileRow => !!r);
    return { items: await this.toDtos(ordered, viewerId), nextCursor: hasMore ? encodeCursor({ o: offset + pageIds.length }) : null };
  }

  /** Throws 403 `private_account` unless the viewer may see this user's lists and content. */
  async assertCanViewContent(viewerId: string | null, owner: { id: string; isPrivate: boolean; status: string }): Promise<void> {
    if (!(await this.access.canView(viewerId, owner))) {
      throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'private_account', message: 'This account is private' });
    }
  }
}
