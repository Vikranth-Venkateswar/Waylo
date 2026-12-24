import { isMe } from '../../stores/authStore';
import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, TextInput, View, useWindowDimensions } from 'react-native';
import {
  ActionSheet,
  ActivityBadge,
  ActivityEmbed,
  Avatar,
  Banner,
  BottomSheet,
  Button,
  EmptyState,
  GroupEmbed,
  Header,
  Icon,
  IconButton,
  LoadingState,
  MediaView,
  PressableScale,
  Screen,
  Text,
  mediaAspect,
  type ActionSheetOption,
} from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useConversation, useHomeFeed, useMyActivities, useThread } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { toPreview } from '../../services/mock';
import { useMessageStore } from '../../stores/messageStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { Conversation, Message, MessageAttachment, SceneKind } from '../../types/models';
import { formatDayDate, formatDistance, formatTime, uid } from '../../utils/format';
import { ConversationAvatar, conversationSubtitle, conversationTitle, otherParticipant } from './messageBits';

const SAMPLE_SCENES: SceneKind[] = ['coast', 'mountainRoad', 'forest', 'highway', 'sunriseRun', 'lake', 'trail'];

const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

function dayLabel(iso: string): string {
  const now = new Date();
  const today = dayKey(now.toISOString());
  const y = new Date(now.getTime() - 86_400_000);
  const k = dayKey(iso);
  if (k === today) return 'Today';
  if (k === dayKey(y.toISOString())) return 'Yesterday';
  return formatDayDate(iso);
}

export function ChatScreen({ route, navigation }: ScreenProps<'Chat'>) {
  const { conversationId } = route.params;
  const t = useTheme();
  const { width } = useWindowDimensions();
  const { conversation, isLoading } = useConversation(conversationId);
  const { messages, isLoading: threadLoading } = useThread(conversationId);
  const send = useMessageStore((s) => s.send);
  const markRead = useMessageStore((s) => s.markRead);
  const toggleMute = useMessageStore((s) => s.toggleMute);
  const answerRequest = useMessageStore((s) => s.answerRequest);
  const liveTyping = useMessageStore((s) => s.typing[conversationId]);
  const resolvedId = useMessageStore((s) => s.resolved[conversationId]);
  const { activities } = useMyActivities();
  const { posts } = useHomeFeed();

  const [text, setText] = useState('');
  const [attachOpen, setAttachOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [picker, setPicker] = useState<'activity' | 'post' | null>(null);
  const [typing, setTyping] = useState(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listRef = useRef<FlatList<Message>>(null);

  useEffect(() => {
    markRead(conversationId);
  }, [conversationId, markRead, messages.length]);

  // Live mode: a conversation opened for the first time is created on the server, then this screen switches to its real id.
  useEffect(() => {
    if (!isLiveMode || !conversationId.startsWith('pending:')) return;
    let alive = true;
    useMessageStore
      .getState()
      .resolveConversation(conversationId)
      .then((id) => alive && navigation.setParams({ conversationId: id }))
      .catch((e) => {
        if (!alive) return;
        toast(e instanceof Error && e.message ? e.message : 'Could not open this conversation', 'danger');
        navigation.goBack();
      });
    return () => {
      alive = false;
    };
  }, [conversationId, navigation]);

  // Live mode: while this thread is on screen the server sends no notification for it.
  useEffect(() => {
    if (!isLiveMode) return;
    useMessageStore.getState().focus(conversationId);
    return () => useMessageStore.getState().blur(conversationId);
  }, [conversationId]);

  useEffect(
    () => () => {
      if (typingTimer.current) clearTimeout(typingTimer.current);
    },
    [],
  );

  // Newest first for the inverted list.
  const data = useMemo(() => [...messages].reverse(), [messages]);
  const lastOwnId = useMemo(() => [...messages].reverse().find((m) => isMe(m.senderId) && !m.system)?.id, [messages]);

  if (!conversation) {
    return (
      <Screen>
        <Header title="Chat" />
        {isLoading || (isLiveMode && (!!resolvedId || conversationId.startsWith('pending:'))) ? (
          <LoadingState />
        ) : (
          <EmptyState icon="chatbubble-ellipses-outline" title="Conversation not found" message="It may have been removed or declined." action="Back to messages" onAction={() => navigation.goBack()} />
        )}
      </Screen>
    );
  }

  const c: Conversation = conversation;
  const isDirect = c.kind === 'direct';
  const other = otherParticipant(c);
  const bubbleMax = Math.min(width * 0.76, 340);

  const submit = (input: { text?: string; attachment?: MessageAttachment }) => {
    send(c.id, input);
    requestAnimationFrame(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }));
    if (isDirect && !isLiveMode) {
      // Demonstrates the typing indicator only. The prototype never fabricates replies.
      if (typingTimer.current) clearTimeout(typingTimer.current);
      setTyping(false);
      typingTimer.current = setTimeout(() => {
        setTyping(true);
        typingTimer.current = setTimeout(() => setTyping(false), 2600);
      }, 900);
    }
  };

  const sendText = () => {
    const value = text.trim();
    if (!value) return;
    setText('');
    if (isLiveMode) useMessageStore.getState().setTyping(c.id, false);
    submit({ text: value });
  };

  const pickPhoto = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
      if (res.canceled || !res.assets[0]) return;
      const a = res.assets[0];
      submit({ attachment: { kind: 'image', media: { id: uid('m'), type: 'image', uri: a.uri, aspect: a.width && a.height ? a.width / a.height : 1 } } });
    } catch {
      toast('Could not open your photo library', 'danger');
    }
  };

  const sendSample = () => {
    const scene = SAMPLE_SCENES[Math.floor(Math.random() * SAMPLE_SCENES.length)];
    submit({ attachment: { kind: 'image', media: { id: uid('m'), type: 'image', scene, seed: Math.floor(Math.random() * 900) + 1, aspect: 4 / 5 } } });
  };

  const attachOptions: ActionSheetOption[] = [
    { label: 'Photo from library', icon: 'images-outline', subtitle: 'Pick an image from this device', onPress: () => void pickPhoto() },
    ...(isLiveMode ? [] : [{ label: 'Sample photo', icon: 'image-outline' as const, subtitle: 'Send a bundled demo image', onPress: sendSample }]),
    { label: 'Share an activity', icon: 'navigate-outline', subtitle: 'Send one of your journeys', onPress: () => setPicker('activity') },
    { label: 'Share a post', icon: 'grid-outline', subtitle: 'Send a post from your feed', onPress: () => setPicker('post') },
  ];

  const infoOptions: ActionSheetOption[] = [
    {
      label: c.muted ? 'Unmute conversation' : 'Mute conversation',
      icon: c.muted ? 'notifications-outline' : 'notifications-off-outline',
      onPress: () => {
        toggleMute(c.id);
        toast(c.muted ? 'Conversation unmuted' : 'Conversation muted');
      },
    },
    ...(isDirect ? [{ label: 'View profile', icon: 'person-outline' as const, onPress: () => navigation.navigate('UserProfile', { userId: other.id }) }] : []),
    ...(c.groupId ? [{ label: 'Open group ride', icon: 'people-outline' as const, onPress: () => navigation.navigate('GroupDashboard', { groupId: c.groupId! }) }] : []),
  ];

  const renderAttachment = (a: MessageAttachment, mine: boolean) => {
    if (a.kind === 'image') {
      const w = Math.min(bubbleMax, 240);
      return <MediaView media={a.media} radius={t.radius.md} style={{ width: w, height: w / mediaAspect(a.media, 0.75, 1.6) }} />;
    }
    if (a.kind === 'post') {
      return (
        <PressableScale
          onPress={() => navigation.navigate('PostDetail', { postId: a.postId })}
          scaleTo={0.98}
          accessibilityLabel={`Open post by ${a.author.name}`}
          style={{ width: Math.min(bubbleMax, 250), borderRadius: t.radius.md, overflow: 'hidden', backgroundColor: t.colors.surfaceAlt, borderWidth: 1, borderColor: t.colors.border }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10 }}>
            <Avatar user={a.author} size={24} />
            <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>
              {a.author.username}
            </Text>
          </View>
          <MediaView media={a.media} style={{ width: '100%', height: 190 }} />
          <Text variant="bodySm" color="textSecondary" numberOfLines={2} style={{ padding: 10 }}>
            {a.caption}
          </Text>
        </PressableScale>
      );
    }
    if (a.kind === 'unavailable') {
      return (
        <View style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceAlt, borderWidth: 1, borderColor: t.colors.border }}>
          <Text variant="bodySm" color="textMuted">
            This item is no longer available
          </Text>
        </View>
      );
    }
    if (a.kind === 'activity') return <ActivityEmbed activity={a.activity} style={{ width: bubbleMax, borderWidth: mine ? 0 : 1, borderColor: t.colors.border }} />;
    return <GroupEmbed group={a.group} style={{ width: bubbleMax }} />;
  };

  const renderItem = ({ item: m, index }: { item: Message; index: number }) => {
    const older = data[index + 1];
    const newer = data[index - 1];
    const showDay = !older || dayKey(older.createdAt) !== dayKey(m.createdAt);
    const mine = isMe(m.senderId);
    const sender = c.participants.find((p) => p.id === m.senderId);
    const firstOfRun = !older || older.senderId !== m.senderId || older.system || showDay;
    const lastOfRun = !newer || newer.senderId !== m.senderId || newer.system || dayKey(newer.createdAt) !== dayKey(m.createdAt);

    const day = showDay ? (
      <View style={{ alignItems: 'center', marginVertical: 12 }}>
        <View style={{ paddingHorizontal: 12, height: 24, borderRadius: t.radius.pill, backgroundColor: t.colors.surfaceAlt, justifyContent: 'center' }}>
          <Text variant="caption" color="textSecondary">
            {dayLabel(m.createdAt)}
          </Text>
        </View>
      </View>
    ) : null;

    if (m.system) {
      return (
        <View>
          {day}
          <Text variant="caption" color="textMuted" align="center" style={{ marginVertical: 8, paddingHorizontal: 32 }}>
            {m.text}
          </Text>
        </View>
      );
    }

    return (
      <View>
        {day}
        <View style={{ flexDirection: 'row', justifyContent: mine ? 'flex-end' : 'flex-start', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, marginTop: firstOfRun ? 10 : 3 }}>
          {!mine && !isDirect ? (
            <View style={{ width: 28 }}>{lastOfRun && sender ? <Avatar user={sender} size={28} onPress={() => navigation.navigate('UserProfile', { userId: sender.id })} /> : null}</View>
          ) : null}
          <View style={{ maxWidth: bubbleMax, alignItems: mine ? 'flex-end' : 'flex-start' }}>
            {!mine && !isDirect && firstOfRun && sender ? (
              <Text variant="caption" color="textSecondary" style={{ marginLeft: 6, marginBottom: 3 }}>
                {sender.name.split(' ')[0]}
              </Text>
            ) : null}
            {m.attachment ? renderAttachment(m.attachment, mine) : null}
            {m.text ? (
              <View
                style={{
                  marginTop: m.attachment ? 4 : 0,
                  paddingHorizontal: 14,
                  paddingVertical: 9,
                  borderRadius: t.radius.lg,
                  borderBottomRightRadius: mine && lastOfRun ? 6 : t.radius.lg,
                  borderBottomLeftRadius: !mine && lastOfRun ? 6 : t.radius.lg,
                  backgroundColor: mine ? t.colors.primary : t.colors.surfaceAlt,
                }}
              >
                <Text variant="body" color={mine ? 'onPrimary' : 'text'}>
                  {m.text}
                </Text>
              </View>
            ) : null}
            {lastOfRun ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3, marginHorizontal: 6 }}>
                <Text variant="caption" color="textMuted">
                  {formatTime(m.createdAt)}
                </Text>
                {mine && m.failed ? (
                  <PressableScale onPress={() => m.clientId && useMessageStore.getState().retry(m.clientId)} hitSlop={8} accessibilityLabel="Message not sent. Tap to try again" style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Icon name="alert-circle" size={13} color="danger" />
                    <Text variant="caption" color="danger">
                      Not sent · Tap to retry
                    </Text>
                  </PressableScale>
                ) : mine && m.pending ? (
                  <Text variant="caption" color="textMuted">
                    Sending…
                  </Text>
                ) : mine && m.id === lastOwnId ? (
                  <>
                    <Icon name={m.status === 'sent' ? 'checkmark' : 'checkmark-done'} size={13} color={m.status === 'read' ? 'info' : 'textMuted'} />
                    <Text variant="caption" color="textMuted">
                      {m.status === 'read' ? 'Seen' : m.status === 'delivered' ? 'Delivered' : 'Sent'}
                    </Text>
                  </>
                ) : null}
              </View>
            ) : null}
          </View>
        </View>
      </View>
    );
  };

  const typingUser = isLiveMode ? c.participants.find((p) => p.id === liveTyping?.[0]) : other;
  const typingRow = (isLiveMode ? !!typingUser : typing) && typingUser ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, marginTop: 10 }}>
      <Avatar user={typingUser} size={24} />
      <View style={{ paddingHorizontal: 14, height: 34, borderRadius: t.radius.pill, backgroundColor: t.colors.surfaceAlt, justifyContent: 'center' }}>
        <Text variant="bodySm" color="textSecondary">
          typing…
        </Text>
      </View>
    </View>
  ) : null;

  return (
    <Screen keyboard>
      <Header
        border
        center={
          <PressableScale
            onPress={() =>
              isDirect ? navigation.navigate('UserProfile', { userId: other.id }) : c.groupId ? navigation.navigate('GroupDashboard', { groupId: c.groupId }) : setInfoOpen(true)
            }
            scaleTo={0.98}
            accessibilityLabel={`Open ${conversationTitle(c)}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
          >
            <ConversationAvatar conversation={c} size={36} />
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Text variant="title" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {conversationTitle(c)}
                </Text>
                {isDirect && other.isVerified ? <Icon name="checkmark-circle" size={14} color="info" /> : null}
                {c.muted ? <Icon name="notifications-off" size={12} color="textMuted" /> : null}
              </View>
              <Text variant="caption" color="textSecondary" numberOfLines={1}>
                {conversationSubtitle(c)}
              </Text>
            </View>
          </PressableScale>
        }
        right={
          <>
            {c.kind === 'ride' && c.groupId ? (
              <IconButton icon="map-outline" onPress={() => navigation.navigate('GroupDashboard', { groupId: c.groupId! })} accessibilityLabel="Open group ride" size={44} />
            ) : null}
            <IconButton icon="ellipsis-vertical" onPress={() => setInfoOpen(true)} accessibilityLabel="Conversation options" size={44} />
          </>
        }
      />

      {threadLoading ? (
        <View style={{ flex: 1 }}>
          <LoadingState />
        </View>
      ) : (
        <FlatList
          ref={listRef}
          style={{ flex: 1 }}
          data={data}
          inverted
          keyExtractor={(m) => m.id}
          renderItem={renderItem}
          ListHeaderComponent={typingRow ?? undefined}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingVertical: 12 }}
          ListEmptyComponent={
            <EmptyState icon="chatbubble-ellipses-outline" title={`Say hello to ${conversationTitle(c)}`} message={isLiveMode ? 'Send a message to start the conversation.' : 'Messages in this prototype are stored only on this device.'} />
          }
        />
      )}

      {c.isRequest ? (
        <View style={{ padding: t.spacing.lg, borderTopWidth: 1, borderTopColor: t.colors.border, gap: 12 }}>
          <Banner
            tone="info"
            title={`${other.name} wants to message you`}
            text="They won't know you've seen this until you accept. Declining removes the request."
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button
              label="Decline"
              variant="secondary"
              style={{ flex: 1 }}
              onPress={() => {
                answerRequest(c.id, 'declined');
                toast('Request declined');
                navigation.goBack();
              }}
            />
            <Button
              label="Accept"
              style={{ flex: 1 }}
              onPress={() => {
                answerRequest(c.id, 'accepted');
                toast(`You can now chat with ${other.name}`, 'success');
              }}
            />
          </View>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, paddingHorizontal: 8, paddingTop: 8, paddingBottom: 10, borderTopWidth: 1, borderTopColor: t.colors.border }}>
          <IconButton icon="add" filled onPress={() => setAttachOpen(true)} accessibilityLabel="Attach" size={42} />
          <View style={{ flex: 1, minHeight: 42, maxHeight: 120, borderRadius: t.radius.pill, backgroundColor: t.colors.surfaceAlt, paddingHorizontal: 16, justifyContent: 'center' }}>
            <TextInput
              value={text}
              onChangeText={(v) => {
                setText(v);
                if (isLiveMode) useMessageStore.getState().setTyping(c.id, v.trim().length > 0);
              }}
              placeholder="Message"
              placeholderTextColor={t.colors.textMuted}
              selectionColor={t.colors.accent}
              multiline
              accessibilityLabel="Message"
              style={{ color: t.colors.text, fontFamily: t.typography.body.fontFamily, fontSize: t.typography.body.fontSize, paddingVertical: 9 }}
            />
          </View>
          <IconButton
            icon="arrow-up"
            onPress={sendText}
            disabled={!text.trim()}
            accessibilityLabel="Send message"
            background={t.colors.primary}
            color={t.colors.onPrimary}
            size={42}
          />
        </View>
      )}

      <ActionSheet visible={attachOpen} onClose={() => setAttachOpen(false)} title="Attach" options={attachOptions} />
      <ActionSheet visible={infoOpen} onClose={() => setInfoOpen(false)} title={conversationTitle(c)} subtitle={conversationSubtitle(c)} options={infoOptions} />

      <BottomSheet visible={picker === 'activity'} onClose={() => setPicker(null)} title="Share an activity" subtitle="Pick one of your journeys" scroll>
        {activities.length === 0 ? <EmptyState icon="navigate-outline" title="No activities yet" message="Record an activity to share it here." /> : null}
        {activities.slice(0, 15).map((a) => (
          <PressableScale
            key={a.id}
            scaleTo={0.99}
            accessibilityLabel={`Share activity ${a.title}`}
            onPress={() => {
              setPicker(null);
              submit({ attachment: { kind: 'activity', activity: toPreview(a) } });
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: t.spacing.lg, paddingVertical: 10 }}
          >
            <ActivityBadge type={a.type} size={40} />
            <View style={{ flex: 1 }}>
              <Text variant="bodyMedium" numberOfLines={1}>
                {a.title}
              </Text>
              <Text variant="caption" color="textSecondary" numberOfLines={1}>
                {formatDayDate(a.startedAt)} · {formatDistance(a.stats.distanceKm)} km
              </Text>
            </View>
            <Icon name="paper-plane-outline" size={18} color="accent" />
          </PressableScale>
        ))}
      </BottomSheet>

      <BottomSheet visible={picker === 'post'} onClose={() => setPicker(null)} title="Share a post" subtitle="Pick a post from your feed" scroll>
        {posts.length === 0 ? <EmptyState icon="grid-outline" title="No posts yet" message="Posts from your feed appear here to share." /> : null}
        {posts.slice(0, 15).map((p) => (
          <PressableScale
            key={p.id}
            scaleTo={0.99}
            accessibilityLabel={`Share post by ${p.author.username}`}
            onPress={() => {
              setPicker(null);
              submit({ attachment: { kind: 'post', postId: p.id, author: p.author, caption: p.caption, media: p.media[0] } });
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: t.spacing.lg, paddingVertical: 8 }}
          >
            <MediaView media={p.media[0]} radius={t.radius.sm} showVideoBadge={false} style={{ width: 52, height: 52 }} />
            <View style={{ flex: 1 }}>
              <Text variant="label" numberOfLines={1}>
                {p.author.username}
              </Text>
              <Text variant="caption" color="textSecondary" numberOfLines={2}>
                {p.caption}
              </Text>
            </View>
            <Icon name="paper-plane-outline" size={18} color="accent" />
          </PressableScale>
        ))}
      </BottomSheet>
    </Screen>
  );
}
