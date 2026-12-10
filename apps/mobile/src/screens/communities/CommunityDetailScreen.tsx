import React, { useState } from 'react';
import { FlatList, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar, Badge, Button, ConfirmDialog, EmptyState, IconButton, ListingImage, LoadingState, PostCard, Text, communityMeta } from '../../components';
import { useCommunity, useCommunityMembership, useCommunityPosts } from '../../hooks/explore';
import type { ScreenProps } from '../../navigation/types';
import { errorMessage } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';

export function CommunityDetailScreen({ navigation, route }: ScreenProps<'CommunityDetail'>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { ref } = route.params;
  const q = useCommunity(ref);
  const c = q.data;
  const canSeePosts = !!c && (!c.isPrivate || c.viewer.status === 'member');
  const posts = useCommunityPosts(ref, canSeePosts);
  const { join, leave } = useCommunityMembership(ref);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const back = (
    <IconButton
      icon="chevron-back"
      onPress={() => navigation.goBack()}
      accessibilityLabel="Go back"
      background={c ? 'rgba(0,0,0,0.45)' : undefined}
      color={c ? '#FFFFFF' : undefined}
      style={{ position: 'absolute', top: insets.top + 6, left: 10 }}
    />
  );

  if (!c) {
    return (
      <View style={{ flex: 1, backgroundColor: t.colors.bg, paddingTop: insets.top + 56 }}>
        {q.isLoading ? <LoadingState /> : <EmptyState icon="people-outline" title="Community not found" message="It may be private or no longer exist." action="Retry" onAction={() => void q.refetch()} />}
        {back}
      </View>
    );
  }

  const status = c.viewer.status;
  const isOwner = c.viewer.role === 'owner';
  const busy = join.isPending || leave.isPending;
  const doJoin = () =>
    join.mutate(undefined, {
      onSuccess: (r) => toast(r.viewer.status === 'pending' ? 'Request sent to the moderators' : `You joined ${c.name}`, 'success'),
      onError: (e) => toast(errorMessage(e, 'Could not join. Try again.'), 'danger'),
    });
  const doLeave = () =>
    leave.mutate(undefined, {
      onSuccess: () => toast(status === 'pending' ? 'Request cancelled' : `You left ${c.name}`),
      onError: (e) => toast(errorMessage(e, 'Could not leave. Try again.'), 'danger'),
    });

  const header = (
    <View>
      <ListingImage uri={c.cover?.uri ?? c.cover?.thumbnailUri} width={width} height={Math.round(width * 0.5) + insets.top * 0.5} icon="people-outline" />
      <View style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.lg }}>
        <Text variant="h2">{c.name}</Text>
        <Text variant="bodySm" color="textSecondary" style={{ marginTop: 2 }}>
          {communityMeta(c)}
        </Text>
        {c.description ? (
          <Text variant="body" style={{ marginTop: 10 }}>
            {c.description}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 }}>
          <Avatar user={{ name: c.owner.name, avatarSeed: c.owner.avatarSeed ?? 0, avatarUri: c.owner.avatarUri ?? undefined }} size={24} />
          <Text variant="caption" color="textSecondary">
            Started by @{c.owner.username}
          </Text>
        </View>
        <View style={{ marginTop: 14 }}>
          {isOwner ? (
            <Badge label="You own this community" tone="accent" icon="shield-checkmark-outline" />
          ) : status === 'member' ? (
            <Button label="Joined" icon="checkmark" variant="secondary" full loading={busy} onPress={() => setConfirmLeave(true)} />
          ) : status === 'pending' ? (
            <Button label="Requested · Cancel" variant="secondary" full loading={busy} onPress={doLeave} />
          ) : (
            <Button label={c.isPrivate ? 'Request to join' : 'Join community'} icon="people" full loading={busy} onPress={doJoin} />
          )}
        </View>
      </View>
      <Text variant="h3" style={{ paddingHorizontal: t.spacing.lg, marginTop: t.spacing.xxl, marginBottom: 6 }}>
        Posts
      </Text>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <FlatList
        data={canSeePosts ? posts.posts : []}
        keyExtractor={(p) => p.id}
        ListHeaderComponent={header}
        renderItem={({ item }) => <PostCard post={item} />}
        contentContainerStyle={{ paddingBottom: 32 }}
        ListEmptyComponent={
          !canSeePosts ? (
            <EmptyState icon="lock-closed-outline" title="Private community" message="Join to see what members share." />
          ) : posts.isLoading ? (
            <LoadingState />
          ) : posts.isError ? (
            <EmptyState icon="cloud-offline-outline" title="Couldn't load posts" action="Retry" onAction={() => void posts.refetch()} />
          ) : (
            <EmptyState icon="chatbubbles-outline" title="No posts yet" message="Posts members share with this community appear here." />
          )
        }
      />
      {back}
      <ConfirmDialog
        visible={confirmLeave}
        title={`Leave ${c.name}?`}
        message={c.isPrivate ? "You'll need to request again to rejoin." : 'You can join again any time.'}
        confirmLabel="Leave"
        cancelLabel="Stay"
        danger
        onCancel={() => setConfirmLeave(false)}
        onConfirm={() => {
          setConfirmLeave(false);
          doLeave();
        }}
      />
    </View>
  );
}
