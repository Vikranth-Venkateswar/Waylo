import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActionSheet, type ActionSheetOption, Avatar, BottomSheet, ConfirmDialog, FollowButton, Header, IconButton, LoadingState, PressableScale, ReportSheet, Text } from '../../components';
import { useLiveRoom } from '../../hooks/live';
import { type ScreenProps, useAppNavigation } from '../../navigation/types';
import { mapUserSummary } from '../../services/http/dto';
import type { LiveCommentDto } from '../../services/http/live';
import { endReasonText, liveErrorText } from '../../services/live/stream';
import { isMe } from '../../stores/authStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { CommentStream, DEMO_NOTICE, LiveComposer, LiveStatusRow, type Reaction, ReactionBurst, REACTIONS, RoomNotice, VideoStage } from './LiveParts';

/** Watching someone's live session: comments and reactions. */
export function LiveViewerScreen({ route }: ScreenProps<'LiveViewer'>) {
  const { sessionId } = route.params;
  const t = useTheme();
  const nav = useAppNavigation();
  const insets = useSafeAreaInsets();
  const { state, sendComment, sendReaction } = useLiveRoom(sessionId);
  const { session } = state;
  const blockUser = useSettingsStore((s) => s.blockUser);
  const [menu, setMenu] = useState(false);
  const [reactions, setReactions] = useState(false);
  const [report, setReport] = useState<{ type: 'liveSession' | 'liveComment'; id: string } | null>(null);
  const [commentMenu, setCommentMenu] = useState<LiveCommentDto | null>(null);
  const [confirmBlock, setConfirmBlock] = useState(false);

  const notice = (icon: React.ComponentProps<typeof RoomNotice>['icon'], title: string, message: string) => (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <Header title="Live" close />
      <RoomNotice icon={icon} title={title} message={message} action="Close" onAction={() => nav.goBack()} />
    </View>
  );

  if (state.phase === 'unavailable') {
    if (state.reason === 'demo') return notice('cloud-offline-outline', 'Connect to a server to use live', DEMO_NOTICE);
    if (state.reason === 'subscribers_only') return notice('lock-closed-outline', 'Subscribers only', 'This live session is for the creator’s subscribers. Subscribe from their profile to join.');
    return notice('radio-outline', 'Session not available', liveErrorText(state.reason ?? ''));
  }
  if (state.phase === 'removed') return notice('remove-circle-outline', 'You were removed', 'The host removed you from this live session. You cannot rejoin it.');
  if (state.phase === 'ended') return notice('checkmark-circle-outline', 'Live ended', endReasonText(state.reason, session?.status));
  if (!session) {
    return (
      <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
        <Header title="Live" close />
        <LoadingState />
      </View>
    );
  }
  // The host opened their own session from a list: they belong on the host screen.
  if (state.role === 'host' || isMe(session.host.id)) {
    return notice('radio-outline', 'This is your session', 'Open it from the Live screen to manage it.');
  }

  const host = mapUserSummary(session.host);
  const onAir = session.status === 'live';
  const composerOff = state.phase === 'connecting' ? 'Reconnecting…' : !onAir ? 'Waiting for the host to come back…' : state.muted ? 'The host muted you in this session.' : !session.commentsEnabled ? 'Comments are turned off.' : undefined;
  const canReact = onAir && state.phase === 'joined';

  const react = (r: Reaction) => {
    setReactions(false);
    void sendReaction(r);
  };

  const options: ActionSheetOption[] = [
    { label: 'Report this live session', icon: 'flag-outline', onPress: () => setTimeout(() => setReport({ type: 'liveSession', id: session.id }), 280) },
    { label: `Block ${host.name}`, subtitle: 'You leave this session and stop seeing each other', icon: 'ban-outline', danger: true, onPress: () => setTimeout(() => setConfirmBlock(true), 280) },
  ];
  const commentOptions: ActionSheetOption[] = commentMenu
    ? [{ label: 'Report this comment', icon: 'flag-outline', onPress: () => setTimeout(() => setReport({ type: 'liveComment', id: commentMenu.id }), 280) }]
    : [];

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Header title={session.title} close actions={[{ icon: 'ellipsis-horizontal', label: 'More options', onPress: () => setMenu(true) }]} />
      <VideoStage session={session} role="viewer">
        <ReactionBurst seq={state.reactionSeq} reaction={state.lastReaction} />
      </VideoStage>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: t.spacing.lg, paddingTop: 10 }}>
        <PressableScale onPress={() => nav.push('UserProfile', { userId: host.id })} accessibilityLabel={`Open ${host.name}'s profile`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
          <Avatar user={host} size={38} ring="live" />
          <View style={{ flex: 1 }}>
            <Text variant="label" numberOfLines={1}>
              {host.name}
            </Text>
            <Text variant="caption" color="textSecondary" numberOfLines={1}>
              @{host.username}
            </Text>
          </View>
        </PressableScale>
        <FollowButton user={host} />
      </View>
      <LiveStatusRow session={session} viewerCount={state.viewerCount} likeCount={state.likeCount} style={{ paddingHorizontal: t.spacing.lg, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: t.colors.border }} />
      {session.description ? (
        <Text variant="bodySm" color="textSecondary" numberOfLines={2} style={{ paddingHorizontal: t.spacing.lg, paddingTop: 8 }}>
          {session.description}
        </Text>
      ) : null}

      <CommentStream comments={state.comments} onLongPress={(c) => (isMe(c.user.id) ? undefined : setCommentMenu(c))} emptyText="No comments yet. Say hello." />

      <View style={{ paddingBottom: insets.bottom }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: t.spacing.md, paddingTop: 6 }}>
          <IconButton icon="heart-outline" onPress={() => void sendReaction('heart')} disabled={!canReact} accessibilityLabel="Like" size={42} />
          <IconButton icon="happy-outline" onPress={() => setReactions(true)} disabled={!canReact} accessibilityLabel="Choose a reaction" size={42} />
        </View>
        <LiveComposer
          disabledReason={composerOff}
          onSend={async (text) => {
            const code = await sendComment(text);
            if (code) toast(liveErrorText(code), 'danger');
            return !code;
          }}
        />
      </View>

      <BottomSheet visible={reactions} onClose={() => setReactions(false)} title="React">
        <View style={{ flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.lg }}>
          {REACTIONS.map((r) => (
            <PressableScale key={r.value} onPress={() => react(r.value)} scaleTo={0.85} accessibilityLabel={`React with ${r.value}`} style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 26, lineHeight: 32 }}>{r.emoji}</Text>
            </PressableScale>
          ))}
        </View>
      </BottomSheet>
      <ActionSheet visible={menu} onClose={() => setMenu(false)} options={options} />
      <ActionSheet visible={!!commentMenu} onClose={() => setCommentMenu(null)} title={commentMenu?.user.name} subtitle={commentMenu?.text} options={commentOptions} />
      <ReportSheet visible={!!report} onClose={() => setReport(null)} targetType={report?.type ?? 'liveSession'} targetId={report?.id ?? session.id} title={report?.type === 'liveComment' ? 'Report comment' : 'Report live session'} />
      <ConfirmDialog
        visible={confirmBlock}
        title={`Block ${host.name}?`}
        message="You will leave this live session. They are not told that you blocked them."
        confirmLabel="Block"
        danger
        icon="ban-outline"
        onCancel={() => setConfirmBlock(false)}
        onConfirm={() => {
          setConfirmBlock(false);
          blockUser(host.id);
          toast(`${host.name} is blocked`, 'info');
          nav.goBack();
        }}
      />
    </KeyboardAvoidingView>
  );
}
