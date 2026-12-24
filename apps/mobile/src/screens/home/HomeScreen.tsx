import { useScrollToTop } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useCallback, useMemo, useRef } from 'react';
import { FlatList, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ActivityIcon,
  AdCard,
  Avatar,
  AvatarStack,
  Badge,
  EmptyState,
  FollowButton,
  Icon,
  IconButton,
  Logo,
  MediaView,
  PostCard,
  PressableScale,
  recordAdImpression,
  RouteThumb,
  SectionHeader,
  Skeleton,
  Text,
  UserName,
} from '../../components';
import { liveStreamingEnabled } from '../../config/runtime';
import { useFeedAds, useHomeFeed, useMyGroups, useNotifications, useReels, useStories, useStoryAd, useSuggestedUsers, useUnreadMessageCount } from '../../hooks/queries';
import { useAppNavigation } from '../../navigation/types';
import { useMe } from '../../stores/authStore';
import { useSocialStore } from '../../stores/socialStore';
import { useTheme, type Theme } from '../../theme';
import type { Group, Post, SponsoredAd, Story, User } from '../../types/models';
import { formatCount, formatDistance } from '../../utils/format';
import { downsample } from '../../utils/geo';

type FeedItem =
  | { key: string; type: 'post'; post: Post }
  | { key: string; type: 'ad'; ad: SponsoredAd }
  | { key: string; type: 'live'; group: Group }
  | { key: string; type: 'suggested' }
  | { key: string; type: 'reels' };

// An ad counts as shown only once most of it has been on screen for a moment.
const VIEWABILITY = { itemVisiblePercentThreshold: 60, minimumViewTime: 800 };
function onViewable({ viewableItems }: { viewableItems: { isViewable: boolean; item: FeedItem }[] }) {
  for (const v of viewableItems) if (v.isViewable && v.item.type === 'ad') recordAdImpression(v.item.ad.id);
}

/** Card surface for pressable rows: soft shadow in light mode, hairline in dark mode (same as `Card`). */
function cardSurface(t: Theme) {
  return {
    backgroundColor: t.colors.surface,
    borderRadius: t.radius.lg,
    borderWidth: 1,
    borderColor: t.dark ? t.colors.border : t.colors.cardBorder,
    ...(t.dark ? null : t.shadow.card),
  };
}

function StoriesBar({ stories }: { stories: Story[] }) {
  const t = useTheme();
  const nav = useAppNavigation();
  const me = useMe();
  const viewed = useSocialStore((s) => s.viewedStories);
  // My own story lives in the first bubble; everyone else's follows, unseen first.
  const mine = stories.find((s) => s.user.id === me.id);
  const ordered = useMemo(
    () => stories.filter((s) => s.user.id !== me.id).sort((a, b) => Number(!!viewed[a.id]) - Number(!!viewed[b.id])),
    [stories, viewed, me.id],
  );
  const addStory = () => nav.navigate('CreatePost', { mode: 'story' });
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: t.spacing.lg, gap: 14, paddingVertical: 10 }}>
      <PressableScale
        onPress={mine ? () => nav.navigate('StoryViewer', { storyId: mine.id }) : addStory}
        scaleTo={0.94}
        accessibilityLabel={mine ? 'View your story' : 'Add to your story'}
        style={{ alignItems: 'center', width: 68 }}
      >
        <View>
          <Avatar user={me} size={64} ring={mine ? (viewed[mine.id] ? 'seen' : 'story') : undefined} />
          <PressableScale
            onPress={addStory}
            scaleTo={0.85}
            hitSlop={8}
            accessibilityLabel="Add to your story"
            style={{ position: 'absolute', right: -2, bottom: -2, width: 24, height: 24, borderRadius: 12, backgroundColor: t.colors.primary, borderWidth: 3, borderColor: t.colors.bg, alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name="add" size={14} color={t.colors.onPrimary} />
          </PressableScale>
        </View>
        <Text variant="caption" color="textSecondary" numberOfLines={1} style={{ marginTop: 6 }}>
          Your story
        </Text>
      </PressableScale>
      {ordered.map((s) => (
        <PressableScale key={s.id} onPress={() => nav.navigate('StoryViewer', { storyId: s.id })} scaleTo={0.94} accessibilityLabel={`View ${s.user.name}'s story`} style={{ alignItems: 'center', width: 68 }}>
          <Avatar user={s.user} size={64} ring={viewed[s.id] ? 'seen' : 'story'} />
          <Text variant="caption" color={viewed[s.id] ? 'textMuted' : 'text'} numberOfLines={1} style={{ marginTop: 6 }}>
            {s.user.username.split('.')[0]}
          </Text>
        </PressableScale>
      ))}
    </ScrollView>
  );
}

function LiveGroupCard({ group }: { group: Group }) {
  const t = useTheme();
  const nav = useAppNavigation();
  return (
    <PressableScale
      onPress={() => nav.navigate('GroupLiveMap', { groupId: group.id })}
      scaleTo={0.985}
      accessibilityLabel={`Open live map for ${group.name}`}
      style={{ ...cardSurface(t), marginHorizontal: t.spacing.lg, marginVertical: t.spacing.sm, padding: 14, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}
    >
      <RouteThumb coords={downsample(group.route, 40)} color={t.activityColors[group.activityType]} width={66} height={66} />
      <View style={{ flex: 1 }}>
        <Badge label="Live now" tone="danger" icon="radio" />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}>
          <ActivityIcon type={group.activityType} size={15} />
          <Text variant="title" numberOfLines={1} style={{ flex: 1 }}>
            {group.name}
          </Text>
        </View>
        <Text variant="caption" color="textSecondary" numberOfLines={1}>
          {group.startName} → {group.destinationName} · {formatDistance(group.distanceKm, 0)} km
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 }}>
          <AvatarStack users={group.participants.map((p) => p.user)} size={22} max={4} />
          <Text variant="caption" color="textMuted">
            on the map
          </Text>
        </View>
      </View>
      <LinearGradient colors={t.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="map" size={18} color={t.colors.onPrimary} />
      </LinearGradient>
    </PressableScale>
  );
}

function SuggestedRow({ users }: { users: User[] }) {
  const t = useTheme();
  const nav = useAppNavigation();
  if (users.length === 0) return null;
  return (
    <View style={{ paddingVertical: 14, borderTopWidth: 1, borderBottomWidth: 1, borderColor: t.colors.border, marginBottom: 6 }}>
      <SectionHeader title="Suggested creators" action="Explore" onAction={() => nav.navigate('Main', { screen: 'Explore' })} style={{ paddingHorizontal: t.spacing.lg }} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.xs, gap: 10 }}>
        {users.map((u) => (
          <PressableScale
            key={u.id}
            onPress={() => nav.push('UserProfile', { userId: u.id })}
            scaleTo={0.97}
            accessibilityLabel={`Open ${u.name}'s profile`}
            style={{ ...cardSurface(t), width: 150, padding: 14, alignItems: 'center' }}
          >
            <Avatar user={u} size={60} />
            <View style={{ marginTop: 8, maxWidth: '100%' }}>
              <UserName user={u} />
            </View>
            <Text variant="caption" color="textMuted" numberOfLines={1}>
              {formatCount(u.followers)} followers
            </Text>
            <View style={{ height: 10 }} />
            <FollowButton user={u} />
          </PressableScale>
        ))}
      </ScrollView>
    </View>
  );
}

function ReelsRow({ reels }: { reels: Post[] }) {
  const t = useTheme();
  const nav = useAppNavigation();
  if (reels.length === 0) return null;
  return (
    <View style={{ paddingVertical: 14, borderTopWidth: 1, borderBottomWidth: 1, borderColor: t.colors.border, marginBottom: 6 }}>
      <SectionHeader title="Reels" action="Watch all" onAction={() => nav.navigate('ReelViewer', {})} style={{ paddingHorizontal: t.spacing.lg }} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: t.spacing.lg, gap: 10 }}>
        {reels.map((r) => (
          <PressableScale key={r.id} onPress={() => nav.navigate('ReelViewer', { postId: r.id })} scaleTo={0.97} accessibilityLabel={`Play reel by ${r.author.name}`}>
            <MediaView media={r.media[0]} style={{ width: 132, height: 220 }} radius={t.radius.md} showVideoBadge={false} />
            {/* Dark fade so the white caption stays legible on bright footage. */}
            <LinearGradient
              colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.6)']}
              pointerEvents="none"
              style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 96, borderBottomLeftRadius: t.radius.md, borderBottomRightRadius: t.radius.md }}
            />
            <View style={{ position: 'absolute', left: t.spacing.sm, right: t.spacing.sm, bottom: t.spacing.sm }}>
              <Text variant="caption" color="#FFFFFF" numberOfLines={2} style={{ fontFamily: t.fonts.bodySemi }}>
                {r.caption}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}>
                <Icon name="play" size={11} color="#FFFFFF" />
                <Text variant="caption" color="#FFFFFF" tabular style={{ fontFamily: t.fonts.bodySemi }}>
                  {formatCount(r.viewCount ?? r.likeCount)}
                </Text>
              </View>
            </View>
          </PressableScale>
        ))}
      </ScrollView>
    </View>
  );
}

function FeedSkeleton() {
  const t = useTheme();
  return (
    <View style={{ gap: 18, paddingTop: 8 }}>
      {[0, 1].map((i) => (
        <View key={i} style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: t.spacing.lg }}>
            <Skeleton width={38} height={38} radius={19} />
            <View style={{ gap: 6, flex: 1 }}>
              <Skeleton width="40%" height={12} />
              <Skeleton width="25%" height={10} />
            </View>
          </View>
          <Skeleton height={300} radius={0} />
          <Skeleton width="70%" height={12} style={{ marginHorizontal: t.spacing.lg }} />
        </View>
      ))}
    </View>
  );
}

export function HomeScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const nav = useAppNavigation();
  const { posts, isLoading, refetch, isRefetching } = useHomeFeed();
  const { stories } = useStories();
  const { groups } = useMyGroups();
  const { users: suggested } = useSuggestedUsers();
  const { reels } = useReels();
  const { unreadCount } = useNotifications();
  const unreadMessages = useUnreadMessageCount();
  // Sponsored content (live mode only): labelled cards in this feed and one sponsored story.
  const ads = useFeedAds();
  useStoryAd(); // fetched here so it is ready when the story viewer opens
  const listRef = useRef<FlatList<FeedItem>>(null);
  useScrollToTop(listRef);

  const liveGroup = useMemo(() => groups.find((g) => g.status === 'live'), [groups]);

  const items = useMemo<FeedItem[]>(() => {
    const out: FeedItem[] = [];
    if (liveGroup) out.push({ key: 'live', type: 'live', group: liveGroup });
    posts.forEach((post, i) => {
      out.push({ key: post.id, type: 'post', post });
      if (i === 2) out.push({ key: 'suggested', type: 'suggested' });
      if (i === 5) out.push({ key: 'reels', type: 'reels' });
      // One sponsored card after the 4th post, then one every 8 posts, while there are ads to show.
      const slot = i >= 3 && (i - 3) % 8 === 0 ? (i - 3) / 8 : -1;
      if (slot >= 0 && ads[slot]) out.push({ key: `ad_${ads[slot].id}`, type: 'ad', ad: ads[slot] });
    });
    return out;
  }, [posts, liveGroup, ads]);

  const renderItem = useCallback(
    ({ item }: { item: FeedItem }) => {
      switch (item.type) {
        case 'post':
          return <PostCard post={item.post} />;
        case 'ad':
          return <AdCard ad={item.ad} />;
        case 'live':
          return <LiveGroupCard group={item.group} />;
        case 'suggested':
          return <SuggestedRow users={suggested} />;
        case 'reels':
          return <ReelsRow reels={reels} />;
      }
    },
    [suggested, reels],
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg, paddingTop: insets.top }}>
      <View style={{ height: 54, flexDirection: 'row', alignItems: 'center', paddingLeft: t.spacing.lg, paddingRight: 4 }}>
        <PressableScale onPress={() => listRef.current?.scrollToOffset({ offset: 0, animated: true })} scaleTo={0.97} accessibilityLabel="Scroll to top" style={{ flex: 1 }}>
          <Logo size={24} />
        </PressableScale>
        {liveStreamingEnabled ? <IconButton icon="radio-outline" onPress={() => nav.navigate('LiveHub')} accessibilityLabel="Live" size={44} /> : null}
        <IconButton icon="add-circle-outline" onPress={() => nav.navigate('CreatePost')} accessibilityLabel="Create post" size={44} />
        <IconButton icon="paper-plane-outline" onPress={() => nav.navigate('Inbox')} accessibilityLabel="Messages" badge={unreadMessages > 0 ? unreadMessages : undefined} size={44} />
        <IconButton icon="notifications-outline" onPress={() => nav.navigate('Notifications')} accessibilityLabel="Notifications" badge={unreadCount > 0 ? unreadCount : undefined} size={44} />
      </View>
      <FlatList
        ref={listRef}
        data={isLoading ? [] : items}
        keyExtractor={(it) => it.key}
        renderItem={renderItem}
        showsVerticalScrollIndicator={false}
        initialNumToRender={3}
        maxToRenderPerBatch={4}
        windowSize={7}
        viewabilityConfig={VIEWABILITY}
        onViewableItemsChanged={onViewable}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { refetch(); }} tintColor={t.colors.accent} colors={[t.colors.accent]} progressBackgroundColor={t.colors.surface} />}
        ListHeaderComponent={
          <View style={{ borderBottomWidth: 1, borderBottomColor: t.colors.border, marginBottom: 4 }}>
            <StoriesBar stories={stories} />
          </View>
        }
        ListEmptyComponent={
          isLoading ? (
            <FeedSkeleton />
          ) : (
            <EmptyState icon="images-outline" title="Your feed is quiet" message="Follow a few people or share your first post to get things moving." action="Explore" onAction={() => nav.navigate('Main', { screen: 'Explore' })} />
          )
        }
        ListFooterComponent={
          !isLoading && items.length > 0 ? (
            <View style={{ alignItems: 'center', paddingVertical: 28, gap: 6 }}>
              <Icon name="checkmark-circle-outline" size={26} color="textMuted" />
              <Text variant="bodySm" color="textMuted">
                You are all caught up
              </Text>
            </View>
          ) : undefined
        }
      />
    </View>
  );
}
