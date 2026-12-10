/**
 * Data hooks for live streaming (live mode only: these features need a
 * server, so in demo mode every hook reports "nothing" and screens show an
 * honest empty state instead of invented viewers or earnings).
 */
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useReducer, useRef } from 'react';
import { isLiveMode, liveStreamingEnabled } from '../config/runtime';
import { isHttpError } from '../services/http';
import { type LiveCommentDto, type LiveSessionDto, liveApi } from '../services/http/live';
import { initialRoomState, type LiveRoomEvent, liveRoomReducer } from '../services/live/stream';
import { realtime, RealtimeError } from '../services/realtime';
import { isMe } from '../stores/authStore';

/** The session a user is broadcasting right now, or null. Drives the LIVE indicator on a profile. */
export function useActiveLive(userId: string | undefined) {
  const q = useQuery({
    queryKey: ['live', 'active', userId],
    queryFn: () => liveApi.activeFor(userId!),
    enabled: isLiveMode && liveStreamingEnabled && !!userId,
    staleTime: 20_000,
    refetchInterval: 60_000,
  });
  return { session: q.data ?? null, isLive: !!q.data?.isLive, refetch: q.refetch };
}

/** Sessions on air that the viewer may see. */
export function useLiveNow() {
  const q = useQuery({ queryKey: ['live', 'now'], queryFn: async () => (await liveApi.discover({ limit: 30 })).items, enabled: isLiveMode && liveStreamingEnabled, staleTime: 10_000, refetchInterval: 20_000 });
  return { sessions: q.data ?? [], isLoading: isLiveMode && q.isLoading, refetch: q.refetch, isRefetching: q.isRefetching };
}

export function useLiveEligibility() {
  const q = useQuery({ queryKey: ['live', 'eligibility'], queryFn: liveApi.eligibility, enabled: isLiveMode, staleTime: 30_000 });
  return { eligibility: q.data, isLoading: isLiveMode && q.isLoading, refetch: q.refetch };
}

/** The signed-in user's own sessions, newest first; `open` is the one that is not over yet. */
export function useMyLiveSessions() {
  const q = useQuery({ queryKey: ['live', 'mine'], queryFn: async () => (await liveApi.mine({ limit: 20 })).items, enabled: isLiveMode, staleTime: 10_000 });
  const sessions = q.data ?? [];
  const open = sessions.find((s) => s.status === 'created' || s.status === 'live' || s.status === 'interrupted') ?? null;
  return { sessions, open, isLoading: isLiveMode && q.isLoading, refetch: q.refetch };
}

const errorCode = (e: unknown): string => (e instanceof RealtimeError ? e.code : isHttpError(e) ? String(e.status) : 'unknown');

/**
 * One live session, joined over the realtime connection: the comment stream,
 * counts and status, kept current by socket events and re-joined after every
 * reconnect. Leaves the room when the screen closes.
 */
export function useLiveRoom(sessionId: string) {
  const [state, dispatch] = useReducer(liveRoomReducer, initialRoomState);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const send = (e: LiveRoomEvent) => {
      if (alive.current) dispatch(e);
    };
    if (!isLiveMode) {
      send({ type: 'unavailable', reason: 'demo' });
      return;
    }
    const mine = (p: { sessionId?: string }) => p?.sessionId === sessionId;

    const join = async () => {
      try {
        const ack = await realtime.request<{ session: LiveSessionDto; role: 'host' | 'viewer'; muted: boolean }>('live:join', { sessionId });
        send({ type: 'joined', session: ack.session, role: ack.role, muted: ack.muted });
        // Late joiners (and reconnects) catch up on what was said.
        liveApi
          .comments(sessionId, { limit: 50 })
          .then((page) => send({ type: 'history', comments: page.items }))
          .catch(() => undefined);
      } catch (e) {
        const code = errorCode(e);
        if (code === 'removed') return send({ type: 'removed' });
        if (code === 'not_live') {
          // Either it has not started (the host opens it before going on air) or it is over.
          try {
            const s = await liveApi.get(sessionId);
            if (s.status === 'ended' || s.status === 'terminated') return send({ type: 'ended', status: s.status, reason: s.endReason });
            if (isMe(s.host.id)) return send({ type: 'joined', session: s, role: 'host', muted: false });
          } catch {
            /* fall through */
          }
          return send({ type: 'unavailable', reason: code });
        }
        if (code === 'not_found' || code === 'subscribers_only') return send({ type: 'unavailable', reason: code });
        // Timeouts and connection drops: stay "connecting"; the next `ready` retries.
      }
    };

    const offs = [
      realtime.on('live:comment', (c: LiveCommentDto) => mine(c) && send({ type: 'comment', comment: c })),
      realtime.on('live:comment:hidden', (p) => mine(p) && send({ type: 'commentHidden', commentId: p.commentId })),
      realtime.on('live:viewers', (p) => mine(p) && send({ type: 'viewers', viewerCount: p.viewerCount })),
      realtime.on('live:like', (p) => mine(p) && send({ type: 'like', likeCount: p.likeCount, reaction: p.reaction })),
      realtime.on('live:settings', (p) => mine(p) && send({ type: 'settings', title: p.title, description: p.description, commentsEnabled: p.commentsEnabled })),
      realtime.on('live:status', (p) => mine(p) && send({ type: 'status', status: p.status })),
      realtime.on('live:ended', (p) => mine(p) && send({ type: 'ended', status: p.status, reason: p.reason })),
      realtime.on('live:muted', (p) => mine(p) && send({ type: 'muted', muted: !!p.muted })),
      realtime.on('live:removed', (p) => mine(p) && send({ type: 'removed' })),
      realtime.onReady(() => void join()),
      realtime.onStatus((s) => {
        if (s !== 'online') send({ type: 'reconnecting' });
      }),
    ];
    if (realtime.status() === 'online') void join();

    return () => {
      alive.current = false;
      offs.forEach((off) => off());
      realtime.request('live:leave', { sessionId }).catch(() => undefined);
    };
  }, [sessionId]);

  /** Sends a comment. Resolves with an error code the screen can show, or null on success. */
  const sendComment = useCallback(
    async (text: string, replyToId?: string): Promise<string | null> => {
      try {
        const ack = await realtime.request<{ comment: LiveCommentDto }>('live:comment', { sessionId, text, ...(replyToId ? { replyToId } : {}) });
        if (alive.current) dispatch({ type: 'comment', comment: ack.comment });
        return null;
      } catch (e) {
        return errorCode(e);
      }
    },
    [sessionId],
  );

  const sendReaction = useCallback(
    async (reaction: 'heart' | 'fire' | 'clap' | 'wow' | 'laugh' = 'heart'): Promise<void> => {
      try {
        // The server broadcasts the reaction to everyone in the room, the sender included.
        await realtime.request('live:like', { sessionId, reaction });
      } catch {
        // Reactions are best-effort (they are rate-limited on the server).
      }
    },
    [sessionId],
  );

  /** For results that arrive over HTTP (e.g. the host changed a setting). */
  const apply = useCallback((e: LiveRoomEvent) => {
    if (alive.current) dispatch(e);
  }, []);

  return { state, sendComment, sendReaction, apply };
}
