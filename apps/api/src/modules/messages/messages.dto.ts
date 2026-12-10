import type { ActivityPreviewDto, GroupPreviewDto } from '../../common/dto/previews.js';
import type { MediaDto, UserSummaryDto } from '../../common/dto/shared.js';

export type MessageAttachmentDto =
  | { kind: 'image'; media: MediaDto }
  | { kind: 'post'; postId: string; author: UserSummaryDto; caption: string; media?: MediaDto }
  | { kind: 'activity'; activity: ActivityPreviewDto }
  | { kind: 'group'; group: GroupPreviewDto }
  /** The shared item was deleted or is not visible to this viewer. */
  | { kind: 'unavailable' };

/** Matches the mobile app's `Message` model. */
export interface MessageDto {
  id: string;
  conversationId: string;
  /** Empty string for system lines. */
  senderId: string;
  createdAt: string;
  text?: string;
  attachment?: MessageAttachmentDto;
  /**
   * For your own messages: how far it got with the other member(s).
   * For other people's messages: `read` once you have read past it, else `delivered`.
   */
  status: 'sent' | 'delivered' | 'read';
  system?: boolean;
  clientId?: string;
}

/** Matches the mobile app's `Conversation` model. */
export interface ConversationDto {
  id: string;
  kind: 'direct' | 'group' | 'ride';
  title?: string;
  /** Every current member, including the viewer. */
  participants: UserSummaryDto[];
  groupId?: string;
  /** Null until the first message is sent. */
  lastMessage: MessageDto | null;
  lastMessageAt: string;
  unreadCount: number;
  isRequest: boolean;
  muted: boolean;
  createdById?: string;
}
