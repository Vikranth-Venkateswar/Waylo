import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, FlatList, Pressable, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar, FollowButton, Icon, IconButton, MediaView, PressableScale, ShareSheet, Text, UserName, impactFeedback } from '../../components';
import { BRAND } from '../../constants/brand';
import { usePost, useReels } from '../../hooks/queries';
import { useAppNavigation, type ScreenProps } from '../../navigation/types';
import { isLiveMode } from '../../config/runtime';
import { socialApi } from '../../services/http/social';
import { useIsFollowing, usePostInteraction, useSocialStore } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { Post } from '../../types/models';
import { formatCount } from '../../utils/format';
import { isMe } from '../../stores/authStore';

function RailButton({ icon, label, onPress, color = '#FFFFFF', a11y }: { icon: React.ComponentProps<typeof Icon>['name']; label?: string; onPress: () => void; color?: string; a11y: string }) {
  const t = useTheme();
  return (
    <PressableScale onPress={onPress} scaleTo={0.85} hitSlop={6} accessibilityLabel={a11y} style={{ alignItems: 'center', gap: 3 }}>
      <Icon name={icon} size={30} color={color} />
      {label ? <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: 12, color: '#FFFFFF' }}>{label}</Text> : null}
    </PressableScale>
  );
}

interface ReelPageProps {
  post: Post;
  active: boolean;
  /** The reel just below the visible one: its player is created paused so swiping to it starts at once. */
  upNext: boolean;
  width: number;
  height: number;
  muted: boolean;
  onToggleMute: () => void;
}

const ReelPage = memo(function ReelPage({ post, active, upNext, width, height, muted, onToggleMute }: ReelPageProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const nav = useAppNavigation();
  const { liked, saved, likeCount, commentCount } = usePostInteraction(post);
  const toggleLike = useSocialStore((s) => s.toggleLike);
  const toggleSave = useSocialStore((s) => s.toggleSave);
  const following = useIsFollowing(post.author.id);
  const [paused, setPaused] = useState(false);
  const [share, setShare] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const durationMs = (post.media[0]?.durationSec ?? 20) * 1000;
  const bar = useState(() => new Animated.Value(0))[0];
  const barValue = useRef(0);
  const drift = useState(() => new Animated.Value(0))[0];
  const driftValue = useRef(0);
  const driftDir = useRef(1);
  const flash = useState(() => new Animated.Value(0))[0];
  const playing = active && !paused && !share;
  // A real video file plays; an illustrated poster (demo content) gets the slow Ken-Burns drift instead.
  const realVideo = post.media[0]?.type === 'video' && !!post.media[0]?.uri;

  useEffect(() => {
    const a = bar.addListener((v) => (barValue.current = v.value));
    const b = drift.addListener((v) => (driftValue.current = v.value));
    return () => {
      bar.removeListener(a);
      drift.removeListener(b);
    };
  }, [bar, drift]);

  // Live mode: the server keeps the view count.
  useEffect(() => {
    if (isLiveMode && active) void socialApi.view(post.id).catch(() => undefined);
  }, [active, post.id]);

  // Rewind when the reel scrolls out of view.
  if (!active && paused) setPaused(false);
  useEffect(() => {
    if (!active) {
      bar.setValue(0);
      barValue.current = 0;
    }
  }, [active, bar]);

  // Progress bar: loops for the clip duration.
  useEffect(() => {
    if (!playing) return;
    let cancelled = false;
    const run = () => {
      Animated.timing(bar, { toValue: 1, duration: Math.max(60, durationMs * (1 - barValue.current)), easing: Easing.linear, useNativeDriver: false }).start(({ finished }) => {
        if (!finished || cancelled) return;
        bar.setValue(0);
        barValue.current = 0;
        run();
      });
    };
    run();
    return () => {
      cancelled = true;
      bar.stopAnimation();
    };
  }, [playing, bar, durationMs]);

  // Ken-Burns drift: slow ping-pong pan and zoom over the poster.
  useEffect(() => {
    if (!playing || realVideo) return;
    let cancelled = false;
    const leg = 9000;
    const run = () => {
      const target = driftDir.current > 0 ? 1 : 0;
      const remaining = Math.abs(target - driftValue.current);
      Animated.timing(drift, { toValue: target, duration: Math.max(60, leg * remaining), easing: Easing.inOut(Easing.sin), useNativeDriver: true }).start(({ finished }) => {
        if (!finished || cancelled) return;
        driftDir.current *= -1;
        run();
      });
    };
    run();
    return () => {
      cancelled = true;
      drift.stopAnimation();
    };
  }, [playing, realVideo, drift]);

  const togglePause = () => {
    setPaused((p) => !p);
    flash.setValue(1);
    Animated.timing(flash, { toValue: 0, duration: 600, delay: 250, useNativeDriver: true }).start();
  };

  const like = () => {
    impactFeedback();
    toggleLike(post.id);
  };

  const isMine = isMe(post.author.id);

  return (
    <View style={{ width, height, backgroundColor: '#000000', overflow: 'hidden' }}>
      <Animated.View
        style={{
          width,
          height,
          transform: [
            { scale: drift.interpolate({ inputRange: [0, 1], outputRange: [1.06, 1.22] }) },
            { translateX: drift.interpolate({ inputRange: [0, 1], outputRange: [-width * 0.025, width * 0.025] }) },
            { translateY: drift.interpolate({ inputRange: [0, 1], outputRange: [0, -height * 0.015] }) },
          ],
        }}
      >
        <MediaView media={post.media[0]} style={{ width, height }} showVideoBadge={false} play={realVideo && (active || upNext) ? playing : undefined} muted={muted} />
      </Animated.View>

      <Pressable onPress={togglePause} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} accessibilityLabel={paused ? 'Play reel' : 'Pause reel'} />

      <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.5)', 'rgba(0,0,0,0)']} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 160 }} />
      <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.78)']} style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 340 }} />

      <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', opacity: paused ? 1 : flash }}>
        <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={paused ? 'play' : 'pause'} size={32} color="#FFFFFF" />
        </View>
      </Animated.View>

      {/* Action rail */}
      <View style={{ position: 'absolute', right: 10, bottom: insets.bottom + 34, alignItems: 'center', gap: 20 }}>
        <View style={{ alignItems: 'center' }}>
          <Avatar user={post.author} size={46} ring="story" onPress={() => nav.push('UserProfile', { userId: post.author.id })} />
        </View>
        <RailButton icon={liked ? 'heart' : 'heart-outline'} color={liked ? t.colors.danger : '#FFFFFF'} label={formatCount(likeCount)} onPress={like} a11y={liked ? 'Unlike' : 'Like'} />
        <RailButton icon="chatbubble-outline" label={formatCount(commentCount)} onPress={() => nav.push('PostDetail', { postId: post.id, focusComment: true })} a11y="Comments" />
        <RailButton icon="paper-plane-outline" label={formatCount(post.shareCount)} onPress={() => setShare(true)} a11y="Share" />
        <RailButton
          icon={saved ? 'bookmark' : 'bookmark-outline'}
          color={saved ? t.colors.primary : '#FFFFFF'}
          onPress={() => {
            toggleSave(post.id);
            toast(saved ? 'Removed from saved' : 'Saved to your collection');
          }}
          a11y={saved ? 'Remove from saved' : 'Save reel'}
        />
        <RailButton
          icon={muted ? 'volume-mute' : 'volume-high'}
          onPress={() => {
            onToggleMute();
            toast(muted ? (realVideo ? 'Sound on' : 'Sound on — sample reels have no audio track') : 'Muted', 'info');
          }}
          a11y={muted ? 'Unmute' : 'Mute'}
        />
      </View>

      {/* Caption block */}
      <View style={{ position: 'absolute', left: 14, right: 78, bottom: insets.bottom + 30 }} pointerEvents="box-none">
        {realVideo ? null : (
          <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, height: 24, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.5)', marginBottom: 10 }}>
            <Icon name="flask-outline" size={12} color="#FFD27A" />
            <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: 11, color: '#FFD27A' }}>Sample reel · illustrated media</Text>
          </View>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <PressableScale onPress={() => nav.push('UserProfile', { userId: post.author.id })} scaleTo={0.97} hitSlop={6} style={{ flexShrink: 1 }}>
            <UserName user={post.author} showHandle variant="title" color="#FFFFFF" />
          </PressableScale>
          {!following && !isMine ? <FollowButton user={post.author} /> : null}
        </View>
        <Text onPress={() => setExpanded((e) => !e)} numberOfLines={expanded ? undefined : 2} style={{ fontFamily: t.fonts.body, fontSize: 14.5, lineHeight: 20, color: '#FFFFFF', marginTop: 8 }}>
          {post.caption}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
          {post.hashtags.map((tag) => (
            <Text key={tag} onPress={() => nav.push('Hashtag', { tag })} style={{ fontFamily: t.fonts.bodySemi, fontSize: 13.5, color: '#FFFFFF' }}>
              #{tag}
            </Text>
          ))}
        </View>
        {post.viewCount ? (
          <Text style={{ fontFamily: t.fonts.bodyMedium, fontSize: 12, color: 'rgba(255,255,255,0.7)', marginTop: 8 }}>
            {formatCount(post.viewCount)} {post.viewCount === 1 ? 'view' : 'views'}{post.location ? ` · ${post.location}` : ''}
          </Text>
        ) : null}
      </View>

      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: insets.bottom + 8, height: 3, backgroundColor: 'rgba(255,255,255,0.25)', marginHorizontal: 10, borderRadius: 2, overflow: 'hidden' }}>
        <Animated.View style={{ height: 3, backgroundColor: '#FFFFFF', width: bar.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }} />
      </View>

      <ShareSheet
        visible={share}
        onClose={() => setShare(false)}
        attachment={{ kind: 'post', postId: post.id, author: post.author, caption: post.caption, media: post.media[0] }}
        shareText={`${post.author.name} on ${BRAND.name}: ${post.caption}`}
        title="Share reel"
      />
    </View>
  );
});

export function ReelViewerScreen({ route, navigation }: ScreenProps<'ReelViewer'>) {
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  // Measure the real viewport: window metrics can differ from the laid-out area on edge-to-edge Android.
  const [size, setSize] = useState({ width: win.width, height: 0 });
  const { width, height } = size;
  const postId = route.params?.postId;
  const { reels, isLoading } = useReels();
  // A video post opened from the feed may not be in the reels list; play it first.
  const { post: requested } = usePost(postId ?? '');
  const [index, setIndex] = useState(0);
  const [muted, setMuted] = useState(true);

  const list = useMemo(() => {
    if (!postId) return reels;
    const i = reels.findIndex((r) => r.id === postId);
    if (i >= 0) return [reels[i], ...reels.filter((_, k) => k !== i)];
    // A locked exclusive post has no video here: it is shown, locked, on its own page instead.
    return requested && !requested.locked ? [requested, ...reels] : reels;
  }, [reels, postId, requested]);

  const requestedLocked = !!requested?.locked;
  useEffect(() => {
    if (requestedLocked && postId) navigation.replace('PostDetail', { postId });
  }, [requestedLocked, postId, navigation]);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => setIndex(Math.round(e.nativeEvent.contentOffset.y / Math.max(1, height)));

  return (
    <View
      style={{ flex: 1, backgroundColor: '#000000' }}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        setSize((cur) => (Math.abs(cur.height - h) > 1 || Math.abs(cur.width - w) > 1 ? { width: w, height: h } : cur));
      }}
    >
      <StatusBar style="light" />
      <FlatList
        key={`${width}x${height}`}
        data={height > 0 ? list : []}
        keyExtractor={(p) => p.id}
        renderItem={({ item, index: i }) => <ReelPage post={item} active={i === index} upNext={i === index + 1} width={width} height={height} muted={muted} onToggleMute={() => setMuted((m) => !m)} />}
        pagingEnabled
        showsVerticalScrollIndicator={false}
        onMomentumScrollEnd={onScroll}
        getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
        initialNumToRender={2}
        windowSize={3}
        maxToRenderPerBatch={2}
        ListEmptyComponent={
          <View style={{ width, height, alignItems: 'center', justifyContent: 'center' }}>
            <Text color="#FFFFFF">{isLoading ? 'Loading reels…' : 'No reels to show right now'}</Text>
          </View>
        }
      />
      <View style={{ position: 'absolute', top: insets.top + 4, left: 4, right: 12, flexDirection: 'row', alignItems: 'center' }} pointerEvents="box-none">
        <IconButton icon="chevron-back" color="#FFFFFF" onPress={() => navigation.goBack()} accessibilityLabel="Go back" size={44} />
        <Text variant="h3" color="#FFFFFF" style={{ flex: 1 }}>
          Reels
        </Text>
        {list.length > 0 ? (
          <Text variant="caption" color="rgba(255,255,255,0.75)">
            {Math.min(index + 1, list.length)} / {list.length}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
