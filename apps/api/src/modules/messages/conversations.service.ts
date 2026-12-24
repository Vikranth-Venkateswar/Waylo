import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { AccessService } from '../../common/access/access.service.js';
import { activityPreviewSelect, groupPreviewSelect, toActivityPreview, toGroupPreview } from '../../common/dto/previews.js';
import { mediaSelect, toMediaDto, toUserSummary, userSummarySelect } from '../../common/dto/shared.js';
import { decodeCursor, encodeCursor, type Page, type PageQuery } from '../../common/http/pagination.js';
import { uuidSchema } from '../../common/http/schemas.js';
import { PrismaService, type Tx } from '../../common/prisma/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PushService } from '../notifications/push/push.service.js';
import { RealtimeService, RtError } from '../realtime/realtime.service.js';
import type { ConversationDto, MessageAttachmentDto, MessageDto } from './messages.dto.js';
import type { AttachmentInput, SendMessageInput } from './messages.schemas.js';

const messageSelect = {
  id: true,
  conversationId: true,
  senderId: true,
  clientId: true,
  text: true,
  system: true,
  attachmentKind: true,
  mediaId: true,
  postId: true,
  activityId: true,
  groupId: true,
  createdAt: true,
} satisfies Prisma.MessageSelect;
type MessageRow = Prisma.MessageGetPayload<{ select: typeof messageSelect }>;

const memberSelect = {
  userId: true,
  isRequest: true,
  muted: true,
  lastReadAt: true,
  lastDeliveredAt: true,
  unreadCount: true,
  leftAt: true,
  user: { select: userSummarySelect },
} satisfies Prisma.ConversationMemberSelect;
type MemberRow = Prisma.ConversationMemberGetPayload<{ select: typeof memberSelect }>;
type MemberState = Pick<MemberRow, 'userId' | 'lastReadAt' | 'lastDeliveredAt' | 'leftAt'>;

const conversationSelect = {
  id: true,
  kind: true,
  title: true,
  createdById: true,
  lastMessageId: true,
  lastMessageAt: true,
  createdAt: true,
  group: { select: { id: true } },
  members: { select: memberSelect },
} satisfies Prisma.ConversationSelect;
type ConversationRow = Prisma.ConversationGetPayload<{ select: typeof conversationSelect }>;

const postAttachmentSelect = {
  id: true,
  caption: true,
  authorId: true,
  author: { select: userSummarySelect },
  media: { orderBy: { position: 'asc' }, take: 1, select: { media: { select: mediaSelect } } },
} satisfies Prisma.PostSelect;

const forbidden = (code: string, message: string) => new ForbiddenException({ statusCode: 403, error: 'Forbidden', code, message });

interface Hydration {
  media: Map<string, Prisma.MediaGetPayload<{ select: typeof mediaSelect }>>;
  posts: Map<string, Prisma.PostGetPayload<{ select: typeof postAttachmentSelect }>>;
  activities: Map<string, Prisma.ActivityGetPayload<{ select: typeof activityPreviewSelect }>>;
  groups: Map<string, Prisma.GroupGetPayload<{ select: typeof groupPreviewSelect }>>;
  blocked: Set<string>;
}

type AttachmentColumns = Pick<Prisma.MessageUncheckedCreateInput, 'attachmentKind' | 'mediaId' | 'postId' | 'activityId' | 'groupId'>;

/**
 * Direct, group and ride conversations: membership, message requests,
 * sending, history, read / delivered state.
 */
@Injectable()
export class ConversationsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly realtime: RealtimeService,
    private readonly notifications: NotificationsService,
    private readonly push: PushService,
  ) {}

  onModuleInit(): void {
    const conv = z.object({ conversationId: uuidSchema });
    this.realtime.handle('conversation:focus', conv, async (ctx, p) => {
      await this.requireMember(ctx.userId, p.conversationId).catch(() => {
        throw new RtError('not_a_member');
      });
      (ctx.socket.data as { focused: Set<string> }).focused.add(p.conversationId);
      await this.realtime.setFocus(ctx.userId, p.conversationId, true);
    });
    this.realtime.handle('conversation:blur', conv, async (ctx, p) => {
      (ctx.socket.data as { focused: Set<string> }).focused.delete(p.conversationId);
      await this.realtime.setFocus(ctx.userId, p.conversationId, false);
    });
    this.realtime.handle('typing', conv.extend({ typing: z.boolean() }), async (ctx, p) => {
      const members = await this.activeMemberIds(p.conversationId);
      if (!members.includes(ctx.userId)) throw new RtError('not_a_member');
      this.realtime.emitToUsers(
        members.filter((m) => m !== ctx.userId),
        'typing',
        { conversationId: p.conversationId, userId: ctx.userId, typing: p.typing },
      );
    });
    this.realtime.handle('message:delivered', conv, async (ctx, p) => {
      await this.markDelivered(ctx.userId, p.conversationId).catch(() => {
        throw new RtError('not_a_member');
      });
    });
    this.realtime.handle('message:read', conv, async (ctx, p) => {
      await this.markRead(ctx.userId, p.conversationId).catch(() => {
        throw new RtError('not_a_member');
      });
    });
  }

  /* ───────────── Lookups ───────────── */

  private async activeMemberIds(conversationId: string): Promise<string[]> {
    const rows = await this.prisma.conversationMember.findMany({ where: { conversationId, leftAt: null }, select: { userId: true } });
    return rows.map((r) => r.userId);
  }

  private async requireMember(userId: string, conversationId: string) {
    const member = await this.prisma.conversationMember.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
      select: { isRequest: true, leftAt: true, muted: true },
    });
    if (!member || member.leftAt) throw new NotFoundException('Conversation not found');
    return member;
  }

  private async load(userId: string, conversationId: string): Promise<ConversationRow> {
    const row = await this.prisma.conversation.findUnique({ where: { id: conversationId }, select: conversationSelect });
    const me = row?.members.find((m) => m.userId === userId);
    if (!row || !me || me.leftAt) throw new NotFoundException('Conversation not found');
    return row;
  }

  /* ───────────── DTO mapping ───────────── */

  private async hydrate(rows: MessageRow[], viewerId: string): Promise<Hydration> {
    const ids = (pick: (m: MessageRow) => string | null) => [...new Set(rows.map(pick).filter((v): v is string => !!v))];
    const mediaIds = ids((m) => m.mediaId);
    const postIds = ids((m) => m.postId);
    const activityIds = ids((m) => m.activityId);
    const groupIds = ids((m) => m.groupId);
    const [media, posts, activities, groups, blocked] = await Promise.all([
      mediaIds.length ? this.prisma.media.findMany({ where: { id: { in: mediaIds }, status: { not: 'DELETED' } }, select: mediaSelect }) : [],
      postIds.length
        ? this.prisma.post.findMany({ where: { id: { in: postIds }, deletedAt: null, removedAt: null, author: { status: 'ACTIVE' } }, select: postAttachmentSelect })
        : [],
      activityIds.length ? this.prisma.activity.findMany({ where: { id: { in: activityIds }, deletedAt: null, status: 'COMPLETED' }, select: activityPreviewSelect }) : [],
      groupIds.length ? this.prisma.group.findMany({ where: { id: { in: groupIds }, removedAt: null }, select: groupPreviewSelect }) : [],
      postIds.length || activityIds.length ? this.access.blockedIds(viewerId) : [],
    ]);
    return {
      media: new Map(media.map((m) => [m.id, m])),
      posts: new Map(posts.map((p) => [p.id, p])),
      activities: new Map(activities.map((a) => [a.id, a])),
      groups: new Map(groups.map((g) => [g.id, g])),
      blocked: new Set(blocked),
    };
  }

  private attachmentOf(m: MessageRow, h: Hydration, viewerId: string): MessageAttachmentDto | undefined {
    switch (m.attachmentKind) {
      case 'IMAGE': {
        const media = m.mediaId ? h.media.get(m.mediaId) : undefined;
        return media ? { kind: 'image', media: toMediaDto(media) } : { kind: 'unavailable' };
      }
      case 'POST': {
        const post = m.postId ? h.posts.get(m.postId) : undefined;
        if (!post || h.blocked.has(post.authorId)) return { kind: 'unavailable' };
        const first = post.media[0]?.media;
        return { kind: 'post', postId: post.id, author: toUserSummary(post.author), caption: post.caption ?? '', media: first ? toMediaDto(first) : undefined };
      }
      case 'ACTIVITY': {
        const activity = m.activityId ? h.activities.get(m.activityId) : undefined;
        if (!activity) return { kind: 'unavailable' };
        // Non-owners only ever get the privacy-trimmed route.
        return { kind: 'activity', activity: toActivityPreview(activity, viewerId) };
      }
      case 'GROUP': {
        const group = m.groupId ? h.groups.get(m.groupId) : undefined;
        return group ? { kind: 'group', group: toGroupPreview(group) } : { kind: 'unavailable' };
      }
      default:
        return undefined;
    }
  }

  private statusOf(m: MessageRow, viewerId: string, members: MemberState[]): MessageDto['status'] {
    if (m.senderId === viewerId) {
      const others = members.filter((x) => x.userId !== viewerId && !x.leftAt);
      if (others.some((o) => o.lastReadAt && o.lastReadAt >= m.createdAt)) return 'read';
      if (others.some((o) => o.lastDeliveredAt && o.lastDeliveredAt >= m.createdAt)) return 'delivered';
      return 'sent';
    }
    const me = members.find((x) => x.userId === viewerId);
    return me?.lastReadAt && me.lastReadAt >= m.createdAt ? 'read' : 'delivered';
  }

  private toMessageDto(m: MessageRow, viewerId: string, members: MemberState[], h: Hydration): MessageDto {
    return {
      id: m.id,
      conversationId: m.conversationId,
      senderId: m.senderId ?? '',
      createdAt: m.createdAt.toISOString(),
      text: m.text ?? undefined,
      attachment: this.attachmentOf(m, h, viewerId),
      status: this.statusOf(m, viewerId, members),
      system: m.system || undefined,
      clientId: m.senderId === viewerId ? (m.clientId ?? undefined) : undefined,
    };
  }

  private async toConversationDtos(rows: ConversationRow[], viewerId: string): Promise<ConversationDto[]> {
    const lastIds = rows.map((r) => r.lastMessageId).filter((v): v is string => !!v);
    const last = lastIds.length ? await this.prisma.message.findMany({ where: { id: { in: lastIds }, deletedAt: null }, select: messageSelect }) : [];
    const h = await this.hydrate(last, viewerId);
    const lastById = new Map(last.map((m) => [m.id, m]));
    return rows.map((r) => {
      const me = r.members.find((m) => m.userId === viewerId)!;
      const lastRow = r.lastMessageId ? lastById.get(r.lastMessageId) : undefined;
      return {
        id: r.id,
        kind: r.kind.toLowerCase() as ConversationDto['kind'],
        title: r.title ?? undefined,
        participants: r.members.filter((m) => !m.leftAt).map((m) => toUserSummary(m.user)),
        groupId: r.group?.id,
        lastMessage: lastRow ? this.toMessageDto(lastRow, viewerId, r.members, h) : null,
        lastMessageAt: (r.lastMessageAt ?? r.createdAt).toISOString(),
        unreadCount: me.unreadCount,
        isRequest: me.isRequest,
        muted: me.muted,
        createdById: r.createdById ?? undefined,
      };
    });
  }

  /* ───────────── Listing ───────────── */

  async list(userId: string, page: PageQuery, box: 'inbox' | 'requests'): Promise<Page<ConversationDto>> {
    const cursor = decodeCursor<{ t: string; id: string }>(page.cursor);
    const t = cursor ? new Date(cursor.t) : undefined;
    if (t && Number.isNaN(t.getTime())) throw new BadRequestException('Invalid cursor');
    const blocked = await this.access.blockedIds(userId);
    const rows = await this.prisma.conversationMember.findMany({
      where: {
        userId,
        leftAt: null,
        isRequest: box === 'requests',
        conversation: {
          AND: [
            // Empty direct threads someone else opened stay hidden until a message arrives.
            { OR: [{ lastMessageId: { not: null } }, { kind: { not: 'DIRECT' } }, { createdById: userId }] },
            // A deleted ride's chat leaves the inbox with it.
            { OR: [{ group: { is: null } }, { group: { is: { removedAt: null } } }] },
            blocked.length ? { NOT: { kind: 'DIRECT', members: { some: { userId: { in: blocked } } } } } : {},
            t && cursor ? { OR: [{ lastMessageAt: { lt: t } }, { lastMessageAt: t, id: { lt: cursor.id } }] } : {},
          ],
        },
      },
      orderBy: [{ conversation: { lastMessageAt: 'desc' } }, { conversationId: 'desc' }],
      take: page.limit + 1,
      select: { conversation: { select: conversationSelect } },
    });
    const hasMore = rows.length > page.limit;
    const slice = (hasMore ? rows.slice(0, page.limit) : rows).map((r) => r.conversation);
    const items = await this.toConversationDtos(slice, userId);
    const lastRow = slice[slice.length - 1];
    return { items, nextCursor: hasMore && lastRow ? encodeCursor({ t: (lastRow.lastMessageAt ?? lastRow.createdAt).toISOString(), id: lastRow.id }) : null };
  }

  async get(userId: string, conversationId: string): Promise<ConversationDto> {
    const row = await this.load(userId, conversationId);
    return (await this.toConversationDtos([row], userId))[0]!;
  }

  async unreadCount(userId: string): Promise<{ count: number; requests: number }> {
    const [inbox, requests] = await Promise.all([
      this.prisma.conversationMember.aggregate({ where: { userId, leftAt: null, isRequest: false, muted: false }, _sum: { unreadCount: true } }),
      this.prisma.conversationMember.count({ where: { userId, leftAt: null, isRequest: true, conversation: { lastMessageId: { not: null } } } }),
    ]);
    return { count: inbox._sum.unreadCount ?? 0, requests };
  }

  /* ───────────── Creating conversations ───────────── */

  /** Whether a message from `senderId` lands in the recipient's inbox, their requests, or is refused. */
  private async admission(senderId: string, recipient: { id: string; allowMessagesFrom: string }): Promise<'inbox' | 'request' | 'refused'> {
    if (recipient.allowMessagesFrom === 'everyone') return 'inbox';
    if (recipient.allowMessagesFrom === 'none') return 'refused';
    return (await this.access.follows(recipient.id, senderId)) ? 'inbox' : 'request';
  }

  private async activeUser(userId: string, viewerId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, status: true, allowMessagesFrom: true } });
    if (!user || user.status !== 'ACTIVE' || (await this.access.isBlockedEitherWay(viewerId, userId))) throw new NotFoundException('User not found');
    return user;
  }

  /** Returns the one conversation between two people, creating it when needed. */
  async openDirect(userId: string, otherId: string): Promise<ConversationDto> {
    if (userId === otherId) throw new BadRequestException('You cannot message yourself');
    const other = await this.activeUser(otherId, userId);
    const directKey = [userId, otherId].sort().join(':');
    let existing = await this.prisma.conversation.findUnique({ where: { directKey }, select: { id: true } });
    if (!existing) {
      const admission = await this.admission(userId, other);
      if (admission === 'refused') throw forbidden('messages_not_allowed', 'This person does not accept messages');
      try {
        existing = await this.prisma.conversation.create({
          data: {
            kind: 'DIRECT',
            directKey,
            createdById: userId,
            lastMessageAt: new Date(),
            members: { create: [{ userId }, { userId: otherId, isRequest: admission === 'request' }] },
          },
          select: { id: true },
        });
      } catch (e) {
        // Both people opened the thread at the same moment: use the one that won.
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          existing = await this.prisma.conversation.findUnique({ where: { directKey }, select: { id: true } });
        } else throw e;
      }
    }
    if (!existing) throw new ConflictException('Could not open the conversation');
    // Opening a thread you had as a request (or had declined) accepts it.
    await this.prisma.conversationMember.updateMany({ where: { conversationId: existing.id, userId }, data: { leftAt: null, isRequest: false } });
    return this.get(userId, existing.id);
  }

  async createGroup(userId: string, title: string, memberIds: string[]): Promise<ConversationDto> {
    const ids = [...new Set(memberIds)].filter((id) => id !== userId);
    if (ids.length === 0) throw new BadRequestException('Add at least one other person');
    const members = await this.admissible(userId, ids);
    const conversation = await this.prisma.conversation.create({
      data: {
        kind: 'GROUP',
        title,
        createdById: userId,
        lastMessageAt: new Date(),
        members: { create: [{ userId }, ...members] },
      },
      select: { id: true },
    });
    await this.systemLine(conversation.id, 'Group created');
    return this.get(userId, conversation.id);
  }

  private async admissible(userId: string, ids: string[]): Promise<{ userId: string; isRequest: boolean }[]> {
    if (ids.length === 0) return [];
    const users = await this.prisma.user.findMany({ where: { id: { in: ids }, status: 'ACTIVE' }, select: { id: true, allowMessagesFrom: true } });
    const blocked = new Set(await this.access.blockedIds(userId));
    const out: { userId: string; isRequest: boolean }[] = [];
    for (const u of users) {
      if (blocked.has(u.id)) continue;
      const admission = await this.admission(userId, u);
      if (admission === 'refused') continue;
      out.push({ userId: u.id, isRequest: admission === 'request' });
    }
    if (out.length !== ids.length) throw new BadRequestException('Some of these people cannot be added');
    return out;
  }

  async addMembers(userId: string, conversationId: string, memberIds: string[]): Promise<ConversationDto> {
    const row = await this.load(userId, conversationId);
    if (row.kind !== 'GROUP') throw new BadRequestException('Members can only be added to group conversations');
    if (row.createdById !== userId) throw forbidden('not_owner', 'Only the person who created the group can add members');
    const current = new Set(row.members.filter((m) => !m.leftAt).map((m) => m.userId));
    const ids = [...new Set(memberIds)].filter((id) => !current.has(id));
    if (current.size + ids.length > 50) throw new BadRequestException('A group conversation can have at most 50 members');
    const members = await this.admissible(userId, ids);
    for (const m of members) {
      await this.prisma.conversationMember.upsert({
        where: { conversationId_userId: { conversationId, userId: m.userId } },
        create: { conversationId, userId: m.userId, isRequest: m.isRequest },
        update: { leftAt: null, isRequest: m.isRequest, unreadCount: 0, joinedAt: new Date() },
      });
    }
    await this.announce(conversationId);
    return this.get(userId, conversationId);
  }

  async removeMember(userId: string, conversationId: string, targetId: string): Promise<void> {
    const row = await this.load(userId, conversationId);
    if (row.kind !== 'GROUP') throw new BadRequestException('Members can only be removed from group conversations');
    if (row.createdById !== userId || targetId === userId) throw forbidden('not_owner', 'Only the person who created the group can remove members');
    const res = await this.prisma.conversationMember.updateMany({ where: { conversationId, userId: targetId, leftAt: null }, data: { leftAt: new Date() } });
    if (res.count === 0) throw new NotFoundException('Member not found');
    this.realtime.emitToUser(targetId, 'conversation:removed', { conversationId });
    await this.announce(conversationId);
  }

  async update(userId: string, conversationId: string, input: { title?: string; muted?: boolean }): Promise<ConversationDto> {
    const row = await this.load(userId, conversationId);
    if (input.title !== undefined) {
      if (row.kind !== 'GROUP') throw new BadRequestException('Only group conversations can be renamed');
      await this.prisma.conversation.update({ where: { id: conversationId }, data: { title: input.title } });
      await this.announce(conversationId);
    }
    if (input.muted !== undefined) {
      await this.prisma.conversationMember.update({ where: { conversationId_userId: { conversationId, userId } }, data: { muted: input.muted } });
    }
    return this.get(userId, conversationId);
  }

  async leave(userId: string, conversationId: string): Promise<void> {
    const row = await this.load(userId, conversationId);
    if (row.kind !== 'GROUP') throw new BadRequestException(row.kind === 'RIDE' ? 'Leave the ride to leave its chat' : 'Direct conversations cannot be left');
    await this.prisma.conversationMember.update({ where: { conversationId_userId: { conversationId, userId } }, data: { leftAt: new Date() } });
    const name = row.members.find((m) => m.userId === userId)?.user.name ?? 'Someone';
    await this.systemLine(conversationId, `${name} left`);
  }

  async acceptRequest(userId: string, conversationId: string): Promise<ConversationDto> {
    await this.requireMember(userId, conversationId);
    await this.prisma.conversationMember.update({ where: { conversationId_userId: { conversationId, userId } }, data: { isRequest: false } });
    return this.get(userId, conversationId);
  }

  /** The thread disappears for the person who declined; the sender can no longer write to it. */
  async declineRequest(userId: string, conversationId: string): Promise<void> {
    const member = await this.requireMember(userId, conversationId);
    if (!member.isRequest) throw new BadRequestException('This conversation is not a message request');
    await this.prisma.conversationMember.update({ where: { conversationId_userId: { conversationId, userId } }, data: { leftAt: new Date(), unreadCount: 0 } });
  }

  /** Tells every member's open app that the thread's metadata changed. */
  private async announce(conversationId: string): Promise<void> {
    this.realtime.emitToUsers(await this.activeMemberIds(conversationId), 'conversation:updated', { conversationId });
  }

  /* ───────────── Ride conversations (driven by the groups module) ───────────── */

  async createRide(tx: Tx, title: string, organiserId: string): Promise<string> {
    const c = await tx.conversation.create({
      data: { kind: 'RIDE', title, createdById: organiserId, lastMessageAt: new Date(), members: { create: [{ userId: organiserId }] } },
      select: { id: true },
    });
    return c.id;
  }

  async setRideMember(conversationId: string, userId: string, member: boolean): Promise<void> {
    if (member) {
      await this.prisma.conversationMember.upsert({
        where: { conversationId_userId: { conversationId, userId } },
        create: { conversationId, userId },
        update: { leftAt: null, isRequest: false, unreadCount: 0 },
      });
    } else {
      await this.prisma.conversationMember.updateMany({ where: { conversationId, userId, leftAt: null }, data: { leftAt: new Date() } });
      this.realtime.emitToUser(userId, 'conversation:removed', { conversationId });
    }
    await this.announce(conversationId);
  }

  async renameRide(conversationId: string, title: string): Promise<void> {
    await this.prisma.conversation.updateMany({ where: { id: conversationId }, data: { title } });
  }

  /** Centred system line ("Arjun joined the ride"). Does not count as unread and never notifies. */
  async systemLine(conversationId: string, text: string): Promise<void> {
    const message = await this.prisma.$transaction(async (tx) => {
      const m = await tx.message.create({ data: { conversationId, text, system: true }, select: messageSelect });
      await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageId: m.id, lastMessageAt: m.createdAt } });
      return m;
    });
    const members = await this.prisma.conversationMember.findMany({ where: { conversationId, leftAt: null }, select: memberSelect });
    const h = await this.hydrate([], '');
    for (const m of members) this.realtime.emitToUser(m.userId, 'message:new', { conversationId, isRequest: m.isRequest, message: this.toMessageDto(message, m.userId, members, h) });
  }

  /* ───────────── Messages ───────────── */

  private async checkAttachment(userId: string, a: AttachmentInput): Promise<AttachmentColumns> {
    const gone = new BadRequestException('That attachment is not available');
    if (a.kind === 'image') {
      const media = await this.prisma.media.findFirst({ where: { id: a.mediaId, ownerId: userId, status: { not: 'DELETED' } }, select: { id: true } });
      if (!media) throw gone;
      return { attachmentKind: 'IMAGE', mediaId: a.mediaId };
    }
    if (a.kind === 'post') {
      const post = await this.prisma.post.findFirst({
        where: { id: a.postId, deletedAt: null, removedAt: null },
        select: { authorId: true, visibility: true, author: { select: { id: true, isPrivate: true, status: true } } },
      });
      if (!post || post.author.status !== 'ACTIVE' || (await this.access.isBlockedEitherWay(userId, post.authorId))) throw gone;
      // Only your own posts, or public posts from public accounts, can be passed on.
      if (post.authorId !== userId && (post.visibility !== 'PUBLIC' || post.author.isPrivate)) throw forbidden('not_shareable', 'Only public posts can be shared in messages');
      return { attachmentKind: 'POST', postId: a.postId };
    }
    if (a.kind === 'activity') {
      const activity = await this.prisma.activity.findFirst({
        where: { id: a.activityId, deletedAt: null, status: 'COMPLETED' },
        select: { userId: true, visibility: true, user: { select: { id: true, isPrivate: true, status: true } } },
      });
      if (!activity || activity.user.status !== 'ACTIVE' || (await this.access.isBlockedEitherWay(userId, activity.userId))) throw gone;
      if (activity.userId !== userId && (activity.visibility !== 'PUBLIC' || activity.user.isPrivate)) throw forbidden('not_shareable', 'Only public activities can be shared in messages');
      return { attachmentKind: 'ACTIVITY', activityId: a.activityId };
    }
    const group = await this.prisma.group.findFirst({
      where: { id: a.groupId, removedAt: null, OR: [{ visibility: 'PUBLIC' }, { members: { some: { userId, status: 'JOINED' } } }] },
      select: { id: true },
    });
    if (!group) throw gone;
    return { attachmentKind: 'GROUP', groupId: a.groupId };
  }

  async send(userId: string, conversationId: string, input: SendMessageInput): Promise<MessageDto> {
    const row = await this.load(userId, conversationId);
    const me = row.members.find((m) => m.userId === userId)!;

    const duplicate = async () => {
      if (!input.clientId) return null;
      const dup = await this.prisma.message.findFirst({ where: { conversationId, senderId: userId, clientId: input.clientId }, select: messageSelect });
      return dup ? this.toMessageDto(dup, userId, row.members, await this.hydrate([dup], userId)) : null;
    };
    const already = await duplicate();
    if (already) return already;

    if (row.kind === 'DIRECT') {
      const other = row.members.find((m) => m.userId !== userId);
      if (!other || (await this.access.isBlockedEitherWay(userId, other.userId))) throw forbidden('blocked', 'You cannot message this person');
      if (other.leftAt) throw forbidden('request_declined', 'This person is not accepting your messages');
    }
    const attachment: AttachmentColumns = input.attachment ? await this.checkAttachment(userId, input.attachment) : {};

    let message: MessageRow;
    try {
      message = await this.prisma.$transaction(async (tx) => {
        const m = await tx.message.create({
          data: { conversationId, senderId: userId, clientId: input.clientId ?? null, text: input.text ?? null, ...attachment },
          select: messageSelect,
        });
        await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageId: m.id, lastMessageAt: m.createdAt } });
        await tx.conversationMember.updateMany({ where: { conversationId, leftAt: null, userId: { not: userId } }, data: { unreadCount: { increment: 1 } } });
        // Writing in a thread reads it, and accepts it if it was a request.
        await tx.conversationMember.update({
          where: { conversationId_userId: { conversationId, userId } },
          data: { isRequest: false, lastReadAt: m.createdAt, lastDeliveredAt: m.createdAt, unreadCount: 0 },
        });
        return m;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const dup = await duplicate();
        if (dup) return dup;
      }
      throw e;
    }

    const recipients = row.members.filter((m) => !m.leftAt && m.userId !== userId);
    const isFirst = row.lastMessageId === null;
    for (const m of [me, ...recipients]) {
      const h = await this.hydrate([message], m.userId);
      this.realtime.emitToUser(m.userId, 'message:new', {
        conversationId,
        isRequest: m.userId === userId ? false : m.isRequest,
        message: this.toMessageDto(message, m.userId, row.members, h),
      });
    }
    await this.alertRecipients(row, userId, recipients, isFirst).catch(() => undefined);
    return this.toMessageDto(message, userId, row.members, await this.hydrate([message], userId));
  }

  /** In-app notification row (one unread per thread) and a push per message, for people not looking at the thread. */
  private async alertRecipients(row: ConversationRow, senderId: string, recipients: MemberRow[], isFirst: boolean): Promise<void> {
    const sender = row.members.find((m) => m.userId === senderId)?.user;
    for (const r of recipients) {
      if (r.muted) continue;
      if (r.isRequest && !isFirst) continue; // one alert per request, not one per message
      if (await this.realtime.isFocused(r.userId, row.id)) continue;
      await this.notifications.notify({
        userId: r.userId,
        type: 'MESSAGE',
        actorId: senderId,
        text: r.isRequest ? 'sent you a message request' : row.kind === 'DIRECT' ? 'sent you a message' : `sent a message in ${row.title ?? 'a group'}`,
        target: r.isRequest ? { kind: 'messageRequests' } : { kind: 'chat', id: row.id },
        dedupe: true,
      });
      // The push never carries the message text.
      await this.push.sendToUser(
        r.userId,
        {
          title: row.kind === 'DIRECT' ? (sender?.name ?? 'Waylo') : (row.title ?? 'Waylo'),
          body: r.isRequest ? `${sender?.name ?? 'Someone'} sent you a message request` : row.kind === 'DIRECT' ? 'New message' : `${sender?.name ?? 'Someone'} sent a message`,
          data: {
            type: 'message',
            targetKind: r.isRequest ? 'messageRequests' : 'chat',
            targetId: row.id,
            target: JSON.stringify(r.isRequest ? { kind: 'messageRequests' } : { kind: 'chat', conversationId: row.id }),
          },
        },
        { type: 'MESSAGE' },
      );
    }
  }

  async history(userId: string, conversationId: string, page: PageQuery): Promise<Page<MessageDto>> {
    const row = await this.load(userId, conversationId);
    const cursor = decodeCursor<{ t: string; id: string }>(page.cursor);
    const t = cursor ? new Date(cursor.t) : undefined;
    if (t && Number.isNaN(t.getTime())) throw new BadRequestException('Invalid cursor');
    const rows = await this.prisma.message.findMany({
      where: { conversationId, deletedAt: null, ...(t && cursor ? { OR: [{ createdAt: { lt: t } }, { createdAt: t, id: { lt: cursor.id } }] } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
      select: messageSelect,
    });
    const hasMore = rows.length > page.limit;
    const slice = hasMore ? rows.slice(0, page.limit) : rows;
    const h = await this.hydrate(slice, userId);
    const last = slice[slice.length - 1];
    return {
      items: slice.map((m) => this.toMessageDto(m, userId, row.members, h)),
      nextCursor: hasMore && last ? encodeCursor({ t: last.createdAt.toISOString(), id: last.id }) : null,
    };
  }

  async markDelivered(userId: string, conversationId: string): Promise<void> {
    await this.requireMember(userId, conversationId);
    const at = new Date();
    await this.prisma.conversationMember.update({ where: { conversationId_userId: { conversationId, userId } }, data: { lastDeliveredAt: at } });
    const others = (await this.activeMemberIds(conversationId)).filter((id) => id !== userId);
    this.realtime.emitToUsers(others, 'message:delivered', { conversationId, userId, deliveredAt: at.toISOString() });
  }

  async markRead(userId: string, conversationId: string): Promise<void> {
    await this.requireMember(userId, conversationId);
    const at = new Date();
    await this.prisma.conversationMember.update({
      where: { conversationId_userId: { conversationId, userId } },
      data: { lastReadAt: at, lastDeliveredAt: at, unreadCount: 0 },
    });
    await this.prisma.notification.updateMany({ where: { userId, type: 'MESSAGE', targetKind: 'chat', targetId: conversationId, readAt: null }, data: { readAt: at } });
    const others = (await this.activeMemberIds(conversationId)).filter((id) => id !== userId);
    this.realtime.emitToUsers(others, 'message:read', { conversationId, userId, readAt: at.toISOString() });
    this.realtime.emitToUser(userId, 'conversation:updated', { conversationId });
  }

  async deleteMessage(userId: string, conversationId: string, messageId: string): Promise<void> {
    await this.requireMember(userId, conversationId);
    const res = await this.prisma.message.updateMany({ where: { id: messageId, conversationId, senderId: userId, deletedAt: null }, data: { deletedAt: new Date() } });
    if (res.count === 0) throw new NotFoundException('Message not found');
    // Keep the thread preview pointing at a message that still exists.
    const conversation = await this.prisma.conversation.findUnique({ where: { id: conversationId }, select: { lastMessageId: true } });
    if (conversation?.lastMessageId === messageId) {
      const previous = await this.prisma.message.findFirst({ where: { conversationId, deletedAt: null }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true } });
      await this.prisma.conversation.update({ where: { id: conversationId }, data: { lastMessageId: previous?.id ?? null } });
    }
    this.realtime.emitToUsers(await this.activeMemberIds(conversationId), 'message:deleted', { conversationId, messageId });
  }
}
