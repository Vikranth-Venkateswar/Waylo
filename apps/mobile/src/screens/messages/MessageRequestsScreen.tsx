import React from 'react';
import { FlatList, View } from 'react-native';
import { Avatar, Banner, Button, EmptyState, Header, LoadingState, PressableScale, Screen, Text, UserName } from '../../components';
import { useConversations } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { useMessageStore } from '../../stores/messageStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { timeAgo } from '../../utils/format';
import { messagePreview, otherParticipant } from './messageBits';

export function MessageRequestsScreen({ navigation }: ScreenProps<'MessageRequests'>) {
  const t = useTheme();
  const { requests, isLoading } = useConversations();
  const answer = useMessageStore((s) => s.answerRequest);

  return (
    <Screen>
      <Header title="Message requests" subtitle={requests.length > 0 ? `${requests.length} pending` : undefined} />
      <FlatList
        data={requests}
        keyExtractor={(c) => c.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 32 }}
        ListHeaderComponent={
          <Banner
            tone="info"
            icon="shield-checkmark-outline"
            text="These are from people you don't follow. They won't know you've seen a request until you accept it. Control who can send requests in Settings → Privacy."
            action="Privacy settings"
            onAction={() => navigation.navigate('PrivacySettings')}
            style={{ marginHorizontal: t.spacing.lg, marginBottom: 8, marginTop: 4 }}
          />
        }
        ListEmptyComponent={isLoading ? <LoadingState /> : <EmptyState icon="mail-open-outline" title="No message requests" message="New requests from people you don't follow will appear here." />}
        renderItem={({ item: c }) => {
          const other = otherParticipant(c);
          return (
            <View style={{ paddingHorizontal: t.spacing.lg, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.colors.border }}>
              <PressableScale
                onPress={() => navigation.navigate('Chat', { conversationId: c.id })}
                scaleTo={0.99}
                accessibilityLabel={`Open request from ${other.name}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
              >
                <Avatar user={other} size={48} />
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <UserName user={other} variant="title" />
                    <View style={{ flex: 1 }} />
                    <Text variant="caption" color="textMuted">
                      {timeAgo(c.lastMessage.createdAt)}
                    </Text>
                  </View>
                  <Text variant="bodySm" color="textSecondary" numberOfLines={2} style={{ marginTop: 2 }}>
                    {messagePreview(c.lastMessage, c)}
                  </Text>
                </View>
              </PressableScale>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 12, marginLeft: 60 }}>
                <Button
                  label="Decline"
                  size="sm"
                  variant="secondary"
                  style={{ flex: 1 }}
                  onPress={() => {
                    answer(c.id, 'declined');
                    toast(`Request from ${other.name} declined`);
                  }}
                />
                <Button
                  label="Accept"
                  size="sm"
                  style={{ flex: 1 }}
                  onPress={() => {
                    answer(c.id, 'accepted');
                    toast(`${other.name} moved to your inbox`, 'success');
                  }}
                />
              </View>
            </View>
          );
        }}
      />
    </Screen>
  );
}
