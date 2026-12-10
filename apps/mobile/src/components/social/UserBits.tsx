import React, { useState } from 'react';
import { Share, View, type StyleProp, type ViewStyle } from 'react-native';
import { useConversations } from '../../hooks/queries';
import { isLiveMode } from '../../config/runtime';
import { useAppNavigation } from '../../navigation/types';
import { socialApi } from '../../services/http/social';
import { useMessageStore } from '../../stores/messageStore';
import { useIsFollowing, useIsRequested, useSocialStore } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { MessageAttachment, User, UserSummary } from '../../types/models';
import { formatCount } from '../../utils/format';
import { Avatar, UserName } from '../ui/Avatar';
import { Button, PressableScale } from '../ui/Buttons';
import { Icon } from '../ui/Icon';
import { BottomSheet } from '../ui/Overlays';
import { Text } from '../ui/Text';
import { isMe } from '../../stores/authStore';

/** Follow / Following / Requested button wired to the social store. */
export function FollowButton({ user, size = 'sm', full }: { user: Pick<UserSummary, 'id' | 'name'> & { isPrivate?: boolean }; size?: 'sm' | 'md'; full?: boolean }) {
  const following = useIsFollowing(user.id);
  const requested = useIsRequested(user.id);
  const toggle = useSocialStore((s) => s.toggleFollow);
  if (isMe(user.id)) return null;
  const label = following ? 'Following' : requested ? 'Requested' : 'Follow';
  return (
    <Button
      label={label}
      size={size}
      full={full}
      variant={following || requested ? 'secondary' : 'primary'}
      onPress={() => {
        toggle(user.id, user.isPrivate);
        if (!following && !requested) toast(user.isPrivate ? `Follow request sent to ${user.name}` : `You are now following ${user.name}`, 'success');
      }}
      accessibilityLabel={`${label} ${user.name}`}
    />
  );
}

interface UserRowProps {
  user: UserSummary & Partial<Pick<User, 'bio' | 'followers' | 'isPrivate' | 'location'>>;
  subtitle?: string;
  right?: React.ReactNode;
  showFollow?: boolean;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}

/** Avatar + name + handle row. Opens the user's profile by default. */
export function UserRow({ user, subtitle, right, showFollow, onPress, style }: UserRowProps) {
  const t = useTheme();
  const nav = useAppNavigation();
  const open = onPress ?? (() => nav.push('UserProfile', { userId: user.id }));
  return (
    <PressableScale onPress={open} scaleTo={0.99} style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: t.spacing.lg, paddingVertical: 10 }, style]}>
      <Avatar user={user} size={46} />
      <View style={{ flex: 1 }}>
        <UserName user={user} variant="title" />
        <Text variant="bodySm" color="textSecondary" numberOfLines={1}>
          {subtitle ?? `@${user.username}${user.followers !== undefined ? ` · ${formatCount(user.followers)} followers` : ''}`}
        </Text>
      </View>
      {right ?? (showFollow ? <FollowButton user={user} /> : null)}
    </PressableScale>
  );
}

interface ShareSheetProps {
  visible: boolean;
  onClose: () => void;
  /** What is sent when the user picks a conversation. */
  attachment: MessageAttachment;
  /** Text handed to the system share sheet. */
  shareText: string;
  title?: string;
}

/** Share a post, activity or group: send it into a conversation or hand off to the system share sheet. */
export function ShareSheet({ visible, onClose, attachment, shareText, title = 'Share' }: ShareSheetProps) {
  const t = useTheme();
  const { conversations } = useConversations();
  const send = useMessageStore((s) => s.send);
  const [sentTo, setSentTo] = useState<Record<string, boolean>>({});

  const close = () => {
    setSentTo({});
    onClose();
  };
  /** Live mode: the server keeps the post's share count. */
  const countShare = (channel: 'message' | 'external') => {
    if (isLiveMode && attachment.kind === 'post') void socialApi.share(attachment.postId, channel).catch(() => undefined);
  };

  return (
    <BottomSheet visible={visible} onClose={close} title={title} subtitle="Send in a message or share outside the app" scroll>
      <View style={{ paddingBottom: 8 }}>
        {conversations.slice(0, 6).map((c) => {
          const other = c.participants.find((p) => !isMe(p.id)) ?? c.participants[0];
          const name = c.title ?? other.name;
          const done = !!sentTo[c.id];
          return (
            <View key={c.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: t.spacing.lg, paddingVertical: 8 }}>
              <Avatar user={c.kind === 'direct' ? other : { name, avatarSeed: name.length * 7 }} size={42} />
              <View style={{ flex: 1 }}>
                <Text variant="bodyMedium" numberOfLines={1}>
                  {name}
                </Text>
                <Text variant="caption" color="textMuted">
                  {c.kind === 'direct' ? `@${other.username}` : c.kind === 'ride' ? 'Ride chat' : `${c.participants.length} members`}
                </Text>
              </View>
              <Button
                label={done ? 'Sent' : 'Send'}
                size="sm"
                variant={done ? 'secondary' : 'primary'}
                icon={done ? 'checkmark' : undefined}
                disabled={done}
                onPress={() => {
                  send(c.id, { attachment });
                  countShare('message');
                  setSentTo((s) => ({ ...s, [c.id]: true }));
                  toast(`Sent to ${name}`, 'success');
                }}
              />
            </View>
          );
        })}
        <View style={{ height: 1, backgroundColor: t.colors.border, marginVertical: 8 }} />
        <PressableScale
          scaleTo={0.99}
          onPress={() => {
            close();
            Share.share({ message: shareText })
              .then((r) => {
                if (r.action === Share.sharedAction) countShare('external');
              })
              .catch(() => undefined);
          }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: t.spacing.lg, height: 54 }}
        >
          <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="share-outline" size={18} />
          </View>
          <Text variant="bodyMedium">Share via…</Text>
        </PressableScale>
      </View>
    </BottomSheet>
  );
}
