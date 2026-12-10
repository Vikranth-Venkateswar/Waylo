/**
 * Pure state for one live session as a phone sees it: the comment stream,
 * viewer and like counts, and the session's status. No React, no network, so
 * it is unit-tested in Node. `useLiveRoom` feeds it socket events.
 */
import type { LiveCommentDto, LiveSessionDto } from '../http/live';

/** Comments kept in memory; older ones scroll away. */
export const MAX_COMMENTS = 200;

export type RoomPhase = 'connecting' | 'joined' | 'ended' | 'removed' | 'unavailable';

export interface LiveRoomState {
  phase: RoomPhase;
  /** Why the room is `unavailable` (server error code) or why it ended. */
  reason?: string;
  session: LiveSessionDto | null;
  role: 'host' | 'viewer';
  muted: boolean;
  /** Oldest first. */
  comments: LiveCommentDto[];
  viewerCount: number;
  likeCount: number;
  /** Increases with every reaction received, so the screen can play one burst per reaction. */
  reactionSeq: number;
  lastReaction?: string;
}

export const initialRoomState: LiveRoomState = {
  phase: 'connecting',
  session: null,
  role: 'viewer',
  muted: false,
  comments: [],
  viewerCount: 0,
  likeCount: 0,
  reactionSeq: 0,
};

export type LiveRoomEvent =
  | { type: 'joined'; session: LiveSessionDto; role: 'host' | 'viewer'; muted: boolean }
  | { type: 'history'; comments: LiveCommentDto[] }
  | { type: 'comment'; comment: LiveCommentDto }
  | { type: 'commentHidden'; commentId: string }
  | { type: 'viewers'; viewerCount: number }
  | { type: 'like'; likeCount: number; reaction?: string }
  | { type: 'settings'; title: string; description: string; commentsEnabled: boolean }
  | { type: 'status'; status: string }
  | { type: 'ended'; status: string; reason?: string }
  | { type: 'muted'; muted: boolean }
  | { type: 'removed' }
  | { type: 'unavailable'; reason: string }
  | { type: 'reconnecting' };

const byTime = (a: LiveCommentDto, b: LiveCommentDto) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1);

/** Adds comments without duplicates, oldest first, capped at MAX_COMMENTS. */
export function mergeComments(current: LiveCommentDto[], incoming: LiveCommentDto[]): LiveCommentDto[] {
  if (incoming.length === 0) return current;
  const seen = new Set(current.map((c) => c.id));
  const fresh = incoming.filter((c) => !seen.has(c.id) && seen.add(c.id));
  if (fresh.length === 0) return current;
  const last = current[current.length - 1];
  // The usual case: one new comment that is newer than everything shown.
  const merged = fresh.length === 1 && (!last || byTime(last, fresh[0]) < 0) ? [...current, fresh[0]] : [...current, ...fresh].sort(byTime);
  return merged.length > MAX_COMMENTS ? merged.slice(merged.length - MAX_COMMENTS) : merged;
}

export function liveRoomReducer(state: LiveRoomState, event: LiveRoomEvent): LiveRoomState {
  // Once the room is over for this person, nothing brings it back.
  if (state.phase === 'ended' || state.phase === 'removed') return state;

  switch (event.type) {
    case 'joined':
      return {
        ...state,
        phase: 'joined',
        reason: undefined,
        session: event.session,
        role: event.role,
        muted: event.muted,
        viewerCount: event.session.viewerCount,
        likeCount: Math.max(state.likeCount, event.session.likeCount),
      };
    case 'reconnecting':
      return state.phase === 'joined' ? { ...state, phase: 'connecting' } : state;
    case 'unavailable':
      return { ...state, phase: 'unavailable', reason: event.reason };
    case 'history':
      return { ...state, comments: mergeComments(state.comments, event.comments) };
    case 'comment': {
      const comments = mergeComments(state.comments, [event.comment]);
      return comments === state.comments ? state : { ...state, comments };
    }
    case 'commentHidden': {
      const comments = state.comments.filter((c) => c.id !== event.commentId);
      return comments.length === state.comments.length ? state : { ...state, comments };
    }
    case 'viewers':
      return { ...state, viewerCount: Math.max(0, event.viewerCount) };
    case 'like':
      return { ...state, likeCount: Math.max(state.likeCount, event.likeCount), reactionSeq: state.reactionSeq + 1, lastReaction: event.reaction ?? 'heart' };
    case 'settings':
      return state.session ? { ...state, session: { ...state.session, title: event.title, description: event.description, commentsEnabled: event.commentsEnabled } } : state;
    case 'status':
      return state.session ? { ...state, session: { ...state.session, status: event.status, isLive: event.status === 'live' || event.status === 'interrupted' } } : state;
    case 'ended':
      return { ...state, phase: 'ended', reason: event.reason, session: state.session ? { ...state.session, status: event.status, isLive: false, endReason: event.reason } : state.session };
    case 'muted':
      return { ...state, muted: event.muted };
    case 'removed':
      return { ...state, phase: 'removed' };
  }
}

/* ───────────── Validation ───────────── */

export const MAX_COMMENT_LENGTH = 300;

/** What to tell someone when the server refuses a live action. */
export function liveErrorText(code: string): string {
  switch (code) {
    case 'not_found':
      return 'This live session is not available.';
    case 'not_live':
      return 'This live session is not on air.';
    case 'removed':
      return 'The host removed you from this live session.';
    case 'subscribers_only':
      return 'This live session is for subscribers only.';
    case 'muted':
      return 'The host muted you in this session.';
    case 'comments_disabled':
      return 'Comments are turned off for this session.';
    case 'rate_limited':
      return 'You are sending too fast. Wait a moment.';
    case 'not_joined':
      return 'Reconnecting to the session…';
    case 'timeout':
    case 'offline':
      return 'No connection to the server.';
    default:
      return 'Something went wrong. Try again.';
  }
}

/** Why a session ended, in words. */
export function endReasonText(reason: string | undefined, status?: string): string {
  if (status === 'terminated') return 'This live session was ended by the moderation team.';
  switch (reason) {
    case 'host_disconnected':
      return 'The host lost connection and the session ended.';
    case 'host_unavailable':
      return 'The host is no longer available.';
    case 'never_started':
      return 'This session was never started.';
    default:
      return 'The live session has ended.';
  }
}
