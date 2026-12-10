import React, { useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ActionSheet,
  Chip,
  ChipRow,
  EmptyState,
  Icon,
  IconButton,
  PressableScale,
  SearchBar,
  Skeleton,
  Text,
  type ActionSheetOption,
} from '../../components';
import { useConversations } from '../../hooks/queries';
import { useAppNavigation } from '../../navigation/types';
import { useMessageStore } from '../../stores/messageStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { Conversation } from '../../types/models';
import { timeAgo } from '../../utils/format';
import { ConversationAvatar, conversationTitle, messagePreview, otherParticipant } from './messageBits';

type Filter = 'all' | 'direct' | 'group' | 'ride';

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'direct', label: 'Direct' },
  { value: 'group', label: 'Groups' },
  { value: 'ride', label: 'Rides' },
];

export function InboxScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const nav = useAppNavigation();
  const { conversations, requests, isLoading } = useConversations();
  const toggleMute = useMessageStore((s) => s.toggleMute);
  const markRead = useMessageStore((s) => s.markRead);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [menuFor, setMenuFor] = useState<Conversation | null>(null);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conversations.filter((c) => {
      if (filter !== 'all' && c.kind !== filter) return false;
      if (!q) return true;
      return (
        conversationTitle(c).toLowerCase().includes(q) ||
        c.participants.some((p) => p.username.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)) ||
        (c.lastMessage.text ?? '').toLowerCase().includes(q)
      );
    });
  }, [conversations, query, filter]);

  const requestUnread = requests.reduce((n, c) => n + c.unreadCount, 0);

  const menuOptions: ActionSheetOption[] = menuFor
    ? [
        {
          label: menuFor.muted ? 'Unmute conversation' : 'Mute conversation',
          icon: menuFor.muted ? 'notifications-outline' : 'notifications-off-outline',
          onPress: () => {
            toggleMute(menuFor.id);
            toast(menuFor.muted ? 'Conversation unmuted' : 'Conversation muted');
          },
        },
        ...(menuFor.unreadCount > 0
          ? [{ label: 'Mark as read', icon: 'checkmark-done-outline' as const, onPress: () => markRead(menuFor.id) }]
          : []),
        ...(menuFor.kind === 'ride' && menuFor.groupId
          ? [
              {
                label: 'Open group ride',
                icon: 'people-outline' as const,
                onPress: () => nav.navigate('GroupDashboard', { groupId: menuFor.groupId! }),
              },
            ]
          : []),
        ...(menuFor.kind === 'direct'
          ? [
              {
                label: 'View profile',
                icon: 'person-outline' as const,
                onPress: () => nav.navigate('UserProfile', { userId: otherParticipant(menuFor).id }),
              },
            ]
          : []),
      ]
    : [];

  const header = (
    <View>
      <View style={{ paddingHorizontal: t.spacing.lg }}>
        <SearchBar value={query} onChangeText={setQuery} placeholder="Search messages" />
      </View>
      <ChipRow style={{ marginTop: 12 }}>
        {FILTERS.map((f) => (
          <Chip key={f.value} label={f.label} size="sm" selected={filter === f.value} onPress={() => setFilter(f.value)} />
        ))}
      </ChipRow>
      {requests.length > 0 ? (
        <PressableScale
          onPress={() => nav.navigate('MessageRequests')}
          scaleTo={0.99}
          accessibilityLabel={`Message requests, ${requests.length}`}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            marginHorizontal: t.spacing.lg,
            marginTop: 14,
            padding: 12,
            borderRadius: t.radius.md,
            backgroundColor: t.colors.surface,
            borderWidth: 1,
            borderColor: t.colors.border,
          }}
        >
          <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.colors.infoSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="mail-unread-outline" size={20} color="info" />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="title">Message requests</Text>
            <Text variant="bodySm" color="textSecondary" numberOfLines={1}>
              {requests.length} from people you don't follow
            </Text>
          </View>
          {requestUnread > 0 ? (
            <View style={{ minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: t.colors.info, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: 11, color: '#FFFFFF' }}>{requestUnread}</Text>
            </View>
          ) : null}
          <Icon name="chevron-forward" size={16} color="textMuted" />
        </PressableScale>
      ) : null}
      <View style={{ height: 8 }} />
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg, paddingTop: insets.top }}>
      <View style={{ height: 54, flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.spacing.xs }}>
        <IconButton icon="chevron-back" onPress={() => nav.goBack()} accessibilityLabel="Back" size={44} />
        <Text variant="h2" style={{ flex: 1 }}>
          Messages
        </Text>
        <IconButton icon="create-outline" onPress={() => nav.navigate('NewMessage')} accessibilityLabel="New message" size={44} />
      </View>

      {isLoading ? (
        <View style={{ padding: t.spacing.lg, gap: 18 }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Skeleton width={52} height={52} radius={26} />
              <View style={{ flex: 1, gap: 8 }}>
                <Skeleton width="50%" height={14} />
                <Skeleton width="80%" height={12} />
              </View>
            </View>
          ))}
        </View>
      ) : (
        <FlatList
          data={list}
          keyExtractor={(c) => c.id}
          ListHeaderComponent={header}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 24 }}
          ListEmptyComponent={
            <EmptyState
              icon="chatbubbles-outline"
              title={query || filter !== 'all' ? 'No conversations found' : 'No messages yet'}
              message={query || filter !== 'all' ? 'Try a different search or filter.' : 'Start a conversation with riders, runners and friends.'}
              action="New message"
              onAction={() => nav.navigate('NewMessage')}
            />
          }
          renderItem={({ item: c }) => {
            const unread = c.unreadCount > 0;
            return (
              <PressableScale
                onPress={() => nav.navigate('Chat', { conversationId: c.id })}
                onLongPress={() => setMenuFor(c)}
                scaleTo={0.99}
                accessibilityLabel={`Conversation with ${conversationTitle(c)}${unread ? `, ${c.unreadCount} unread` : ''}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: t.spacing.lg, paddingVertical: 10 }}
              >
                <ConversationAvatar conversation={c} />
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text variant="title" numberOfLines={1} style={{ flexShrink: 1 }}>
                      {conversationTitle(c)}
                    </Text>
                    {c.kind === 'direct' && otherParticipant(c).isVerified ? <Icon name="checkmark-circle" size={14} color="info" /> : null}
                    {c.muted ? <Icon name="notifications-off" size={13} color="textMuted" /> : null}
                    <View style={{ flex: 1 }} />
                    <Text variant="caption" color={unread ? 'accent' : 'textMuted'}>
                      {timeAgo(c.lastMessage.createdAt)}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }}>
                    <Text variant={unread ? 'label' : 'bodySm'} color={unread ? 'text' : 'textSecondary'} numberOfLines={1} style={{ flex: 1 }}>
                      {messagePreview(c.lastMessage, c)}
                    </Text>
                    {unread ? (
                      <View
                        style={{
                          minWidth: 20,
                          height: 20,
                          borderRadius: 10,
                          paddingHorizontal: 6,
                          backgroundColor: c.muted ? t.colors.borderStrong : t.colors.primary,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: 11, lineHeight: 14, color: c.muted ? t.colors.text : t.colors.onPrimary }}>{c.unreadCount}</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              </PressableScale>
            );
          }}
        />
      )}

      <ActionSheet visible={!!menuFor} onClose={() => setMenuFor(null)} title={menuFor ? conversationTitle(menuFor) : undefined} options={menuOptions} />
    </View>
  );
}
