import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActionSheet, type ActionSheetOption, Avatar, BottomSheet, Button, ConfirmDialog, EmptyState, Header, IconButton, LoadingState, Text } from '../../components';
import { useLiveRoom } from '../../hooks/live';
import { type ScreenProps, useAppNavigation } from '../../navigation/types';
import { mapUserSummary } from '../../services/http/dto';
import { type LiveCommentDto, liveApi } from '../../services/http/live';
import { endReasonText, liveErrorText } from '../../services/live/stream';
import { realtime } from '../../services/realtime';
import { errorMessage } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { CommentStream, DEMO_NOTICE, LiveComposer, LiveStatusRow, ReactionBurst, RoomNotice, VideoStage } from './LiveParts';

const HEARTBEAT_MS = 10_000;

function ViewersSheet({ sessionId, visible, onClose }: { sessionId: string; visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const q = useQuery({ queryKey: ['live', 'viewers', sessionId], queryFn: async () => (await liveApi.viewers(sessionId, { limit: 50 })).items, enabled: visible, refetchInterval: visible ? 8000 : false, staleTime: 0 });
  const act = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      toast(done, 'success');
      void q.refetch();
    } catch (e) {
      toast(errorMessage(e, 'That did not work. Try again.'), 'danger');
    }
  };
  const rows = q.data ?? [];
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Watching now" subtitle={rows.length ? `${rows.length} ${rows.length === 1 ? 'person' : 'people'}` : undefined} scroll>
      {rows.length === 0 ? (
        <EmptyState icon="eye-outline" title={q.isLoading ? 'Loading…' : 'Nobody is watching yet'} style={{ paddingVertical: 24 }} />
      ) : (
        <View style={{ paddingBottom: 8 }}>
          {rows.map((r) => {
            const user = mapUserSummary(r.user);
            return (
              <View key={user.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: t.spacing.lg, paddingVertical: 8 }}>
                <Avatar user={user} size={38} />
                <View style={{ flex: 1 }}>
                  <Text variant="label" numberOfLines={1}>
                    {user.name}
                  </Text>
                  <Text variant="caption" color="textSecondary" numberOfLines={1}>
                    @{user.username}
                    {r.muted ? ' · muted' : ''}
                  </Text>
                </View>
                <Button label={r.muted ? 'Unmute' : 'Mute'} size="sm" variant="secondary" onPress={() => act(() => (r.muted ? liveApi.unmute(sessionId, user.id) : liveApi.mute(sessionId, user.id)), r.muted ? `${user.name} can comment again` : `${user.name} is muted`)} />
                <Button label="Remove" size="sm" variant="dangerSoft" onPress={() => act(() => liveApi.remove(sessionId, user.id), `${user.name} was removed`)} />
              </View>
            );
          })}
        </View>
      )}
    </BottomSheet>
  );
}

/** The broadcaster's view: status, viewers, the comment stream and moderation. */
export function LiveHostScreen({ route }: ScreenProps<'LiveHost'>) {
  const { sessionId } = route.params;
  const t = useTheme();
  const nav = useAppNavigation();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const { state, sendComment, apply } = useLiveRoom(sessionId);
  const { session } = state;
  const [busy, setBusy] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [viewers, setViewers] = useState(false);
  const [menuFor, setMenuFor] = useState<LiveCommentDto | null>(null);

  const onAir = session?.status === 'live' || session?.status === 'interrupted';

  // While this screen is open and the session is on air, tell the server the host is still here.
  useEffect(() => {
    if (!onAir) return;
    const beat = () => {
      realtime
        .request<{ status: string }>('live:heartbeat', { sessionId })
        .catch(() => liveApi.heartbeat(sessionId))
        .then((r) => {
          if (r?.status) apply({ type: 'status', status: r.status });
        })
        .catch(() => undefined);
    };
    beat();
    const timer = setInterval(beat, HEARTBEAT_MS);
    return () => clearInterval(timer);
  }, [onAir, sessionId, apply]);

  const goOnAir = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const s = await liveApi.start(sessionId);
      apply({ type: 'joined', session: s, role: 'host', muted: false });
      // Join the room now that it exists, so comments and viewer counts arrive.
      realtime
        .request<{ session: typeof s; role: 'host'; muted: boolean }>('live:join', { sessionId })
        .then((ack) => apply({ type: 'joined', session: ack.session, role: 'host', muted: false }))
        .catch(() => undefined);
      void qc.invalidateQueries({ queryKey: ['live'] });
    } catch (e) {
      toast(errorMessage(e, 'Could not go on air. Try again.'), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const end = async () => {
    setConfirmEnd(false);
    setBusy(true);
    try {
      const s = await liveApi.end(sessionId);
      apply({ type: 'ended', status: s.status, reason: s.endReason });
      void qc.invalidateQueries({ queryKey: ['live'] });
    } catch (e) {
      toast(errorMessage(e, 'The session could not be ended. Try again.'), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const toggleComments = async () => {
    if (!session) return;
    try {
      const s = await liveApi.update(sessionId, { commentsEnabled: !session.commentsEnabled });
      apply({ type: 'settings', title: s.title, description: s.description, commentsEnabled: s.commentsEnabled });
      toast(s.commentsEnabled ? 'Comments are on' : 'Comments are off', 'info');
    } catch (e) {
      toast(errorMessage(e, 'That setting could not be changed.'), 'danger');
    }
  };

  const moderate = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      toast(done, 'success');
    } catch (e) {
      toast(errorMessage(e, 'That did not work. Try again.'), 'danger');
    }
  };

  const menu: ActionSheetOption[] = menuFor
    ? [
        { label: 'Hide this comment', icon: 'eye-off-outline' as const, onPress: () => void moderate(() => liveApi.hideComment(sessionId, menuFor.id), 'Comment hidden') },
        ...(menuFor.isHost
          ? []
          : [
              { label: `Mute ${menuFor.user.name}`, subtitle: 'They can watch but not comment', icon: 'mic-off-outline' as const, onPress: () => void moderate(() => liveApi.mute(sessionId, menuFor.user.id), `${menuFor.user.name} is muted`) },
              { label: `Remove ${menuFor.user.name}`, subtitle: 'They cannot rejoin this session', icon: 'person-remove-outline' as const, danger: true, onPress: () => void moderate(() => liveApi.remove(sessionId, menuFor.user.id), `${menuFor.user.name} was removed`) },
            ]),
      ]
    : [];

  if (state.phase === 'unavailable') {
    return (
      <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
        <Header title="Live" close />
        <RoomNotice icon="radio-outline" title={state.reason === 'demo' ? 'Connect to a server to use live' : 'Session not available'} message={state.reason === 'demo' ? DEMO_NOTICE : liveErrorText(state.reason ?? '')} action="Close" onAction={() => nav.goBack()} />
      </View>
    );
  }
  if (state.phase === 'ended') {
    return (
      <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
        <Header title="Live ended" close />
        <RoomNotice icon="checkmark-circle-outline" title="Your live session has ended" message={endReasonText(state.reason, session?.status)} action="Close" onAction={() => nav.goBack()} />
      </View>
    );
  }

  if (!session) {
    return (
      <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
        <Header title="Live" close />
        <LoadingState />
      </View>
    );
  }
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Header
        title={session.title}
        close
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {onAir ? <IconButton icon="people-outline" onPress={() => setViewers(true)} accessibilityLabel="See who is watching" size={44} /> : null}
            <IconButton icon={session.commentsEnabled ? 'chatbubble-outline' : 'chatbubble-ellipses-outline'} color={session.commentsEnabled ? 'text' : 'textMuted'} onPress={toggleComments} accessibilityLabel={session.commentsEnabled ? 'Turn comments off' : 'Turn comments on'} size={44} />
          </View>
        }
      />
      <VideoStage session={session} role="host">
        <ReactionBurst seq={state.reactionSeq} reaction={state.lastReaction} />
      </VideoStage>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.spacing.lg, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: t.colors.border }}>
        <LiveStatusRow session={session} viewerCount={state.viewerCount} likeCount={state.likeCount} style={{ flex: 1 }} />
        {onAir ? <Button label="End" size="sm" variant="danger" onPress={() => setConfirmEnd(true)} loading={busy} /> : null}
      </View>

      {session.status === 'created' ? (
        <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: t.spacing.xxl, gap: 12 }}>
          <Text variant="h3" align="center">
            Ready when you are
          </Text>
          <Text variant="bodySm" color="textSecondary" align="center">
            Viewers can join once you go on air. Keep this screen open while you are live: if the app loses connection for a few minutes the session ends by itself.
          </Text>
          <Button label="Go on air" icon="radio-outline" onPress={goOnAir} loading={busy} full size="lg" />
          <Button label="Cancel session" variant="ghost" onPress={end} disabled={busy} full />
        </View>
      ) : (
        <>
          <CommentStream comments={state.comments} onLongPress={setMenuFor} emptyText="Comments from your viewers appear here. Press and hold one to moderate." />
          <View style={{ paddingBottom: insets.bottom }}>
            <LiveComposer
              placeholder="Comment as host…"
              disabledReason={state.phase === 'connecting' ? 'Reconnecting…' : undefined}
              onSend={async (text) => {
                const code = await sendComment(text);
                if (code) toast(liveErrorText(code), 'danger');
                return !code;
              }}
            />
          </View>
        </>
      )}

      <ViewersSheet sessionId={sessionId} visible={viewers} onClose={() => setViewers(false)} />
      <ActionSheet visible={!!menuFor} onClose={() => setMenuFor(null)} title={menuFor ? menuFor.user.name : undefined} subtitle={menuFor?.text} options={menu} />
      <ConfirmDialog visible={confirmEnd} title="End your live session?" message="Everyone watching is told it has ended. This cannot be undone." confirmLabel="End session" danger icon="stop-circle-outline" onConfirm={end} onCancel={() => setConfirmEnd(false)} />
    </KeyboardAvoidingView>
  );
}
