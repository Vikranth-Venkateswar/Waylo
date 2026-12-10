import { create } from 'zustand';
import { isLiveMode } from '../config/runtime';
import { persist } from 'zustand/middleware';
import type { Conversation, Message, MessageAttachment, UserSummary } from '../types/models';
import { uid } from '../utils/format';
import { getMeSummary, getMyId } from './authStore';
import { createLiveMessageActions } from './messageLive';
import { STORAGE_KEYS, persistStorage } from './storage';

export interface MessageState {
  /** Messages sent from this device, by conversation. */
  sent: Record<string, Message[]>;
  read: Record<string, boolean>;
  muted: Record<string, boolean>;
  /** Message requests the user has answered. */
  requests: Record<string, 'accepted' | 'declined'>;
  /** Conversations started on this device. */
  created: Conversation[];
  send: (conversationId: string, input: { text?: string; attachment?: MessageAttachment }) => Message;
  markRead: (conversationId: string) => void;
  toggleMute: (conversationId: string) => void;
  answerRequest: (conversationId: string, answer: 'accepted' | 'declined') => void;
  /** Returns the id of an existing or newly created direct conversation with `user`. */
  startDirect: (user: UserSummary, existing: Conversation[]) => string;
  startGroup: (title: string, users: UserSummary[]) => string;
  reset: () => void;

  /* ── Live mode only (see messageLive.ts). In demo mode these are inert. ── */
  /** Placeholder conversation id → the real id once the server has created it. */
  resolved: Record<string, string>;
  /** Ids of the people typing right now, per conversation. */
  typing: Record<string, string[]>;
  /** Re-sends a failed message with the same clientId. */
  retry: (clientId: string) => void;
  discard: (clientId: string) => void;
  resolveConversation: (conversationId: string) => Promise<string>;
  /** The thread is on screen: no notifications for it, and new messages are read at once. */
  focus: (conversationId: string) => void;
  blur: (conversationId: string) => void;
  setTyping: (conversationId: string, typing: boolean) => void;
}

export const useMessageStore = create<MessageState>()(
  persist(
    (set, get) => ({
      sent: {},
      read: {},
      muted: {},
      requests: {},
      created: [],
      send: (conversationId, input) => {
        const message: Message = {
          id: uid('msg'),
          conversationId,
          senderId: getMyId(),
          createdAt: new Date().toISOString(),
          text: input.text?.trim() || undefined,
          attachment: input.attachment,
          status: 'sent',
        };
        set((s) => ({
          sent: { ...s.sent, [conversationId]: [...(s.sent[conversationId] ?? []), message] },
          created: s.created.map((c) => (c.id === conversationId ? { ...c, lastMessage: message } : c)),
        }));
        return message;
      },
      markRead: (conversationId) => {
        if (!get().read[conversationId]) set((s) => ({ read: { ...s.read, [conversationId]: true } }));
      },
      toggleMute: (conversationId) => set((s) => ({ muted: { ...s.muted, [conversationId]: !s.muted[conversationId] } })),
      answerRequest: (conversationId, answer) => set((s) => ({ requests: { ...s.requests, [conversationId]: answer } })),
      startDirect: (user, existing) => {
        const all = [...get().created, ...existing];
        const found = all.find((c) => c.kind === 'direct' && c.participants.some((p) => p.id === user.id));
        if (found) return found.id;
        const id = uid('conv');
        const placeholder: Message = {
          id: uid('msg'),
          conversationId: id,
          senderId: getMyId(),
          createdAt: new Date().toISOString(),
          text: 'Say hello',
          status: 'sent',
          system: true,
        };
        const conversation: Conversation = {
          id,
          kind: 'direct',
          participants: [getMeSummary(), user],
          lastMessage: placeholder,
          unreadCount: 0,
        };
        set((s) => ({ created: [conversation, ...s.created] }));
        return id;
      },
      startGroup: (title, users) => {
        const id = uid('conv');
        const placeholder: Message = {
          id: uid('msg'),
          conversationId: id,
          senderId: getMyId(),
          createdAt: new Date().toISOString(),
          text: 'You created the group',
          status: 'sent',
          system: true,
        };
        const conversation: Conversation = {
          id,
          kind: 'group',
          title: title.trim() || 'New group',
          participants: [getMeSummary(), ...users],
          lastMessage: placeholder,
          unreadCount: 0,
        };
        set((s) => ({ created: [conversation, ...s.created], sent: { ...s.sent, [id]: [placeholder] } }));
        return id;
      },
      reset: () => set({ sent: {}, read: {}, muted: {}, requests: {}, created: [] }),

      resolved: {},
      typing: {},
      retry: () => undefined,
      discard: () => undefined,
      resolveConversation: async (id) => id,
      focus: () => undefined,
      blur: () => undefined,
      setTyping: () => undefined,

      ...(isLiveMode ? createLiveMessageActions(set, get) : {}),
    }),
    // Live mode keeps nothing on the device: conversations come from the server.
    { name: STORAGE_KEYS.message, storage: persistStorage, partialize: (s) => (isLiveMode ? {} : { sent: s.sent, read: s.read, muted: s.muted, requests: s.requests, created: s.created }) },
  ),
);
