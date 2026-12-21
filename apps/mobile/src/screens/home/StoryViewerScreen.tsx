import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityEmbed, Avatar, Button, Icon, IconButton, MediaView, PressableScale, Text, UserName, openAd, recordAdImpression } from '../../components';
import { useConversations, useStories, useStoryAd } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { useMessageStore } from '../../stores/messageStore';
import { useSocialStore } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { timeAgo } from '../../utils/format';

const ITEM_MS = 5000;
/** A story video stays up for its own length (videos are at most 60 s). */
const itemMs = (m: { type: 'image' | 'video'; uri?: string; durationSec?: number }) =>
  m.type === 'video' && m.uri && m.durationSec ? Math.min(60, m.durationSec) * 1000 : ITEM_MS;
/** A story video that has not started by then starts its timer anyway (slow network). */
const VIDEO_WAIT_MS = 8000;
const QUICK_REACTIONS = ['🔥', '👏', '😍', '🙌'];

export function StoryViewerScreen({ route, navigation }: ScreenProps<'StoryViewer'>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { stories: people } = useStories();
  // Live mode: one labelled sponsored story, placed after the next story. Fixed at open so the order never shifts.
  const [adStory] = useState(useStoryAd());
  const stories = useMemo(() => {
    if (!adStory || people.length === 0) return people;
    const at = Math.min(people.length, Math.max(0, people.findIndex((s) => s.id === route.params.storyId)) + 2);
    return [...people.slice(0, at), adStory, ...people.slice(at)];
  }, [people, adStory, route.params.storyId]);
  const markItemViewed = useSocialStore((s) => s.markStoryItemViewed);
  const { all } = useConversations();
  const markViewed = useSocialStore((s) => s.markStoryViewed);
  const startDirect = useMessageStore((s) => s.startDirect);
  const send = useMessageStore((s) => s.send);

  const initial = Math.max(0, stories.findIndex((s) => s.id === route.params.storyId));
  const [storyIndex, setStoryIndex] = useState(initial);
  const [itemIndex, setItemIndex] = useState(0);
  const [held, setHeld] = useState(false);
  const [typing, setTyping] = useState(false);
  const [reply, setReply] = useState('');
  const progress = useState(() => new Animated.Value(0))[0];
  const value = useRef(0);
  const holding = held || typing;
  // Story videos: the timer waits until the video is actually playing, so a slow download does not cut its end off.
  const [startedItemId, setStartedItemId] = useState<string | null>(null);

  // Stories may arrive after mount; re-sync the starting story once.
  const synced = useRef(false);
  useEffect(() => {
    if (!synced.current && stories.length > 0) {
      synced.current = true;
      setStoryIndex(Math.max(0, stories.findIndex((s) => s.id === route.params.storyId)));
    }
  }, [stories, route.params.storyId]);

  const story = stories[storyIndex];
  const item = story?.items[Math.min(itemIndex, (story?.items.length ?? 1) - 1)];
  const isVideo = !!item && item.media.type === 'video' && !!item.media.uri;
  const waitingForVideo = isVideo && startedItemId !== item?.id;
  const paused = holding || waitingForVideo;
  const itemKey = item?.id;
  useEffect(() => {
    if (!waitingForVideo || !itemKey) return;
    const timer = setTimeout(() => setStartedItemId(itemKey), VIDEO_WAIT_MS);
    return () => clearTimeout(timer);
  }, [waitingForVideo, itemKey]);

  const close = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
  }, [navigation]);

  const next = useCallback(() => {
    if (!story) return;
    if (itemIndex < story.items.length - 1) setItemIndex(itemIndex + 1);
    else if (storyIndex < stories.length - 1) {
      setStoryIndex(storyIndex + 1);
      setItemIndex(0);
    } else close();
  }, [story, itemIndex, storyIndex, stories.length, close]);

  const prev = useCallback(() => {
    if (itemIndex > 0) setItemIndex(itemIndex - 1);
    else if (storyIndex > 0) {
      setStoryIndex(storyIndex - 1);
      setItemIndex(0);
    } else {
      value.current = 0;
      progress.setValue(0);
    }
  }, [itemIndex, storyIndex, progress]);

  useEffect(() => {
    const id = progress.addListener((v) => {
      value.current = v.value;
    });
    return () => progress.removeListener(id);
  }, [progress]);

  // Reset when the visible item changes.
  useEffect(() => {
    value.current = 0;
    progress.setValue(0);
  }, [storyIndex, itemIndex, progress]);

  useEffect(() => {
    if (story && !story.ad) markViewed(story.id);
  }, [story, markViewed]);

  // Tell the server what was actually shown: the story item, or the sponsored story.
  const itemId = item?.id;
  const adId = story?.ad?.id;
  useEffect(() => {
    if (adId) recordAdImpression(adId);
    else if (itemId) markItemViewed(itemId);
  }, [itemId, adId, markItemViewed]);

  // Run (or resume) the timer for the current item.
  useEffect(() => {
    if (!item || paused) return;
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration: Math.max(50, itemMs(item.media) * (1 - value.current)),
      easing: Easing.linear,
      useNativeDriver: false,
    });
    anim.start(({ finished }) => {
      if (finished) next();
    });
    return () => anim.stop();
  }, [item, paused, progress, next]);

  const sendReply = (text: string) => {
    const body = text.trim();
    if (!story || !body) return;
    const conversationId = startDirect(story.user, all);
    send(conversationId, { text: `Replied to your story: ${body}` });
    toast(`Reply sent to ${story.user.name}`, 'success');
    setReply('');
    setTyping(false);
  };

  const bars = useMemo(() => story?.items ?? [], [story]);

  if (!story || !item) {
    return (
      <View style={{ flex: 1, backgroundColor: '#000000', alignItems: 'center', justifyContent: 'center' }}>
        <StatusBar style="light" />
        <IconButton icon="close" color="#FFFFFF" onPress={close} accessibilityLabel="Close" style={{ position: 'absolute', top: insets.top + 8, right: 8 }} />
        <Text color="#FFFFFF">Loading story…</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#000000' }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <StatusBar style="light" />
      <View style={{ flex: 1, marginTop: insets.top, borderRadius: 14, overflow: 'hidden' }}>
        <MediaView
          key={item.id}
          media={item.media}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          showVideoBadge={false}
          play={isVideo ? !holding : undefined}
          onVideoStart={() => setStartedItemId(item.id)}
        />
        <LinearGradient colors={['rgba(0,0,0,0.55)', 'rgba(0,0,0,0)']} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 150 }} pointerEvents="none" />
        <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.7)']} style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 260 }} pointerEvents="none" />

        {/* Tap zones: left = back, right = forward, hold = pause */}
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row' }}>
          <Pressable style={{ flex: 1 }} onPress={prev} delayLongPress={180} onLongPress={() => setHeld(true)} onPressOut={() => setHeld(false)} accessibilityLabel="Previous story" />
          <Pressable style={{ flex: 2 }} onPress={next} delayLongPress={180} onLongPress={() => setHeld(true)} onPressOut={() => setHeld(false)} accessibilityLabel="Next story" />
        </View>

        <View style={{ paddingHorizontal: 10, paddingTop: 10, opacity: held ? 0 : 1 }} pointerEvents="box-none">
          <View style={{ flexDirection: 'row', gap: 4 }}>
            {bars.map((b, i) => (
              <View key={b.id} style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)', overflow: 'hidden' }}>
                {i < itemIndex ? (
                  <View style={{ flex: 1, backgroundColor: '#FFFFFF' }} />
                ) : i === itemIndex ? (
                  <Animated.View style={{ height: 3, backgroundColor: '#FFFFFF', width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }} />
                ) : null}
              </View>
            ))}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 }} pointerEvents="box-none">
            <PressableScale
              onPress={() => (story.ad ? undefined : navigation.replace('UserProfile', { userId: story.user.id }))}
              scaleTo={story.ad ? 1 : 0.97}
              accessibilityLabel={story.ad ? `${story.ad.label} story from ${story.user.name}` : `Open ${story.user.name}'s profile`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 }}
            >
              <Avatar user={story.user} size={38} />
              <View style={{ flexShrink: 1 }}>
                <UserName user={story.user} showHandle={!story.ad} color="#FFFFFF" />
                <Text variant="caption" color="rgba(255,255,255,0.75)">
                  {story.ad ? story.ad.label : `${timeAgo(item.createdAt)} ago`}
                </Text>
              </View>
            </PressableScale>
            <View style={{ flex: 1 }} />
            {paused ? <Icon name="pause" size={16} color="#FFFFFF" /> : null}
            <IconButton icon="close" color="#FFFFFF" onPress={close} accessibilityLabel="Close story" size={44} />
          </View>
        </View>

        <View style={{ flex: 1 }} pointerEvents="none" />

        <View style={{ paddingHorizontal: 14, paddingBottom: 12, opacity: held ? 0 : 1 }} pointerEvents="box-none">
          {item.caption ? (
            <Text style={{ fontFamily: t.fonts.displaySemi, fontSize: 22, lineHeight: 28, color: '#FFFFFF', marginBottom: 12 }} pointerEvents="none">
              {item.caption}
            </Text>
          ) : null}
          {item.activity ? (
            <ActivityEmbed
              activity={item.activity}
              onPress={() => navigation.replace('ActivityDetail', { activityId: item.activity!.id })}
              style={{ marginBottom: 4 }}
            />
          ) : null}
        </View>
      </View>

      <View style={{ paddingHorizontal: 12, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 10), gap: 10 }}>
        {story.ad ? (
          <View style={{ gap: 8 }}>
            {story.ad.body ? (
              <Text variant="bodySm" color="rgba(255,255,255,0.8)" align="center">
                {story.ad.body}
              </Text>
            ) : null}
            {story.ad.ctaUrl ? <Button label={story.ad.ctaLabel ?? 'Learn more'} icon="open-outline" full onPress={() => openAd(story.ad!)} /> : null}
          </View>
        ) : null}
        {typing && !story.ad ? (
          <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'center' }}>
            {QUICK_REACTIONS.map((r) => (
              <PressableScale key={r} onPress={() => sendReply(r)} scaleTo={0.85} accessibilityLabel={`React with ${r}`} style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 22, lineHeight: 28 }}>{r}</Text>
              </PressableScale>
            ))}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, display: story.ad ? 'none' : 'flex' }}>
          <View style={{ flex: 1, height: 46, borderRadius: 23, borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)', paddingHorizontal: 16, justifyContent: 'center' }}>
            <TextInput
              value={reply}
              onChangeText={setReply}
              onFocus={() => setTyping(true)}
              onBlur={() => setTyping(false)}
              placeholder={`Reply to ${story.user.username}…`}
              placeholderTextColor="rgba(255,255,255,0.6)"
              selectionColor={t.colors.primary}
              returnKeyType="send"
              onSubmitEditing={() => sendReply(reply)}
              style={{ color: '#FFFFFF', fontFamily: t.fonts.body, fontSize: 15, paddingVertical: 0 }}
              accessibilityLabel="Reply to story"
            />
          </View>
          <IconButton
            icon="paper-plane"
            color={reply.trim() ? t.colors.primary : 'rgba(255,255,255,0.5)'}
            disabled={!reply.trim()}
            onPress={() => sendReply(reply)}
            accessibilityLabel="Send reply"
            size={46}
          />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
