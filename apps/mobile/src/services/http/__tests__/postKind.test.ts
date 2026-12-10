import { describe, expect, it } from 'vitest';
import { MAX_VIDEO_SECONDS, postKindFor, videoProblem } from '../postKind';

const img = { type: 'image' as const };
const vid = { type: 'video' as const };

describe('postKindFor', () => {
  it('one photo is a photo post', () => expect(postKindFor([img])).toBe('photo'));
  it('one video is a video post, or a reel when asked', () => {
    expect(postKindFor([vid])).toBe('video');
    expect(postKindFor([vid], { reel: true })).toBe('reel');
  });
  it('several items, photos or videos, make a carousel', () => {
    expect(postKindFor([img, img])).toBe('carousel');
    expect(postKindFor([img, vid])).toBe('carousel');
  });
  it('an attached activity wins', () => expect(postKindFor([img, vid], { activity: true, reel: true })).toBe('activity'));
});

describe('videoProblem', () => {
  it('accepts videos up to the limit, with rounding grace', () => {
    expect(videoProblem(MAX_VIDEO_SECONDS * 1000)).toBeNull();
    expect(videoProblem(MAX_VIDEO_SECONDS * 1000 + 400)).toBeNull();
  });
  it('refuses longer videos', () => expect(videoProblem(75_000)).toMatch(/up to 60 seconds/));
  it('lets an unknown duration through (the server checks it)', () => {
    expect(videoProblem(undefined)).toBeNull();
    expect(videoProblem(null)).toBeNull();
  });
});
