/** Conversations and messages (docs/api/groups-realtime.md, section 3). */
import type { ActivityPreview, Conversation, GroupPreview, Message, MessageAttachment } from '../../types/models';
import { mapMedia, mapUserSummary, type MediaDto, type UserSummaryDto } from './dto';
import type { PageDto } from './groups';
import { http } from './index';

export type MessageAttachmentDto =
  | { kind: 'image'; media: MediaDto }
  | { kind: 'post'; postId: string; author: UserSummaryDto; caption: string; media?: MediaDto }
  | { kind: 'activity'; activity: ActivityPreview }
  | { kind: 'group'; group: GroupPreview }
  | { kind: 'unavailable' };

export interface MessageDto {
  id: string;
  conversationId: string;
  senderId: string;
  createdAt: string;
  text?: string;
  attachment?: MessageAttachmentDto;
  status: 'sent' | 'delivered' | 'read';
  system?: boolean;
  clientId?: string;
}

export interface ConversationDto {
  id: string;
  kind: 'direct' | 'group' | 'ride';
  title?: string;
  participants: UserSummaryDto[];
  groupId?: string;
  lastMessage: MessageDto | null;
  lastMessageAt: string;
  unreadCount: number;
  isRequest: boolean;
  muted: boolean;
  createdById?: string;
}

/** What the server accepts when sending: ids only. */
export type AttachmentInput =
  | { kind: 'image'; mediaId: string }
  | { kind: 'post'; postId: string }
  | { kind: 'activity'; activityId: string }
  | { kind: 'group'; groupId: string };

export interface SendBody {
  clientId: string;
  text?: string;
  attachment?: AttachmentInput;
}

function mapAttachment(a: MessageAttachmentDto): MessageAttachment {
  switch (a.kind) {
    case 'image':
      return { kind: 'image', media: mapMedia(a.media) };
    case 'post':
      return { kind: 'post', postId: a.postId, author: mapUserSummary(a.author), caption: a.caption, media: a.media ? mapMedia(a.media) : { id: `post_${a.postId}`, type: 'image' } };
    case 'activity':
      return { kind: 'activity', activity: a.activity };
    case 'group':
      return { kind: 'group', group: a.group };
    default:
      return { kind: 'unavailable' };
  }
}

export function mapMessage(dto: MessageDto): Message {
  return {
    id: dto.id,
    conversationId: dto.conversationId,
    senderId: dto.senderId,
    createdAt: dto.createdAt,
    text: dto.text,
    attachment: dto.attachment ? mapAttachment(dto.attachment) : undefined,
    status: dto.status,
    system: dto.system,
    clientId: dto.clientId,
  };
}

export function mapConversation(dto: ConversationDto): Conversation {
  // A thread nobody has written in yet still needs something for the inbox row to sort by and show.
  const lastMessage: Message = dto.lastMessage
    ? mapMessage(dto.lastMessage)
    : { id: `empty_${dto.id}`, conversationId: dto.id, senderId: '', createdAt: dto.lastMessageAt, text: 'No messages yet', status: 'read', system: true };
  return {
    id: dto.id,
    kind: dto.kind,
    title: dto.title,
    participants: dto.participants.map(mapUserSummary),
    groupId: dto.groupId,
    lastMessage,
    unreadCount: dto.unreadCount,
    isRequest: dto.isRequest,
    muted: dto.muted,
  };
}

/** The id-only form the API accepts, or null when the item cannot be sent (e.g. a photo that was never uploaded). */
export function toAttachmentInput(a: MessageAttachment | undefined): AttachmentInput | null | undefined {
  if (!a) return undefined;
  switch (a.kind) {
    case 'post':
      return { kind: 'post', postId: a.postId };
    case 'activity':
      return { kind: 'activity', activityId: a.activity.id };
    case 'group':
      return { kind: 'group', groupId: a.group.id };
    case 'image':
      // Only media that already exists on the server (a UUID) can be attached.
      return /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(a.media.id) ? { kind: 'image', mediaId: a.media.id } : null;
    default:
      return null;
  }
}

const enc = encodeURIComponent;

export const messagesApi = {
  list: (box: 'inbox' | 'requests', cursor?: string | null) => http.get<PageDto<ConversationDto>>('/conversations', { query: { box, limit: 50, cursor } }),
  unreadCount: () => http.get<{ count: number; requests: number }>('/conversations/unread-count'),
  openDirect: (userId: string) => http.post<ConversationDto>('/conversations/direct', { userId }),
  createGroup: (title: string, memberIds: string[]) => http.post<ConversationDto>('/conversations/group', { title, memberIds }),
  get: (id: string) => http.get<ConversationDto>(`/conversations/${enc(id)}`),
  update: (id: string, body: { title?: string; muted?: boolean }) => http.patch<ConversationDto>(`/conversations/${enc(id)}`, body),
  leave: (id: string) => http.post<void>(`/conversations/${enc(id)}/leave`),
  accept: (id: string) => http.post<ConversationDto>(`/conversations/${enc(id)}/accept`),
  decline: (id: string) => http.post<void>(`/conversations/${enc(id)}/decline`),
  history: (id: string, cursor?: string | null) => http.get<PageDto<MessageDto>>(`/conversations/${enc(id)}/messages`, { query: { limit: 50, cursor } }),
  send: (id: string, body: SendBody) => http.post<MessageDto>(`/conversations/${enc(id)}/messages`, body),
  deleteMessage: (id: string, messageId: string) => http.delete<void>(`/conversations/${enc(id)}/messages/${enc(messageId)}`),
  read: (id: string) => http.post<void>(`/conversations/${enc(id)}/read`),
  delivered: (id: string) => http.post<void>(`/conversations/${enc(id)}/delivered`),
};

/** Inbox and message requests together (the app splits them on `isRequest`). */
export async function fetchConversations(): Promise<Conversation[]> {
  const [inbox, requests] = await Promise.all([messagesApi.list('inbox'), messagesApi.list('requests')]);
  const seen = new Set<string>();
  return [...inbox.items, ...requests.items].filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true))).map(mapConversation);
}

/** The most recent messages of a thread, oldest first (two pages at most on open). */
export async function fetchThread(conversationId: string): Promise<Message[]> {
  const first = await messagesApi.history(conversationId);
  let items = first.items;
  if (first.nextCursor) {
    const second = await messagesApi.history(conversationId, first.nextCursor).catch(() => null);
    if (second) items = [...items, ...second.items];
  }
  return items.map(mapMessage).reverse();
}
