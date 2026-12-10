import React from 'react';
import { View } from 'react-native';
import { ActivityIcon, Avatar, Icon } from '../../components';
import { useTheme } from '../../theme';
import type { Conversation, Message, UserSummary } from '../../types/models';
import { isMe } from '../../stores/authStore';

/** The other person in a direct conversation (falls back to the first participant). */
export const otherParticipant = (c: Conversation): UserSummary => c.participants.find((p) => !isMe(p.id)) ?? c.participants[0];

export const conversationTitle = (c: Conversation): string => c.title ?? otherParticipant(c).name;

export function conversationSubtitle(c: Conversation): string {
  if (c.kind === 'direct') return `@${otherParticipant(c).username}`;
  if (c.kind === 'ride') return `Ride chat · ${c.participants.length} riders`;
  return `${c.participants.length} members`;
}

/** One-line preview of a message for inbox rows. */
export function messagePreview(m: Message, c: Conversation): string {
  let body: string;
  if (m.attachment) {
    body =
      m.attachment.kind === 'image'
        ? 'Sent a photo'
        : m.attachment.kind === 'post'
          ? 'Shared a post'
          : m.attachment.kind === 'activity'
            ? 'Shared an activity'
            : 'Shared a group';
  } else {
    body = m.text ?? '';
  }
  if (m.system) return body;
  if (isMe(m.senderId)) return `You: ${body}`;
  if (c.kind !== 'direct') {
    const sender = c.participants.find((p) => p.id === m.senderId);
    if (sender) return `${sender.name.split(' ')[0]}: ${body}`;
  }
  return body;
}

/** Avatar for a conversation: the person, or a group glyph with a ride marker. */
export function ConversationAvatar({ conversation: c, size = 52 }: { conversation: Conversation; size?: number }) {
  const t = useTheme();
  if (c.kind === 'direct') return <Avatar user={otherParticipant(c)} size={size} />;
  const others = c.participants.filter((p) => !isMe(p.id));
  const a = others[0] ?? c.participants[0];
  const b = others[1];
  const small = size * 0.66;
  return (
    <View style={{ width: size, height: size }}>
      {b ? (
        <>
          <View style={{ position: 'absolute', top: 0, right: 0 }}>
            <Avatar user={b} size={small} />
          </View>
          <View style={{ position: 'absolute', bottom: 0, left: 0, borderRadius: small, borderWidth: 2, borderColor: t.colors.bg }}>
            <Avatar user={a} size={small} />
          </View>
        </>
      ) : (
        <Avatar user={a} size={size} />
      )}
      {c.kind === 'ride' ? (
        <View
          style={{
            position: 'absolute',
            right: -2,
            bottom: -2,
            width: size * 0.42,
            height: size * 0.42,
            borderRadius: size * 0.21,
            backgroundColor: t.colors.primary,
            borderWidth: 2,
            borderColor: t.colors.bg,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <ActivityIcon type="motorcycle" size={size * 0.24} color={t.colors.onPrimary} />
        </View>
      ) : c.kind === 'group' ? (
        <View
          style={{
            position: 'absolute',
            right: -2,
            bottom: -2,
            width: size * 0.38,
            height: size * 0.38,
            borderRadius: size * 0.19,
            backgroundColor: t.colors.surfaceAlt,
            borderWidth: 2,
            borderColor: t.colors.bg,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="people" size={size * 0.2} color="textSecondary" />
        </View>
      ) : null}
    </View>
  );
}
