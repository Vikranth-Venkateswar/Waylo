import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AccessService } from '../../common/access/access.service.js';
import { mediaSelect, type MediaDto, toMediaDto, toUserSummary, type UserSummaryDto, userSummarySelect } from '../../common/dto/shared.js';
import type { Page, PageQuery } from '../../common/http/pagination.js';
import { apiToEnum, enumToApi, uuidSchema } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { type ActivityType, type CommunityRole, Prisma } from '../../generated/prisma/client.js';
import { type PostDto, PostsReader } from '../social/posts.reader.js';
import { offsetCursor, slicePage, timeIdCursor } from '../users/paging.js';
import { encodeCursor } from '../../common/http/pagination.js';
import type { CommunityListQuery, CreateCommunityInput, UpdateCommunityInput } from './communities.schemas.js';

const communitySelect = {
  id: true,
  slug: true,
  name: true,
  description: true,
  activityType: true,
  isPrivate: true,
  memberCount: true,
  createdAt: true,
  ownerId: true,
  owner: { select: userSummarySelect },
  cover: { select: mediaSelect },
} satisfies Prisma.CommunitySelect;
type CommunityRow = Prisma.CommunityGetPayload<{ select: typeof communitySelect }>;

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

export interface CommunityMemberDto {
  user: UserSummaryDto;
  role: 'owner' | 'moderator' | 'member';
  joinedAt: string;
}

function slugify(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50);
  return base || 'community';
}

@Injectable()
export class CommunitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly posts: PostsReader,
  ) {}

  private async toDtos(rows: CommunityRow[], viewerId: string): Promise<CommunityDto[]> {
    if (rows.length === 0) return [];
    const memberships = await this.prisma.communityMember.findMany({
      where: { userId: viewerId, communityId: { in: rows.map((r) => r.id) } },
      select: { communityId: true, role: true, approved: true },
    });
    const byId = new Map(memberships.map((m) => [m.communityId, m]));
    return rows.map((r) => {
      const m = byId.get(r.id);
      return {
        id: r.id,
        slug: r.slug,
        name: r.name,
        description: r.description,
        activityType: r.activityType ? enumToApi(r.activityType) : undefined,
        isPrivate: r.isPrivate,
        cover: r.cover ? toMediaDto(r.cover) : undefined,
        owner: toUserSummary(r.owner),
        memberCount: r.memberCount,
        createdAt: r.createdAt.toISOString(),
        viewer: m
          ? m.approved
            ? { status: 'member', role: enumToApi(m.role) as 'owner' | 'moderator' | 'member' }
            : { status: 'pending' }
          : { status: 'none' },
      };
    });
  }

  /** Resolves an id or slug to a live community, or 404. Communities owned by someone who blocked the viewer (or vice versa) are hidden. */
  private async resolve(ref: string, viewerId: string): Promise<CommunityRow> {
    const isId = uuidSchema.safeParse(ref).success;
    const row = await this.prisma.community.findFirst({
      where: { ...(isId ? { id: ref } : { slug: ref.toLowerCase() }), removedAt: null },
      select: communitySelect,
    });
    if (!row || (row.ownerId !== viewerId && (await this.access.isBlockedEitherWay(viewerId, row.ownerId)))) {
      throw new NotFoundException('Community not found');
    }
    return row;
  }

  private membership(communityId: string, userId: string) {
    return this.prisma.communityMember.findUnique({ where: { communityId_userId: { communityId, userId } }, select: { role: true, approved: true } });
  }

  /** The viewer's approved role, or 403. */
  private async requireRole(communityId: string, userId: string, allowed: CommunityRole[]): Promise<CommunityRole> {
    const m = await this.membership(communityId, userId);
    if (!m?.approved || !allowed.includes(m.role)) throw new ForbiddenException('You do not have permission to do this in this community');
    return m.role;
  }

  private async assertCover(ownerId: string, mediaId: string | null | undefined): Promise<void> {
    if (!mediaId) return;
    const media = await this.prisma.media.findFirst({ where: { id: mediaId, ownerId, type: 'IMAGE', status: 'READY' }, select: { id: true } });
    if (!media) throw new BadRequestException({ message: 'Cover must be one of your own uploaded images', code: 'invalid_media' });
  }

  async create(userId: string, input: CreateCommunityInput): Promise<CommunityDto> {
    await this.assertCover(userId, input.coverMediaId);
    const base = slugify(input.name);
    for (let attempt = 0; attempt < 5; attempt++) {
      const slug = attempt === 0 ? base : `${base}-${Math.random().toString(36).slice(2, 6)}`;
      try {
        const row = await this.prisma.community.create({
          data: {
            slug,
            name: input.name,
            description: input.description,
            activityType: input.activityType ? apiToEnum<ActivityType>(input.activityType) : null,
            isPrivate: input.isPrivate,
            coverMediaId: input.coverMediaId ?? null,
            ownerId: userId,
            memberCount: 1,
            members: { create: { userId, role: 'OWNER', approved: true } },
          },
          select: communitySelect,
        });
        return (await this.toDtos([row], userId))[0]!;
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue;
        throw e;
      }
    }
    throw new ConflictException({ message: 'Could not create a unique address for this community, try another name', code: 'slug_taken' });
  }

  async get(ref: string, viewerId: string): Promise<CommunityDto> {
    return (await this.toDtos([await this.resolve(ref, viewerId)], viewerId))[0]!;
  }

  /** Discover / search: largest first. Private communities are listed (name and description only are exposed); their posts and members are not. */
  async list(viewerId: string, query: CommunityListQuery): Promise<Page<CommunityDto>> {
    const offset = offsetCursor(query.cursor);
    const blocked = await this.access.blockedIds(viewerId);
    const rows = await this.prisma.community.findMany({
      where: {
        removedAt: null,
        owner: { status: 'ACTIVE' },
        ...(blocked.length ? { ownerId: { notIn: blocked } } : {}),
        ...(query.activityType ? { activityType: apiToEnum<ActivityType>(query.activityType) } : {}),
        ...(query.q
          ? { OR: [{ name: { contains: query.q, mode: 'insensitive' } }, { description: { contains: query.q, mode: 'insensitive' } }, { slug: { contains: query.q.toLowerCase() } }] }
          : {}),
      },
      orderBy: [{ memberCount: 'desc' }, { id: 'desc' }],
      skip: offset,
      take: query.limit + 1,
      select: communitySelect,
    });
    const hasMore = rows.length > query.limit;
    const slice = hasMore ? rows.slice(0, query.limit) : rows;
    return { items: await this.toDtos(slice, viewerId), nextCursor: hasMore ? encodeCursor({ o: offset + query.limit }) : null };
  }

  /** Communities the viewer belongs to (approved), most recently joined first. */
  async mine(viewerId: string, page: PageQuery): Promise<Page<CommunityDto>> {
    const offset = offsetCursor(page.cursor);
    const rows = await this.prisma.communityMember.findMany({
      where: { userId: viewerId, approved: true, community: { removedAt: null } },
      orderBy: [{ joinedAt: 'desc' }, { communityId: 'desc' }],
      skip: offset,
      take: page.limit + 1,
      select: { community: { select: communitySelect } },
    });
    const hasMore = rows.length > page.limit;
    const slice = (hasMore ? rows.slice(0, page.limit) : rows).map((r) => r.community);
    return { items: await this.toDtos(slice, viewerId), nextCursor: hasMore ? encodeCursor({ o: offset + page.limit }) : null };
  }

  async update(ref: string, userId: string, input: UpdateCommunityInput): Promise<CommunityDto> {
    const community = await this.resolve(ref, userId);
    const role = await this.requireRole(community.id, userId, ['OWNER', 'MODERATOR']);
    // Only the owner changes who may get in.
    if (input.isPrivate !== undefined && role !== 'OWNER') throw new ForbiddenException('Only the owner can change community privacy');
    await this.assertCover(userId, input.coverMediaId);
    await this.prisma.$transaction(async (tx) => {
      await tx.community.update({
        where: { id: community.id },
        data: {
          name: input.name,
          description: input.description,
          activityType: input.activityType === undefined ? undefined : input.activityType === null ? null : apiToEnum<ActivityType>(input.activityType),
          isPrivate: input.isPrivate,
          coverMediaId: input.coverMediaId,
        },
      });
      // Opening a private community lets everyone who was waiting in.
      if (input.isPrivate === false && community.isPrivate) {
        const { count } = await tx.communityMember.updateMany({ where: { communityId: community.id, approved: false }, data: { approved: true, joinedAt: new Date() } });
        if (count) await tx.community.update({ where: { id: community.id }, data: { memberCount: { increment: count } } });
      }
    });
    return this.get(community.id, userId);
  }

  /** Owner only. Soft-removes the community; its posts stop being visible with it. */
  async remove(ref: string, userId: string): Promise<void> {
    const community = await this.resolve(ref, userId);
    if (community.ownerId !== userId) throw new ForbiddenException('Only the owner can delete this community');
    await this.prisma.community.update({ where: { id: community.id }, data: { removedAt: new Date() } });
  }

  /** Idempotent. Public → member immediately; private → pending until an owner or moderator approves. */
  async join(ref: string, userId: string): Promise<CommunityDto> {
    const community = await this.resolve(ref, userId);
    await this.prisma.$transaction(async (tx) => {
      const created = await tx.communityMember.createMany({
        data: [{ communityId: community.id, userId, role: 'MEMBER', approved: !community.isPrivate }],
        skipDuplicates: true,
      });
      if (created.count === 1 && !community.isPrivate) {
        await tx.community.update({ where: { id: community.id }, data: { memberCount: { increment: 1 } } });
      }
    });
    return this.get(community.id, userId);
  }

  /** Idempotent; also withdraws a pending request. The owner cannot leave. */
  async leave(ref: string, userId: string): Promise<CommunityDto> {
    const community = await this.resolve(ref, userId);
    if (community.ownerId === userId) throw new ConflictException({ message: 'The owner cannot leave; delete the community instead', code: 'owner_cannot_leave' });
    await this.removeMember(community.id, userId);
    return this.get(community.id, userId);
  }

  /** Deletes a membership row and fixes the counter. Returns false when there was none. */
  private async removeMember(communityId: string, userId: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ approved: boolean }[]>`
        DELETE FROM "community_members" WHERE "communityId" = ${communityId}::uuid AND "userId" = ${userId}::uuid RETURNING "approved"`;
      if (rows[0]?.approved) await tx.community.update({ where: { id: communityId }, data: { memberCount: { decrement: 1 } } });
      return rows.length > 0;
    });
  }

  private async assertCanSeeInside(community: CommunityRow, viewerId: string): Promise<void> {
    if (!community.isPrivate) return;
    const m = await this.membership(community.id, viewerId);
    if (!m?.approved) throw new ForbiddenException({ message: 'This community is private', code: 'private_community' });
  }

  private async memberPage(communityId: string, viewerId: string, approved: boolean, page: PageQuery): Promise<Page<CommunityMemberDto>> {
    const c = timeIdCursor(page.cursor);
    const blocked = await this.access.blockedIds(viewerId);
    const rows = await this.prisma.communityMember.findMany({
      where: {
        communityId,
        approved,
        user: { status: 'ACTIVE' },
        ...(blocked.length ? { userId: { notIn: blocked } } : {}),
        ...(c ? { OR: [{ joinedAt: { gt: c.t } }, { joinedAt: c.t, userId: { gt: c.id } }] } : {}),
      },
      orderBy: [{ joinedAt: 'asc' }, { userId: 'asc' }],
      take: page.limit + 1,
      select: { role: true, joinedAt: true, userId: true, user: { select: userSummarySelect } },
    });
    const { slice, nextCursor } = slicePage(rows, page.limit, (r) => ({ t: r.joinedAt.toISOString(), id: r.userId }));
    return {
      items: slice.map((r) => ({ user: toUserSummary(r.user), role: enumToApi(r.role) as CommunityMemberDto['role'], joinedAt: r.joinedAt.toISOString() })),
      nextCursor,
    };
  }

  async members(ref: string, viewerId: string, page: PageQuery): Promise<Page<CommunityMemberDto>> {
    const community = await this.resolve(ref, viewerId);
    await this.assertCanSeeInside(community, viewerId);
    return this.memberPage(community.id, viewerId, true, page);
  }

  /** Pending join requests. Owner and moderators only. */
  async requests(ref: string, viewerId: string, page: PageQuery): Promise<Page<CommunityMemberDto>> {
    const community = await this.resolve(ref, viewerId);
    await this.requireRole(community.id, viewerId, ['OWNER', 'MODERATOR']);
    return this.memberPage(community.id, viewerId, false, page);
  }

  async approve(ref: string, actorId: string, userId: string): Promise<void> {
    const community = await this.resolve(ref, actorId);
    await this.requireRole(community.id, actorId, ['OWNER', 'MODERATOR']);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.communityMember.updateMany({ where: { communityId: community.id, userId, approved: false }, data: { approved: true, joinedAt: new Date() } });
      if (count === 0) throw new NotFoundException('No pending request from this user');
      await tx.community.update({ where: { id: community.id }, data: { memberCount: { increment: 1 } } });
    });
  }

  /** Removes a member or declines a pending request. Moderators cannot remove the owner or other moderators. */
  async removeMemberBy(ref: string, actorId: string, userId: string): Promise<void> {
    const community = await this.resolve(ref, actorId);
    const actorRole = await this.requireRole(community.id, actorId, ['OWNER', 'MODERATOR']);
    if (userId === community.ownerId) throw new ForbiddenException('The owner cannot be removed');
    if (userId === actorId) throw new BadRequestException('Use leave to remove yourself');
    const target = await this.membership(community.id, userId);
    if (!target) throw new NotFoundException('This user is not in the community');
    if (target.role === 'MODERATOR' && actorRole !== 'OWNER') throw new ForbiddenException('Only the owner can remove a moderator');
    await this.removeMember(community.id, userId);
  }

  /** Owner only: promote to moderator or demote to member. */
  async setRole(ref: string, actorId: string, userId: string, role: 'moderator' | 'member'): Promise<CommunityMemberDto> {
    const community = await this.resolve(ref, actorId);
    if (community.ownerId !== actorId) throw new ForbiddenException('Only the owner can change roles');
    if (userId === actorId) throw new BadRequestException('The owner role cannot be changed');
    const { count } = await this.prisma.communityMember.updateMany({
      where: { communityId: community.id, userId, approved: true },
      data: { role: apiToEnum<CommunityRole>(role) },
    });
    if (count === 0) throw new NotFoundException('This user is not a member of the community');
    const row = await this.prisma.communityMember.findUniqueOrThrow({
      where: { communityId_userId: { communityId: community.id, userId } },
      select: { role: true, joinedAt: true, user: { select: userSummarySelect } },
    });
    return { user: toUserSummary(row.user), role: enumToApi(row.role) as CommunityMemberDto['role'], joinedAt: row.joinedAt.toISOString() };
  }

  /** The community's post feed, newest first. Private communities: members only. */
  async postFeed(ref: string, viewerId: string, page: PageQuery): Promise<Page<PostDto>> {
    const community = await this.resolve(ref, viewerId);
    await this.assertCanSeeInside(community, viewerId);
    return this.posts.list({ communityId: community.id }, viewerId, page);
  }
}
