import { describe, expect, it, vi } from 'vitest';

import { mapAudience, mapPost, type PostDto } from '../socialDto';
import { parsePrice, priceProblem, rupees, subscriptionLine, subscriptionView } from '../subscriptions';

vi.mock('../index', () => ({ http: {} }));
vi.mock('../viewerState', () => ({ reportViewer: vi.fn(), setViewerSink: vi.fn() }));

const author = { id: 'u1', username: 'asha', name: 'Asha', avatarSeed: 1, isVerified: false };
const base: PostDto = { id: 'p1', author, kind: 'photo', media: [], caption: '', hashtags: [], createdAt: '2026-12-01T00:00:00Z', likeCount: 3, commentCount: 2, shareCount: 0, category: 'general' };

describe('locked exclusive posts', () => {
  it('maps a locked post to a preview with no caption, tags, location or media', () => {
    const post = mapPost({
      ...base,
      audience: 'subscribers',
      locked: true,
      lockedPreview: { mediaCount: 2, mediaTypes: ['image', 'video'], subscription: { creatorId: 'u1', priceMinor: 19_900, currency: 'INR', period: 'month' } },
    });
    expect(post.locked).toBe(true);
    expect(post.audience).toBe('subscribers');
    expect(post.media).toEqual([]);
    expect(post.caption).toBe('');
    expect(post.lockedPreview).toEqual({ mediaCount: 2, mediaTypes: ['image', 'video'], subscription: { creatorId: 'u1', priceMinor: 19_900, currency: 'INR', period: 'month' } });
    expect(post.likeCount).toBe(3);
  });

  it('drops caption, tags, location and media even if a locked payload carried them', () => {
    const post = mapPost({
      ...base,
      locked: true,
      caption: 'secret',
      hashtags: ['secret'],
      location: 'Hidden valley',
      media: [{ id: 'm1', type: 'image', uri: 'https://example.com/secret.jpg', status: 'ready' } as never],
    });
    expect(post.caption).toBe('');
    expect(post.hashtags).toEqual([]);
    expect(post.location).toBeUndefined();
    expect(post.media).toEqual([]);
    expect(post.lockedPreview).toEqual({ mediaCount: 0, mediaTypes: [], subscription: undefined });
  });

  it('marks unlocked exclusive posts and leaves public posts untouched', () => {
    expect(mapAudience({ audience: 'subscribers', locked: false })).toEqual({ audience: 'subscribers' });
    expect(mapAudience({ audience: 'public', locked: false })).toEqual({});
    expect(mapAudience({})).toEqual({});
    const open = mapPost({ ...base, caption: 'hello', audience: 'subscribers', locked: false });
    expect(open.caption).toBe('hello');
    expect(open.locked).toBeUndefined();
  });

  it('a creator without a plan gives a preview with no price', () => {
    expect(mapAudience({ locked: true, lockedPreview: { mediaCount: 1, mediaTypes: ['image'], subscription: null } }).lockedPreview?.subscription).toBeUndefined();
  });
});

describe('money', () => {
  it('formats paise as rupees with Indian grouping', () => {
    expect(rupees(19_900)).toBe('₹199');
    expect(rupees(19_950)).toBe('₹199.50');
    expect(rupees(4_900)).toBe('₹49');
    expect(rupees(12_345_600)).toBe('₹1,23,456');
    expect(rupees(-7_000)).toBe('−₹70');
    expect(rupees(500, 'USD')).toBe('USD 5');
  });
  it('parses a typed price', () => {
    expect(parsePrice('199')).toBe(19_900);
    expect(parsePrice('199.5')).toBe(19_950);
    expect(parsePrice('₹1,499')).toBe(149_900);
    expect(parsePrice('')).toBeNull();
    expect(parsePrice('0')).toBeNull();
    expect(parsePrice('12.345')).toBeNull();
    expect(parsePrice('-5')).toBeNull();
    expect(parsePrice('abc')).toBeNull();
  });
  it('validates a price against the server limits', () => {
    const limits = { minPriceMinor: 4_900, maxPriceMinor: 999_900 };
    expect(priceProblem('', limits)).toMatch(/Enter a monthly price/);
    expect(priceProblem('free', limits)).toMatch(/amount like/);
    expect(priceProblem('20', limits)).toBe('The lowest price allowed is ₹49.');
    expect(priceProblem('10000', limits)).toBe('The highest price allowed is ₹9,999.');
    expect(priceProblem('49', limits)).toBeNull();
    expect(priceProblem('9999', limits)).toBeNull();
    expect(priceProblem('199.50', limits)).toBeNull();
  });
});

describe('subscriptionView', () => {
  const end = '2027-01-12T00:00:00Z';
  it('follows the server: access only when `active` is true', () => {
    expect(subscriptionView(undefined)).toEqual({ kind: 'none' });
    expect(subscriptionView({ status: 'active', active: true, currentPeriodEnd: end, cancelAtPeriodEnd: false })).toEqual({ kind: 'active', until: end });
    expect(subscriptionView({ status: 'active', active: true, currentPeriodEnd: end, cancelAtPeriodEnd: true })).toEqual({ kind: 'cancelling', until: end });
    expect(subscriptionView({ status: 'pastDue', active: true, currentPeriodEnd: end, cancelAtPeriodEnd: false })).toEqual({ kind: 'pastDue', until: end });
    // Status says active but the server says access is over: never shown as subscribed.
    expect(subscriptionView({ status: 'active', active: false, currentPeriodEnd: end, cancelAtPeriodEnd: false }).kind).toBe('ended');
  });
  it('describes pending and ended subscriptions', () => {
    expect(subscriptionView({ status: 'pending', active: false, cancelAtPeriodEnd: false })).toEqual({ kind: 'pending' });
    expect(subscriptionView({ status: 'cancelled', active: false, currentPeriodEnd: end, cancelAtPeriodEnd: true })).toEqual({ kind: 'ended', reason: 'cancelled', at: end });
    expect(subscriptionView({ status: 'expired', active: false, currentPeriodEnd: end, cancelAtPeriodEnd: false })).toEqual({ kind: 'ended', reason: 'expired', at: end });
    expect(subscriptionView({ status: 'revoked', active: false, currentPeriodEnd: end, cancelAtPeriodEnd: false })).toEqual({ kind: 'ended', reason: 'revoked', at: end });
  });
  it('writes one honest line per state', () => {
    expect(subscriptionLine({ kind: 'active', until: end })).toMatch(/^Renews /);
    expect(subscriptionLine({ kind: 'cancelling', until: end })).toMatch(/will not renew$/);
    expect(subscriptionLine({ kind: 'pending' })).toBe('Payment not confirmed yet');
    expect(subscriptionLine({ kind: 'ended', reason: 'revoked' })).toBe('Subscription ended');
    expect(subscriptionLine({ kind: 'none' })).toBe('');
  });
});
