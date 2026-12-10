import { describe, expect, it } from 'vitest';
import type { LiveCommentDto, LiveSessionDto } from '../../http/live';
import { initialRoomState, liveRoomReducer, MAX_COMMENTS, mergeComments } from '../stream';

const user = { id: 'u1', username: 'asha', name: 'Asha', avatarSeed: 1, isVerified: false };
const comment = (id: string, at: number, extra: Partial<LiveCommentDto> = {}): LiveCommentDto => ({
  id,
  sessionId: 's1',
  kind: 'comment',
  text: `c${id}`,
  user,
  isHost: false,
  createdAt: new Date(1_700_000_000_000 + at * 1000).toISOString(),
  ...extra,
});
const session: LiveSessionDto = {
  id: 's1',
  host: user,
  title: 'Ride',
  description: '',
  category: 'general',
  status: 'live',
  isLive: true,
  subscribersOnly: false,
  commentsEnabled: true,
  viewerCount: 3,
  peakViewers: 3,
  totalViewers: 3,
  likeCount: 5,
  createdAt: new Date().toISOString(),
  video: { available: false, provider: 'none' },
  recording: { consented: false, active: false },
};
const joined = liveRoomReducer(initialRoomState, { type: 'joined', session, role: 'viewer', muted: false });

describe('mergeComments', () => {
  it('appends new comments oldest first and ignores duplicates', () => {
    let list = mergeComments([], [comment('b', 2), comment('a', 1)]);
    expect(list.map((c) => c.id)).toEqual(['a', 'b']);
    list = mergeComments(list, [comment('b', 2)]);
    expect(list).toHaveLength(2);
    list = mergeComments(list, [comment('c', 3)]);
    expect(list.map((c) => c.id)).toEqual(['a', 'b', 'c']);
  });
  it('places late-arriving history before newer live comments', () => {
    const list = mergeComments([comment('n', 10)], [comment('o1', 1), comment('o2', 2)]);
    expect(list.map((c) => c.id)).toEqual(['o1', 'o2', 'n']);
  });
  it('keeps only the newest MAX_COMMENTS', () => {
    let list: LiveCommentDto[] = [];
    for (let i = 0; i < MAX_COMMENTS + 25; i++) list = mergeComments(list, [comment(`c${i}`, i)]);
    expect(list).toHaveLength(MAX_COMMENTS);
    expect(list[0].id).toBe('c25');
  });
});

describe('liveRoomReducer', () => {
  it('takes counts from the session on join', () => {
    expect(joined).toMatchObject({ phase: 'joined', viewerCount: 3, likeCount: 5, role: 'viewer' });
  });
  it('adds a comment once; a duplicate delivery returns the same state', () => {
    const c = comment('c', 1);
    const a = liveRoomReducer(joined, { type: 'comment', comment: c });
    expect(a.comments.map((x) => x.id)).toEqual(['c']);
    expect(liveRoomReducer(a, { type: 'comment', comment: c })).toBe(a);
  });
  it('removes a hidden comment', () => {
    let s = liveRoomReducer(joined, { type: 'comment', comment: comment('s', 1) });
    s = liveRoomReducer(s, { type: 'comment', comment: comment('x', 2) });
    s = liveRoomReducer(s, { type: 'commentHidden', commentId: 'x' });
    expect(s.comments.map((c) => c.id)).toEqual(['s']);
  });
  it('never lets the like count go backwards and counts each reaction', () => {
    let s = liveRoomReducer(joined, { type: 'like', likeCount: 9, reaction: 'fire' });
    s = liveRoomReducer(s, { type: 'like', likeCount: 7 });
    expect(s.likeCount).toBe(9);
    expect(s.reactionSeq).toBe(2);
    expect(s.lastReaction).toBe('heart');
  });
  it('tracks interruption and recovery', () => {
    let s = liveRoomReducer(joined, { type: 'status', status: 'interrupted' });
    expect(s.session).toMatchObject({ status: 'interrupted', isLive: true });
    s = liveRoomReducer(s, { type: 'status', status: 'live' });
    expect(s.session?.status).toBe('live');
  });
  it('an ended or removed room ignores everything that follows', () => {
    const ended = liveRoomReducer(joined, { type: 'ended', status: 'ended', reason: 'host_disconnected' });
    expect(ended).toMatchObject({ phase: 'ended', reason: 'host_disconnected' });
    expect(ended.session?.isLive).toBe(false);
    expect(liveRoomReducer(ended, { type: 'comment', comment: comment('late', 9) })).toBe(ended);
    expect(liveRoomReducer(ended, { type: 'joined', session, role: 'viewer', muted: false })).toBe(ended);
    const removed = liveRoomReducer(joined, { type: 'removed' });
    expect(liveRoomReducer(removed, { type: 'viewers', viewerCount: 4 })).toBe(removed);
  });
  it('a dropped connection shows as connecting until the room is re-joined', () => {
    const s = liveRoomReducer(joined, { type: 'reconnecting' });
    expect(s.phase).toBe('connecting');
    expect(liveRoomReducer(s, { type: 'joined', session, role: 'viewer', muted: true })).toMatchObject({ phase: 'joined', muted: true });
  });
});
