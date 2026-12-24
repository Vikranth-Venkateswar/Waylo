import { describe, expect, it, vi } from 'vitest';

import { withActorName } from '../notifications';

vi.mock('../index', () => ({ http: {} }));

const actor = { id: 'u1', username: 'meera', name: 'Meera Joshi', avatar: null } as never;

describe('withActorName', () => {
  it('puts the actor name in front of server text', () => {
    expect(withActorName({ actor, text: 'liked your post' })).toBe('Meera Joshi liked your post');
  });

  it('leaves text that already starts with the name alone', () => {
    expect(withActorName({ actor, text: 'Meera Joshi liked your post' })).toBe('Meera Joshi liked your post');
  });

  it('keeps system text without an actor unchanged', () => {
    expect(withActorName({ text: 'Your booking is confirmed.' })).toBe('Your booking is confirmed.');
  });
});
