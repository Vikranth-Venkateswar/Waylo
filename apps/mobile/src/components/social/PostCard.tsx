import React, { memo, useRef, useState } from 'react';
import { Animated, ScrollView, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from 'react-native';
import { isLiveMode } from '../../config/runtime';
import { BRAND } from '../../constants/brand';
import { useAppNavigation } from '../../navigation/types';
import { useSettingsStore } from '../../stores/settingsStore';
import { useIsFollowing, usePostInteraction, useSocialStore } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { Post } from '../../types/models';
import { formatCount, timeAgo } from '../../utils/format';
import { ActivityEmbed, GroupEmbed } from '../activity/ActivityBits';
import { RouteThumb } from '../map/MapCanvas';
import { MediaView, mediaAspect } from '../media/MediaView';
import { Avatar, UserName } from '../ui/Avatar';
import { IconButton, PressableScale, impactFeedback } from '../ui/Buttons';
import { Icon } from '../ui/Icon';
import { ActionSheet } from '../ui/Overlays';
import { Text } from '../ui/Text';
import { ReportSheet } from './Sponsored';
import { ExclusiveBadge, LockedPostMedia, LockedTile, lockedActionToast } from './Subscriptions';
import { FollowButton, ShareSheet } from './UserBits';
import { isMe } from '../../stores/authStore';

/** Caption text with tappable #hashtags. */
export function Caption({ post, numberOfLines, onMore }: { post: Post; numberOfLines?: number; onMore?: () => void }) {
  const nav = useAppNavigation();
  // Tags already written in the caption are not repeated after it.
  const written = new Set((post.caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).map((h) => h.slice(1).toLowerCase()));
  const extraTags = post.hashtags.filter((tag) => !written.has(tag.toLowerCase()));
  return (
    <Text variant="body" numberOfLines={numberOfLines} onPress={onMore}>
      <Text variant="label" onPress={() => nav.push('UserProfile', { userId: post.author.id })}>
        {post.author.username}{' '}
      </Text>
      {post.caption}
      {extraTags.map((tag) => (
        <Text key={tag} color="info" onPress={() => nav.push('Hashtag', { tag })}>
          {' '}
          #{tag}
        </Text>
      ))}
    </Text>
  );
}

/** Horizontally paged media with dots; double-tap to like. */
export function PostMedia({ post, width, onPress, onDoubleTap }: { post: Post; width: number; onPress?: () => void; onDoubleTap?: () => void }) {
  const t = useTheme();
  const [index, setIndex] = useState(0);
  const lastTap = useRef(0);
  const single = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heart = useState(() => new Animated.Value(0))[0];
  const aspect = mediaAspect(post.media[0]);
  const height = width / aspect;
  const isVideo = post.media[0]?.type === 'video';

  const handleTap = () => {
    const now = Date.now();
    if (now - lastTap.current < 260) {
      if (single.current) clearTimeout(single.current);
      lastTap.current = 0;
      onDoubleTap?.();
      heart.setValue(0);
      Animated.sequence([
        Animated.spring(heart, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 14 }),
        Animated.timing(heart, { toValue: 0, duration: 260, delay: 260, useNativeDriver: true }),
      ]).start();
      return;
    }
    lastTap.current = now;
    single.current = setTimeout(() => onPress?.(), 265);
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width));

  // Exclusive content the viewer has not unlocked: no media was sent, so none is requested or drawn.
  if (post.locked) return <LockedPostMedia post={post} width={width} height={Math.round(width * 0.9)} />;
  // A shared activity without photos: the activity card below is the content, so no empty media box.
  if (post.media.length === 0) return null;

  return (
    <View style={{ width, height }}>
      <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={onScroll} scrollEnabled={post.media.length > 1}>
        {post.media.map((m) => (
          <PressableScale key={m.id} onPress={handleTap} scaleTo={1} accessibilityLabel={isVideo ? 'Play video' : 'Open post'}>
            <MediaView media={m} style={{ width, height }} />
          </PressableScale>
        ))}
      </ScrollView>
      {isVideo ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="play" size={20} color="#FFFFFF" />
          </View>
        </View>
      ) : null}
      {post.media.length > 1 ? (
        <>
          <View style={{ position: 'absolute', top: 10, right: 10, paddingHorizontal: 8, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center' }}>
            <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: 11, color: '#FFFFFF' }}>
              {index + 1}/{post.media.length}
            </Text>
          </View>
          <View pointerEvents="none" style={{ position: 'absolute', bottom: 10, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 5 }}>
            {post.media.map((m, i) => (
              <View key={m.id} style={{ width: i === index ? 16 : 6, height: 6, borderRadius: 3, backgroundColor: i === index ? '#FFFFFF' : 'rgba(255,255,255,0.5)' }} />
            ))}
          </View>
        </>
      ) : null}
      <Animated.View
        pointerEvents="none"
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', opacity: heart, transform: [{ scale: heart.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }}
      >
        <Icon name="heart" size={92} color="#FFFFFF" />
      </Animated.View>
    </View>
  );
}

/** Like, comment, share and save row with counts. */
export function PostActions({ post, onComment, style }: { post: Post; onComment: () => void; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const { liked, saved, likeCount, commentCount } = usePostInteraction(post);
  const toggleLike = useSocialStore((s) => s.toggleLike);
  const toggleSave = useSocialStore((s) => s.toggleSave);
  const [share, setShare] = useState(false);
  const bounce = useState(() => new Animated.Value(1))[0];

  const like = () => {
    if (post.locked) return lockedActionToast();
    impactFeedback();
    toggleLike(post.id);
    bounce.setValue(0.7);
    Animated.spring(bounce, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 16 }).start();
  };

  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6 }, style]}>
      <PressableScale onPress={like} scaleTo={0.85} hitSlop={6} accessibilityLabel={liked ? 'Unlike' : 'Like'} accessibilityState={{ selected: liked }} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, padding: 8 }}>
        <Animated.View style={{ transform: [{ scale: bounce }] }}>
          <Icon name={liked ? 'heart' : 'heart-outline'} size={25} color={liked ? t.colors.danger : 'text'} />
        </Animated.View>
        <Text variant="label" tabular>
          {formatCount(likeCount)}
        </Text>
      </PressableScale>
      <PressableScale onPress={post.locked ? lockedActionToast : onComment} scaleTo={0.85} hitSlop={6} accessibilityLabel="Comments" style={{ flexDirection: 'row', alignItems: 'center', gap: 5, padding: 8 }}>
        <Icon name="chatbubble-outline" size={22} />
        <Text variant="label" tabular>
          {formatCount(commentCount)}
        </Text>
      </PressableScale>
      <PressableScale onPress={() => (post.locked ? lockedActionToast() : setShare(true))} scaleTo={0.85} hitSlop={6} accessibilityLabel="Share" style={{ flexDirection: 'row', alignItems: 'center', gap: 5, padding: 8 }}>
        <Icon name="paper-plane-outline" size={22} />
        <Text variant="label" tabular>
          {formatCount(post.shareCount)}
        </Text>
      </PressableScale>
      <View style={{ flex: 1 }} />
      <IconButton
        icon={saved ? 'bookmark' : 'bookmark-outline'}
        color={saved ? 'accent' : 'text'}
        onPress={() => {
          if (post.locked) return lockedActionToast();
          toggleSave(post.id);
          toast(saved ? 'Removed from saved' : 'Saved to your collection');
        }}
        accessibilityLabel={saved ? 'Remove from saved' : 'Save post'}
      />
      <ShareSheet
        visible={share}
        onClose={() => setShare(false)}
        attachment={{ kind: 'post', postId: post.id, author: post.author, caption: post.caption, media: post.media[0] }}
        shareText={`${post.author.name} on ${BRAND.name}: ${post.caption}`}
        title="Share post"
      />
    </View>
  );
}

/** Three-dot menu for a post (own posts can be deleted; others can be reported / blocked). */
export function PostMenu({ post, visible, onClose, onDeleted }: { post: Post; visible: boolean; onClose: () => void; onDeleted?: () => void }) {
  const nav = useAppNavigation();
  const deletePost = useSocialStore((s) => s.deletePost);
  const toggleSave = useSocialStore((s) => s.toggleSave);
  const toggleFollow = useSocialStore((s) => s.toggleFollow);
  const following = useIsFollowing(post.author.id);
  const block = useSettingsStore((s) => s.blockUser);
  const isMine = isMe(post.author.id);
  // Demo: only posts made on this device can be deleted. Live: any post of yours.
  const canDelete = isMine && (isLiveMode || post.id.startsWith('post_'));
  const [report, setReport] = useState(false);
  return (
    <>
    <ActionSheet
      visible={visible}
      onClose={onClose}
      options={
        isMine
          ? [
              { label: 'Save post', icon: 'bookmark-outline', onPress: () => toggleSave(post.id) },
              ...(canDelete
                ? [
                    {
                      label: 'Delete post',
                      icon: 'trash-outline' as const,
                      danger: true,
                      onPress: () => {
                        deletePost(post.id);
                        toast('Post deleted');
                        onDeleted?.();
                      },
                    },
                  ]
                : []),
            ]
          : [
              { label: 'View profile', icon: 'person-outline', onPress: () => nav.push('UserProfile', { userId: post.author.id }) },
              {
                label: following ? `Unfollow ${post.author.name}` : `Follow ${post.author.name}`,
                icon: following ? 'person-remove-outline' : 'person-add-outline',
                onPress: () => toggleFollow(post.author.id),
              },
              { label: 'Not interested', icon: 'eye-off-outline', onPress: () => toast(isLiveMode ? 'Noted. Feed preferences are not saved yet, so this post may still appear.' : 'We will show fewer posts like this', isLiveMode ? 'info' : undefined) },
              {
                label: 'Report post',
                icon: 'flag-outline',
                danger: true,
                onPress: () => (isLiveMode ? setTimeout(() => setReport(true), 280) : toast('Thanks — this report is a demo and was not sent', 'info')),
              },
              {
                label: `Block ${post.author.name}`,
                icon: 'ban-outline',
                danger: true,
                onPress: () => {
                  block(post.author.id);
                  toast(`${post.author.name} blocked. Manage in Settings → Blocked users.`);
                },
              },
            ]
      }
    />
    {isLiveMode ? <ReportSheet visible={report} onClose={() => setReport(false)} targetType="post" targetId={post.id} title="Report post" /> : null}
    </>
  );
}

interface PostCardProps {
  post: Post;
}

/** A full feed post: header, media, embedded activity / group, actions and caption. */
export const PostCard = memo(function PostCard({ post }: PostCardProps) {
  const t = useTheme();
  const nav = useAppNavigation();
  const { width } = useWindowDimensions();
  const [menu, setMenu] = useState(false);
  const following = useIsFollowing(post.author.id);
  const { liked, commentCount } = usePostInteraction(post);
  const toggleLike = useSocialStore((s) => s.toggleLike);
  const isMine = isMe(post.author.id);

  const openDetail = () => nav.push('PostDetail', { postId: post.id });
  const openMedia = () => (!post.locked && (post.kind === 'reel' || post.kind === 'video') ? nav.push('ReelViewer', { postId: post.id }) : openDetail());
  const openProfile = () => nav.push('UserProfile', { userId: post.author.id });

  const kindLabel =
    post.kind === 'activity' ? 'shared a journey' : post.kind === 'groupUpdate' ? 'posted a group ride update' : post.kind === 'reel' ? 'shared a reel' : null;

  return (
    <View style={{ backgroundColor: t.colors.bg, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: t.colors.border }}>
      {post.recommended && !following && !isMine ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: t.spacing.lg, paddingTop: 10 }}>
          <Icon name="sparkles" size={12} color="accent" />
          <Text variant="micro" color="textSecondary">
            Suggested for you
          </Text>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: t.spacing.lg, paddingRight: 4, paddingVertical: 10 }}>
        <Avatar user={post.author} size={38} onPress={openProfile} />
        <PressableScale onPress={openProfile} scaleTo={0.99} style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <UserName user={post.author} showHandle />
            {kindLabel ? (
              <Text variant="bodySm" color="textSecondary" numberOfLines={1} style={{ flexShrink: 1 }}>
                {kindLabel}
              </Text>
            ) : null}
          </View>
          <Text variant="caption" color="textMuted" numberOfLines={1}>
            {post.location ? `${post.location} · ` : ''}
            {timeAgo(post.createdAt)}
          </Text>
        </PressableScale>
        {!following && !isMine ? <FollowButton user={post.author} /> : null}
        <IconButton icon="ellipsis-horizontal" onPress={() => setMenu(true)} accessibilityLabel="Post options" />
      </View>

      <PostMedia
        post={post}
        width={width}
        onPress={openMedia}
        onDoubleTap={() => {
          if (!liked) toggleLike(post.id);
        }}
      />
      {post.audience === 'subscribers' && !post.locked ? <ExclusiveBadge style={{ alignSelf: 'flex-start', marginLeft: t.spacing.lg, marginTop: 10 }} /> : null}

      {post.activity ? (
        <ActivityEmbed
          activity={post.activity}
          heroWidth={post.media.length === 0 && !post.locked ? width - t.spacing.lg * 2 : undefined}
          style={{ marginHorizontal: t.spacing.lg, marginTop: post.media.length === 0 ? 2 : 12 }}
        />
      ) : null}
      {post.group && post.kind === 'groupUpdate' ? <GroupEmbed group={post.group} style={{ marginHorizontal: t.spacing.lg, marginTop: 12 }} /> : null}

      <PostActions post={post} onComment={() => nav.push('PostDetail', { postId: post.id, focusComment: true })} style={{ marginTop: 4 }} />

      <View style={{ paddingHorizontal: t.spacing.lg }}>
        {post.locked ? (
          <Text variant="bodySm" color="textSecondary">
            <Text variant="label">{post.author.username} </Text>
            shared a post for subscribers.
          </Text>
        ) : (
          <Caption post={post} numberOfLines={3} onMore={openDetail} />
        )}
        {commentCount > 0 && !post.locked ? (
          <PressableScale onPress={() => nav.push('PostDetail', { postId: post.id, focusComment: true })} scaleTo={0.99} hitSlop={6} style={{ marginTop: 6 }}>
            <Text variant="bodySm" color="textMuted">
              {commentCount === 1 ? 'View 1 comment' : `View all ${formatCount(commentCount)} comments`}
            </Text>
          </PressableScale>
        ) : null}
      </View>
      <PostMenu post={post} visible={menu} onClose={() => setMenu(false)} />
    </View>
  );
});

/** Square / tall tile for explore and profile grids. */
export function PostTile({ post, size, tall, radius = 4 }: { post: Post; size: number; tall?: boolean; radius?: number }) {
  const t = useTheme();
  const nav = useAppNavigation();
  const isClip = post.kind === 'reel' || post.kind === 'video';
  if (post.locked) return <LockedTile post={post} width={size} height={tall ? size * 2 + 2 : size} radius={radius} />;
  const h = tall ? size * 2 + 2 : size;
  // An activity shared without photos: show its route instead of an empty tile.
  if (post.media.length === 0) {
    if (!post.activity || post.activity.routePreview.length < 2) return null;
    return (
      <PressableScale onPress={() => nav.push('PostDetail', { postId: post.id })} scaleTo={0.97} accessibilityLabel={`Open journey by ${post.author.name}`}>
        <RouteThumb coords={post.activity.routePreview} color={t.activityColors[post.activity.type]} width={size} height={h} radius={radius} strokeWidth={3} />
        <View style={{ position: 'absolute', top: 6, right: 6 }}>
          <Icon name="navigate" size={15} color="textSecondary" />
        </View>
        <Text variant="micro" color="textSecondary" numberOfLines={1} style={{ position: 'absolute', left: 6, right: 6, bottom: 5 }}>
          {post.activity.distanceKm.toFixed(post.activity.distanceKm < 10 ? 1 : 0)} km
        </Text>
      </PressableScale>
    );
  }
  return (
    <PressableScale
      onPress={() => (isClip ? nav.push('ReelViewer', { postId: post.id }) : nav.push('PostDetail', { postId: post.id }))}
      scaleTo={0.97}
      accessibilityLabel={`Open post by ${post.author.name}`}
    >
      <MediaView media={post.media[0]} style={{ width: size, height: tall ? size * 2 + 2 : size }} radius={radius} showVideoBadge={false} />
      <View style={{ position: 'absolute', top: 6, right: 6 }}>
        {isClip ? (
          <Icon name="play" size={15} color="#FFFFFF" />
        ) : post.kind === 'carousel' ? (
          <Icon name="copy" size={15} color="#FFFFFF" />
        ) : post.kind === 'activity' ? (
          <Icon name="navigate" size={15} color="#FFFFFF" />
        ) : null}
      </View>
      {isClip && post.viewCount ? (
        <View style={{ position: 'absolute', left: 6, bottom: 6, flexDirection: 'row', alignItems: 'center', gap: 3 }}>
          <Icon name="play-outline" size={12} color="#FFFFFF" />
          <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: 11, color: '#FFFFFF' }}>{formatCount(post.viewCount)}</Text>
        </View>
      ) : null}
    </PressableScale>
  );
}
