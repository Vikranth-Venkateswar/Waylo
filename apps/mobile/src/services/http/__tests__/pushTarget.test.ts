import { describe, expect, it, vi } from 'vitest';

import { targetFromPushData } from '../notifications';

vi.mock('../index', () => ({ http: {} }));

describe('targetFromPushData', () => {
  it('opens the target the server sends as JSON', () => {
    expect(targetFromPushData({ type: 'comment', target: JSON.stringify({ kind: 'post', postId: 'p1' }) })).toEqual({ kind: 'post', postId: 'p1' });
    expect(targetFromPushData({ type: 'emergency', target: JSON.stringify({ kind: 'groupMap', groupId: 'g1' }) })).toEqual({ kind: 'groupMap', groupId: 'g1' });
    expect(targetFromPushData({ type: 'message', target: JSON.stringify({ kind: 'messageRequests' }) })).toEqual({ kind: 'messageRequests' });
  });

  it('maps booking and order targets like the notifications list does', () => {
    expect(targetFromPushData({ type: 'booking', target: JSON.stringify({ kind: 'booking', id: 'b1' }) })).toEqual({ kind: 'booking', bookingId: 'b1' });
    expect(targetFromPushData({ type: 'order', target: JSON.stringify({ kind: 'gearOrder' }) })).toEqual({ kind: 'myBookings', tab: 'orders' });
  });

  it('follows chat pushes from servers that only send targetKind / targetId', () => {
    expect(targetFromPushData({ type: 'message', targetKind: 'chat', targetId: 'c1' })).toEqual({ kind: 'chat', conversationId: 'c1' });
    expect(targetFromPushData({ type: 'message', targetKind: 'messageRequests', targetId: '' })).toEqual({ kind: 'messageRequests' });
  });

  it('ignores pushes it cannot open', () => {
    expect(targetFromPushData(undefined)).toBeNull();
    expect(targetFromPushData({})).toBeNull();
    expect(targetFromPushData({ target: '{not json' })).toBeNull();
    expect(targetFromPushData({ target: JSON.stringify({ kind: 'payout', id: 'x' }) })).toBeNull();
    expect(targetFromPushData({ target: JSON.stringify({ kind: 'post' }) })).toBeNull(); // no id
    expect(targetFromPushData({ target: JSON.stringify({ kind: 'chat', conversationId: '' }) })).toBeNull();
  });
});
