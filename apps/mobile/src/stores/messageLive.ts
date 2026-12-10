/**
 * Live-mode behaviour of the message store: real conversations over the API
 * and the realtime connection.
 *
 *  - Server data lives in the query cache (`['conversations']`, `['thread', id]`);
 *    `sent` holds only messages still on their way (or failed) from this device.
 *  - Every outgoing message gets a clientId once and keeps it across retries,
 *    so a message is stored once however often it is re-sent.
 *  - A conversation that does not exist on the server yet has a placeholder id
 *    (`pending:…`); it is created on first open / first send.
 */
import { isHttpError } from '../services/http';
import { isLocalUri, uploadLocalFile } from '../services/http/media';
import { mapConversation, mapMessage, messagesApi, toAttachmentInput, type ConversationDto, type MessageDto } from '../services/http/messages';
import { queryClient } from '../services/queryClient';
import { realtime } from '../services/realtime';
import { createOutbox, type OutboxItem } from '../services/realtime/outbox';
import type { Conversation, Message, MessageAttachment, UserSummary } from '../types/models';
import { uid } from '../utils/format';
import { getMeSummary, getMyId } from './authStore';
import type { MessageState } from './messageStore';
import { toast } from './toastStore';

type Set = (partial: Partial<MessageState> | ((s: MessageState) => Partial<MessageState>)) => void;
type Get = () => MessageState;

export const isPendingConversation = (id: string) => id.startsWith('pending:');

const FOCUS_REFRESH_MS = 4 * 60_000;
const TYPING_TTL_MS = 6000;

export function createLiveMessageActions(set: Set, get: Get): Partial<MessageState> {
  const resolving = new Map<string, Promise<string>>();
  let focused: string | null = null;
  let focusTimer: ReturnType<typeof setInterval> | null = null;
  const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let lastTypingSent = 0;

  const conversationsChanged = () => void queryClient.invalidateQueries({ queryKey: ['conversations'] });

  const putConversation = (dto: ConversationDto): Conversation => {
    const c = mapConversation(dto);
    queryClient.setQueryData<Conversation[]>(['conversations'], (list) => (list ? (list.some((x) => x.id === c.id) ? list.map((x) => (x.id === c.id ? c : x)) : [c, ...list]) : list));
    return c;
  };

  const patchConversation = (id: string, fn: (c: Conversation) => Conversation) =>
    queryClient.setQueryData<Conversation[]>(['conversations'], (list) => list?.map((c) => (c.id === id ? fn(c) : c)));

  /** Adds or replaces one message in a loaded thread (no-op when the thread is not loaded). */
  const upsertMessage = (m: Message) =>
    queryClient.setQueryData<Message[]>(['thread', m.conversationId], (list) => {
      if (!list) return list;
      const without = list.filter((x) => x.id !== m.id && !(m.clientId && x.clientId === m.clientId));
      return [...without, m].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    });

  const dropPending = (clientId: string) =>
    set((s) => {
      const sent: Record<string, Message[]> = {};
      for (const [k, list] of Object.entries(s.sent)) {
        const rest = list.filter((m) => m.clientId !== clientId);
        if (rest.length) sent[k] = rest;
      }
      return { sent };
    });

  const markPending = (clientId: string, patch: Partial<Message>) =>
    set((s) => ({ sent: Object.fromEntries(Object.entries(s.sent).map(([k, list]) => [k, list.map((m) => (m.clientId === clientId ? { ...m, ...patch } : m))])) }));

  /** Creates the server conversation behind a placeholder (once), then tells the UI its real id. */
  const resolveConversation = (id: string): Promise<string> => {
    if (!isPendingConversation(id)) return Promise.resolve(id);
    const known = get().resolved[id];
    if (known) return Promise.resolve(known);
    let p = resolving.get(id);
    if (!p) {
      const info = get().created.find((c) => c.id === id);
      const others = (info?.participants ?? []).filter((u) => u.id !== getMyId());
      p = (async () => {
        if (!info || others.length === 0) throw new Error('Conversation not found');
        const dto = info.kind === 'direct' ? await messagesApi.openDirect(others[0].id) : await messagesApi.createGroup(info.title ?? 'New group', others.map((u) => u.id));
        putConversation(dto);
        queryClient.setQueryData<Message[]>(['thread', dto.id], (list) => list ?? []);
        set((s) => ({
          resolved: { ...s.resolved, [id]: dto.id },
          created: s.created.filter((c) => c.id !== id),
          // Anything already written in the placeholder thread moves with it.
          sent: s.sent[id] ? { ...Object.fromEntries(Object.entries(s.sent).filter(([k]) => k !== id)), [dto.id]: [...(s.sent[dto.id] ?? []), ...s.sent[id].map((m) => ({ ...m, conversationId: dto.id }))] } : s.sent,
        }));
        conversationsChanged();
        return dto.id;
      })();
      resolving.set(id, p);
      void p.catch(() => resolving.delete(id));
    }
    return p;
  };

  interface Draft {
    attachment?: MessageAttachment;
    /** Set once a local photo has been uploaded, so a retry does not upload it again. */
    mediaId?: string;
  }

  const outbox = createOutbox<MessageDto, Draft>({
    resolveConversation,
    isRetryable: (e) => isHttpError(e) && e.isRetryable,
    send: async (conversationId, item) => {
      const draft = item.attachment;
      let attachment = toAttachmentInput(draft?.attachment);
      if (draft?.attachment?.kind === 'image') {
        if (draft.mediaId) attachment = { kind: 'image', mediaId: draft.mediaId };
        else if (isLocalUri(draft.attachment.media.uri)) {
          const uploaded = await uploadLocalFile(draft.attachment.media.uri as string, 'message');
          draft.mediaId = uploaded.id;
          attachment = { kind: 'image', mediaId: uploaded.id };
        }
      }
      if (attachment === null) throw new Error('This item cannot be sent');
      return messagesApi.send(conversationId, { clientId: item.clientId, text: item.text, attachment: attachment ?? undefined });
    },
    onSent: (item, dto) => {
      const m = mapMessage(dto);
      upsertMessage(m);
      dropPending(item.clientId);
      patchConversation(m.conversationId, (c) => ({ ...c, lastMessage: m, isRequest: false }));
      conversationsChanged();
    },
    onFailed: (item, e) => {
      markPending(item.clientId, { pending: false, failed: true });
      const code = isHttpError(e) ? e.code : '';
      toast(
        code === 'blocked' || code === 'request_declined' || code === 'messages_not_allowed'
          ? 'This person is not accepting messages from you'
          : isHttpError(e) && !e.isNetwork && e.message
            ? e.message
            : 'Message not sent. Tap it to try again.',
        'danger',
      );
    },
  });

  /** Kept so a failed message can be retried with the same clientId. */
  const drafts = new Map<string, OutboxItem<Draft>>();

  const sendFocus = (id: string) => void realtime.request('conversation:focus', { conversationId: id }).catch(() => undefined);

  /* ── realtime events ── */
  realtime.on('message:new', (m: { conversationId: string; isRequest: boolean; message: MessageDto }) => {
    const msg = mapMessage(m.message);
    const mine = msg.senderId === getMyId();
    if (msg.clientId) dropPending(msg.clientId);
    upsertMessage(msg);
    const known = queryClient.getQueryData<Conversation[]>(['conversations'])?.some((c) => c.id === m.conversationId);
    if (known) {
      const open = focused === m.conversationId;
      patchConversation(m.conversationId, (c) => ({ ...c, lastMessage: msg, unreadCount: mine || msg.system || open ? c.unreadCount : c.unreadCount + 1 }));
    }
    if (!known || m.isRequest) conversationsChanged();
    if (!mine && !msg.system) {
      if (focused === m.conversationId) void messagesApi.read(m.conversationId).catch(() => undefined);
      else void realtime.request('message:delivered', { conversationId: m.conversationId }).catch(() => undefined);
    }
  });
  const bumpStatus = (status: 'delivered' | 'read') => (m: { conversationId: string; userId: string; deliveredAt?: string; readAt?: string }) => {
    if (m.userId === getMyId()) {
      if (status === 'read') patchConversation(m.conversationId, (c) => ({ ...c, unreadCount: 0 }));
      return;
    }
    const upTo = new Date(m.readAt ?? m.deliveredAt ?? Date.now()).getTime();
    queryClient.setQueryData<Message[]>(['thread', m.conversationId], (list) =>
      list?.map((x) => (x.senderId === getMyId() && new Date(x.createdAt).getTime() <= upTo && x.status !== 'read' && (status === 'read' || x.status === 'sent') ? { ...x, status } : x)),
    );
  };
  realtime.on('message:delivered', bumpStatus('delivered'));
  realtime.on('message:read', bumpStatus('read'));
  realtime.on('message:deleted', (m: { conversationId: string; messageId: string }) => {
    queryClient.setQueryData<Message[]>(['thread', m.conversationId], (list) => list?.filter((x) => x.id !== m.messageId));
    conversationsChanged();
  });
  realtime.on('conversation:updated', conversationsChanged);
  realtime.on('conversation:removed', (m: { conversationId: string }) => {
    queryClient.setQueryData<Conversation[]>(['conversations'], (list) => list?.filter((c) => c.id !== m.conversationId));
  });
  realtime.on('typing', (m: { conversationId: string; userId: string; typing: boolean }) => {
    if (m.userId === getMyId()) return;
    const key = `${m.conversationId}:${m.userId}`;
    const clear = () => {
      typingTimers.delete(key);
      set((s) => ({ typing: { ...s.typing, [m.conversationId]: (s.typing[m.conversationId] ?? []).filter((u) => u !== m.userId) } }));
    };
    const old = typingTimers.get(key);
    if (old) clearTimeout(old);
    if (!m.typing) return clear();
    set((s) => ({ typing: { ...s.typing, [m.conversationId]: [...new Set([...(s.typing[m.conversationId] ?? []), m.userId])] } }));
    typingTimers.set(key, setTimeout(clear, TYPING_TTL_MS));
  });
  // After a reconnect: say again which thread is open, and catch up on anything missed while offline.
  realtime.onReady(() => {
    if (focused) {
      sendFocus(focused);
      void queryClient.invalidateQueries({ queryKey: ['thread', focused] });
    }
    conversationsChanged();
  });

  return {
    resolved: {},
    typing: {},

    send: (conversationId, input) => {
      const clientId = uid('cm');
      const message: Message = {
        id: `local_${clientId}`,
        conversationId,
        senderId: getMyId(),
        createdAt: new Date().toISOString(),
        text: input.text?.trim() || undefined,
        attachment: input.attachment,
        status: 'sent',
        clientId,
        pending: true,
      };
      if (!message.text && !message.attachment) return message;
      const sendable = toAttachmentInput(input.attachment);
      const localPhoto = input.attachment?.kind === 'image' && isLocalUri(input.attachment.media.uri);
      if (sendable === null && !localPhoto) {
        // e.g. a bundled sample image: it does not exist on the server, so it cannot be sent.
        toast('This item can’t be sent', 'danger');
        return { ...message, pending: false, failed: true };
      }
      set((s) => ({ sent: { ...s.sent, [conversationId]: [...(s.sent[conversationId] ?? []), message] } }));
      const item: OutboxItem<Draft> = { clientId, conversationId, text: message.text, attachment: input.attachment ? { attachment: input.attachment } : undefined };
      drafts.set(clientId, item);
      void outbox.enqueue(item).then(() => {
        if (!Object.values(get().sent).some((list) => list.some((m) => m.clientId === clientId))) drafts.delete(clientId);
      });
      return message;
    },
    retry: (clientId: string) => {
      const item = drafts.get(clientId);
      if (!item) return;
      markPending(clientId, { pending: true, failed: false });
      void outbox.enqueue(item);
    },
    discard: (clientId: string) => {
      drafts.delete(clientId);
      dropPending(clientId);
    },
    markRead: (conversationId) => {
      if (isPendingConversation(conversationId)) return;
      const c = queryClient.getQueryData<Conversation[]>(['conversations'])?.find((x) => x.id === conversationId);
      if (c && c.unreadCount === 0) return;
      patchConversation(conversationId, (x) => ({ ...x, unreadCount: 0 }));
      void messagesApi.read(conversationId).catch(() => undefined);
    },
    toggleMute: (conversationId) => {
      const c = queryClient.getQueryData<Conversation[]>(['conversations'])?.find((x) => x.id === conversationId);
      const muted = !c?.muted;
      patchConversation(conversationId, (x) => ({ ...x, muted }));
      void messagesApi.update(conversationId, { muted }).catch((e) => {
        patchConversation(conversationId, (x) => ({ ...x, muted: !muted }));
        toast(isHttpError(e) && e.message ? e.message : 'Could not change mute', 'danger');
      });
    },
    answerRequest: (conversationId, answer) => {
      set((s) => ({ requests: { ...s.requests, [conversationId]: answer } }));
      const call = answer === 'accepted' ? messagesApi.accept(conversationId).then(() => undefined) : messagesApi.decline(conversationId);
      void call
        .catch((e) => toast(isHttpError(e) && e.message ? e.message : 'Could not answer the request', 'danger'))
        .finally(() => {
          conversationsChanged();
          // Drop the optimistic answer once the server list has been reloaded.
          setTimeout(() => set((s) => ({ requests: Object.fromEntries(Object.entries(s.requests).filter(([k]) => k !== conversationId)) })), 4000);
        });
    },
    startDirect: (user: UserSummary, existing: Conversation[]) => {
      const all = [...(queryClient.getQueryData<Conversation[]>(['conversations']) ?? []), ...existing, ...get().created];
      const found = all.find((c) => c.kind === 'direct' && c.participants.some((p) => p.id === user.id));
      if (found) return found.id;
      const id = `pending:direct:${user.id}`;
      const real = get().resolved[id];
      if (real) return real;
      const conversation: Conversation = {
        id,
        kind: 'direct',
        participants: [getMeSummary(), user],
        lastMessage: { id: `empty_${id}`, conversationId: id, senderId: '', createdAt: new Date().toISOString(), text: 'No messages yet', status: 'read', system: true },
        unreadCount: 0,
      };
      set((s) => ({ created: [conversation, ...s.created] }));
      return id;
    },
    startGroup: (title, users) => {
      const id = `pending:group:${uid('g')}`;
      const conversation: Conversation = {
        id,
        kind: 'group',
        title: title.trim() || 'New group',
        participants: [getMeSummary(), ...users],
        lastMessage: { id: `empty_${id}`, conversationId: id, senderId: '', createdAt: new Date().toISOString(), text: 'No messages yet', status: 'read', system: true },
        unreadCount: 0,
      };
      set((s) => ({ created: [conversation, ...s.created] }));
      return id;
    },
    resolveConversation,
    focus: (conversationId: string) => {
      if (isPendingConversation(conversationId)) return;
      focused = conversationId;
      sendFocus(conversationId);
      if (focusTimer) clearInterval(focusTimer);
      focusTimer = setInterval(() => focused && sendFocus(focused), FOCUS_REFRESH_MS);
    },
    blur: (conversationId: string) => {
      if (focused !== conversationId) return;
      focused = null;
      if (focusTimer) clearInterval(focusTimer);
      focusTimer = null;
      void realtime.request('conversation:blur', { conversationId }).catch(() => undefined);
      void realtime.request('typing', { conversationId, typing: false }).catch(() => undefined);
    },
    setTyping: (conversationId: string, typing: boolean) => {
      if (isPendingConversation(conversationId)) return;
      const now = Date.now();
      if (typing && now - lastTypingSent < 3000) return;
      lastTypingSent = typing ? now : 0;
      void realtime.request('typing', { conversationId, typing }).catch(() => undefined);
    },
    reset: () => {
      drafts.clear();
      resolving.clear();
      set({ sent: {}, read: {}, muted: {}, requests: {}, created: [], resolved: {}, typing: {} });
    },
  };
}
