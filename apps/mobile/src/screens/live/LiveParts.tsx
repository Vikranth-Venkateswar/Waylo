/** Pieces shared by the host and viewer live screens. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, FlatList, type StyleProp, View, type ViewStyle } from 'react-native';
import { Avatar, Banner, EmptyState, Icon, IconButton, Input, LiveBadge, PressableScale, Text } from '../../components';
import { mapUserSummary } from '../../services/http/dto';
import type { LiveCommentDto, LiveSessionDto } from '../../services/http/live';
import { MAX_COMMENT_LENGTH } from '../../services/live/stream';
import { palette, useTheme } from '../../theme';
import { formatCount } from '../../utils/format';

export const REACTIONS = [
  { value: 'heart', emoji: '❤️' },
  { value: 'fire', emoji: '🔥' },
  { value: 'clap', emoji: '👏' },
  { value: 'wow', emoji: '😮' },
  { value: 'laugh', emoji: '😂' },
] as const;
export type Reaction = (typeof REACTIONS)[number]['value'];
const emojiOf = (reaction: string | undefined) => REACTIONS.find((r) => r.value === reaction)?.emoji ?? '❤️';

/* ───────────── Video area ───────────── */

/**
 * Where the picture goes. This build carries no video: with no streaming
 * provider the server says so, and even with one this app has no player SDK
 * yet. It never shows a pretend video.
 */
export function VideoStage({ session, role, children, height = 230 }: { session: LiveSessionDto; role: 'host' | 'viewer'; children?: React.ReactNode; height?: number }) {
  const t = useTheme();
  const interrupted = session.status === 'interrupted';
  const message = !session.video.available
    ? 'Video streaming is not configured on this server. Chat and viewers are live.'
    : role === 'host'
      ? 'This build of the app cannot send camera video yet. Chat and viewers are live.'
      : 'This build of the app cannot play the video stream yet. Chat and viewers are live.';
  return (
    <View style={{ height, backgroundColor: '#05070A', alignItems: 'center', justifyContent: 'center', paddingHorizontal: t.spacing.xxl, overflow: 'hidden' }}>
      <Icon name={interrupted ? 'cloud-offline-outline' : 'videocam-off-outline'} size={30} color="rgba(255,255,255,0.55)" />
      <Text variant="label" align="center" style={{ color: '#FFFFFF', marginTop: 10 }}>
        {interrupted ? (role === 'host' ? 'Connection interrupted' : 'The host lost connection') : 'No video in this session'}
      </Text>
      <Text variant="caption" align="center" style={{ color: 'rgba(255,255,255,0.65)', marginTop: 4 }}>
        {interrupted ? (role === 'host' ? 'Reconnecting… the session ends if you stay offline for a few minutes.' : 'Waiting for them to come back. The session ends if they stay offline.') : message}
      </Text>
      {children}
    </View>
  );
}

export function LiveStatusRow({ session, viewerCount, likeCount, style }: { session: LiveSessionDto; viewerCount: number; likeCount: number; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const onAir = session.status === 'live';
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 10 }, style]}>
      {onAir ? (
        <LiveBadge />
      ) : (
        <View style={{ paddingHorizontal: 8, height: 22, borderRadius: t.radius.xs, backgroundColor: session.status === 'interrupted' ? palette.amber : t.colors.surfaceAlt, justifyContent: 'center' }}>
          <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: 11, lineHeight: 14, letterSpacing: 0.6, color: session.status === 'interrupted' ? '#0A0C10' : t.colors.textSecondary }}>
            {session.status === 'interrupted' ? 'INTERRUPTED' : session.status === 'created' ? 'NOT ON AIR' : 'ENDED'}
          </Text>
        </View>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }} accessibilityLabel={`${viewerCount} watching`}>
        <Icon name="eye-outline" size={15} color="textSecondary" />
        <Text variant="label" color="textSecondary" tabular>
          {formatCount(viewerCount)}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }} accessibilityLabel={`${likeCount} reactions`}>
        <Icon name="heart-outline" size={15} color="textSecondary" />
        <Text variant="label" color="textSecondary" tabular>
          {formatCount(likeCount)}
        </Text>
      </View>
      {session.subscribersOnly ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Icon name="lock-closed-outline" size={14} color="textSecondary" />
          <Text variant="caption" color="textSecondary">
            Subscribers
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/* ───────────── Comment stream ───────────── */

function CommentRow({ comment: c, onLongPress }: { comment: LiveCommentDto; onLongPress?: (c: LiveCommentDto) => void }) {
  const t = useTheme();
  const user = useMemo(() => mapUserSummary(c.user), [c.user]);
  const press = onLongPress ? () => onLongPress(c) : undefined;

  return (
    <PressableScale scaleTo={0.99} onLongPress={press} disabled={!press} style={{ flexDirection: 'row', gap: 10, paddingHorizontal: t.spacing.lg, paddingVertical: 6 }}>
      <Avatar user={user} size={28} />
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text variant="label" color="textSecondary" numberOfLines={1}>
            {user.name}
          </Text>
          {c.isHost ? (
            <View style={{ paddingHorizontal: 5, borderRadius: 4, backgroundColor: t.colors.accentSoft }}>
              <Text variant="micro" color="accent">
                Host
              </Text>
            </View>
          ) : null}
        </View>
        <Text variant="body">{c.text}</Text>
      </View>
    </PressableScale>
  );
}

/** Newest at the bottom, like a chat. `comments` is oldest first. */
export function CommentStream({
  comments,
  onLongPress,
  emptyText,
  style,
}: {
  comments: LiveCommentDto[];
  onLongPress?: (c: LiveCommentDto) => void;
  emptyText: string;
  style?: StyleProp<ViewStyle>;
}) {
  const data = useMemo(() => [...comments].reverse(), [comments]);
  if (data.length === 0) {
    return (
      <View style={[{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }, style]}>
        <Icon name="chatbubbles-outline" size={26} color="textMuted" />
        <Text variant="bodySm" color="textMuted" align="center" style={{ marginTop: 8 }}>
          {emptyText}
        </Text>
      </View>
    );
  }
  return (
    <FlatList
      inverted
      style={[{ flex: 1 }, style]}
      data={data}
      keyExtractor={(c) => c.id}
      renderItem={({ item }) => <CommentRow comment={item} onLongPress={onLongPress} />}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      initialNumToRender={20}
      contentContainerStyle={{ paddingVertical: 8 }}
    />
  );
}

/* ───────────── Composer ───────────── */

export function LiveComposer({
  onSend,
  disabledReason,
  left,
  placeholder = 'Say something…',
}: {
  onSend: (text: string) => Promise<boolean>;
  /** When set, the input is replaced by this explanation (muted, comments off, not on air). */
  disabledReason?: string;
  left?: React.ReactNode;
  placeholder?: string;
}) {
  const t = useTheme();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const submit = async () => {
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    const ok = await onSend(value);
    setSending(false);
    if (ok) setText('');
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: t.spacing.md, paddingVertical: 8, borderTopWidth: 1, borderTopColor: t.colors.border, backgroundColor: t.colors.bg }}>
      {left}
      {disabledReason ? (
        <View style={{ flex: 1, minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceAlt }}>
          <Text variant="bodySm" color="textMuted">
            {disabledReason}
          </Text>
        </View>
      ) : (
        <>
          <Input value={text} onChangeText={setText} placeholder={placeholder} maxLength={MAX_COMMENT_LENGTH} returnKeyType="send" onSubmitEditing={submit} blurOnSubmit={false} containerStyle={{ flex: 1 }} accessibilityLabel="Comment" />
          <IconButton icon="send" onPress={submit} disabled={!text.trim() || sending} color={text.trim() ? 'accent' : 'textMuted'} accessibilityLabel="Send comment" size={44} />
        </>
      )}
    </View>
  );
}

/* ───────────── Reactions ───────────── */

/** One emoji drifting up the side each time `seq` changes. */
export function ReactionBurst({ seq, reaction }: { seq: number; reaction?: string }) {
  const [items, setItems] = useState<{ id: number; emoji: string; x: number; anim: Animated.Value }[]>([]);
  const last = useRef(seq);
  useEffect(() => {
    if (seq === last.current) return;
    last.current = seq;
    const anim = new Animated.Value(0);
    const id = seq;
    setItems((list) => [...list.slice(-11), { id, emoji: emojiOf(reaction), x: (seq * 37) % 46, anim }]);
    Animated.timing(anim, { toValue: 1, duration: 1500, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => setItems((list) => list.filter((i) => i.id !== id)));
  }, [seq, reaction]);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', right: 10, bottom: 8, width: 70, height: 190 }}>
      {items.map((i) => (
        <Animated.Text
          key={i.id}
          style={{
            position: 'absolute',
            bottom: 0,
            right: i.x,
            fontSize: 24,
            opacity: i.anim.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 0.9, 0] }),
            transform: [{ translateY: i.anim.interpolate({ inputRange: [0, 1], outputRange: [0, -170] }) }, { scale: i.anim.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.6, 1.15, 1] }) }],
          }}
        >
          {i.emoji}
        </Animated.Text>
      ))}
    </View>
  );
}

/** Shown in place of the room when it cannot be used (demo mode, ended, removed, not allowed). */
export function RoomNotice({ icon, title, message, action, onAction }: { icon: React.ComponentProps<typeof Icon>['name']; title: string; message: string; action?: string; onAction?: () => void }) {
  return (
    <View style={{ flex: 1, justifyContent: 'center' }}>
      <EmptyState icon={icon} title={title} message={message} action={action} onAction={onAction} />
    </View>
  );
}

export const DEMO_NOTICE = 'Live streaming needs a server. This app is running on sample data, so there are no live sessions or viewers to show.';

export function DemoLiveBanner() {
  return <Banner tone="info" icon="cloud-offline-outline" title="Connect to a server to use live" text={DEMO_NOTICE} />;
}
