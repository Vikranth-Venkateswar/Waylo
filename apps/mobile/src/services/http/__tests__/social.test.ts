import { afterEach, describe, expect, it, vi } from 'vitest';
import { contentTypeFor, MediaUploadError, runUpload, type UploadDeps, type UploadedMediaDto } from '../mediaUpload';
import { adToStory, mapAd, mapComments, mapHashtag, mapPosts, mapStories, mapUsers, type AdDto, type PostDto } from '../socialDto';
import { setViewerSink, type ViewerFacts } from '../viewerState';

const author = { id: 'u1', username: 'asha', name: 'Asha' };
const post = (over: Partial<PostDto> = {}): PostDto => ({
  id: 'p1',
  author,
  kind: 'photo',
  media: [{ id: 'm1', type: 'image', uri: 'https://cdn/x.jpg', thumbnailUri: 'https://cdn/x_t.jpg', aspect: 1.5, status: 'ready' }],
  caption: 'Hello',
  hashtags: ['ride'],
  location: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  likeCount: 3,
  commentCount: 2,
  shareCount: 1,
  category: 'general',
  viewer: { liked: true, saved: false },
  ...over,
});

afterEach(() => setViewerSink(null));

function capture() {
  const facts: ViewerFacts[] = [];
  setViewerSink((f) => facts.push(f));
  return facts;
}

describe('social mappers', () => {
  it('takes the viewer own like out of the count and reports viewer state', () => {
    const facts = capture();
    const [p] = mapPosts([post(), post({ id: 'p2', likeCount: 0, viewer: { liked: false, saved: true } })]);
    expect(p.likeCount).toBe(2); // the screen adds 1 back while the viewer's like is on
    expect(p.location).toBeUndefined();
    expect(p.media[0].uri).toBe('https://cdn/x.jpg');
    expect(facts[0].posts).toEqual([
      { id: 'p1', liked: true, saved: false },
      { id: 'p2', liked: false, saved: true },
    ]);
  });

  it('never produces a negative count and never marks server content as simulated', () => {
    const [p] = mapPosts([
      post({
        likeCount: 0,
        viewer: { liked: true, saved: false },
        activity: { id: 'a1', type: 'cycling', title: 'Loop', startName: '', endName: '', distanceKm: 10, elapsedSec: 1, movingSec: 1, avgSpeedKmh: 1, elevationGainM: 0, stopCount: 0, routePreview: [] },
      }),
    ]);
    expect(p.likeCount).toBe(0);
    expect(p.activity?.simulated).toBe(false);
  });

  it('keeps the playable video file and its poster frame apart', () => {
    const [p] = mapPosts([post({ kind: 'reel', media: [{ id: 'v', type: 'video', uri: 'https://cdn/v.mp4', thumbnailUri: 'https://cdn/v.jpg', durationSec: 12 }] })]);
    expect(p.media[0]).toMatchObject({ type: 'video', uri: 'https://cdn/v.mp4', posterUri: 'https://cdn/v.jpg', durationSec: 12 });
  });

  it('maps comments with the viewer like removed from the count', () => {
    const facts = capture();
    const [c] = mapComments([{ id: 'c1', postId: 'p1', author, text: 'hi', createdAt: 'x', likeCount: 1, parentId: null, viewer: { liked: true } }]);
    expect(c).toMatchObject({ id: 'c1', likeCount: 0, parentId: undefined });
    expect(facts[0].comments).toEqual([{ id: 'c1', liked: true }]);
  });

  it('reports follow state and keeps the server follower count as it is', () => {
    const facts = capture();
    const [u] = mapUsers([{ ...author, followers: 5, relationship: { following: 'pending', followsYou: false, blocked: false } }]);
    expect(u.followers).toBe(5);
    expect(facts[0].users).toEqual([{ id: 'u1', following: 'pending', blocked: false }]);
  });

  it('drops empty story rings and reports seen rings', () => {
    const facts = capture();
    const media = { id: 'm', type: 'image' as const, uri: 'https://cdn/s.jpg' };
    const stories = mapStories([
      { id: 'u1', user: author, seen: true, items: [{ id: 's1', media, createdAt: 'x', caption: null }] },
      { id: 'u2', user: { ...author, id: 'u2' }, items: [] },
    ]);
    expect(stories).toHaveLength(1);
    expect(stories[0].items[0].caption).toBeUndefined();
    expect(facts[0].stories).toEqual([{ id: 'u1', seen: true }]);
  });

  it('falls back to "general" for an unknown hashtag category', () => {
    expect(mapHashtag({ tag: 'x', postCount: 2, category: 'boats' }).category).toBe('general');
    expect(mapHashtag({ tag: 'x', postCount: 2, category: 'cycling' }).category).toBe('cycling');
  });

  it('always carries the sponsor label on an ad, and only makes a story when there is a picture', () => {
    const dto: AdDto = { id: 'ad1', placement: 'story', sponsored: true, label: '', sponsor: { name: 'Gear Co' }, headline: 'Ride further', media: { id: 'm', type: 'image', uri: 'https://cdn/a.jpg' }, ctaUrl: 'https://example.com' };
    const ad = mapAd(dto);
    expect(ad.label).toBe('Sponsored');
    const story = adToStory(ad)!;
    expect(story.ad?.id).toBe('ad1');
    expect(story.id).toBe('ad_ad1');
    expect(story.user.name).toBe('Gear Co');
    expect(adToStory(mapAd({ ...dto, media: undefined }))).toBeUndefined();
  });
});

describe('media upload', () => {
  const ready: UploadedMediaDto = { id: 'm1', type: 'image', status: 'ready', uri: 'https://cdn/m1.jpg' };
  const deps = (over: Partial<UploadDeps> = {}): UploadDeps => ({
    createUpload: vi.fn(async () => ({ media: { id: 'm1', type: 'image' as const, status: 'pending' }, upload: { method: 'PUT', url: 'https://store/put', headers: { 'Content-Type': 'image/jpeg' }, maxBytes: 1000 } })),
    putFile: vi.fn(async () => 200),
    complete: vi.fn(async () => ({ ...ready, status: 'uploaded' })),
    get: vi.fn(async () => ready),
    sleep: vi.fn(async () => undefined),
    ...over,
  });

  it('runs ticket → PUT with the signed headers → complete → poll until ready', async () => {
    const d = deps();
    const media = await runUpload(d, { contentType: 'image/jpeg', sizeBytes: 500, purpose: 'post' });
    expect(media.status).toBe('ready');
    expect(d.createUpload).toHaveBeenCalledWith({ type: 'image', contentType: 'image/jpeg', sizeBytes: 500, purpose: 'post' });
    expect(d.putFile).toHaveBeenCalledWith('https://store/put', 'PUT', { 'Content-Type': 'image/jpeg' });
    expect(d.complete).toHaveBeenCalledWith('m1');
    expect(d.get).toHaveBeenCalledTimes(1);
  });

  it('does not poll when the server finishes during complete', async () => {
    const d = deps({ complete: vi.fn(async () => ready) });
    await runUpload(d, { contentType: 'image/png', sizeBytes: 10, purpose: 'avatar' });
    expect(d.get).not.toHaveBeenCalled();
  });

  it('refuses a file over the server limit without sending it', async () => {
    const d = deps();
    await expect(runUpload(d, { contentType: 'image/jpeg', sizeBytes: 5000, purpose: 'post' })).rejects.toMatchObject({ code: 'too_large' });
    expect(d.putFile).not.toHaveBeenCalled();
  });

  it('refuses HEIC and empty files before asking the server', async () => {
    const d = deps();
    await expect(runUpload(d, { contentType: 'image/heic', sizeBytes: 10, purpose: 'post' })).rejects.toMatchObject({ code: 'unsupported' });
    await expect(runUpload(d, { contentType: 'image/jpeg', sizeBytes: 0, purpose: 'post' })).rejects.toMatchObject({ code: 'unsupported' });
    expect(d.createUpload).not.toHaveBeenCalled();
  });

  it('fails when storage rejects the bytes, and does not mark the upload complete', async () => {
    const d = deps({ putFile: vi.fn(async () => 403) });
    await expect(runUpload(d, { contentType: 'image/jpeg', sizeBytes: 10, purpose: 'post' })).rejects.toMatchObject({ code: 'upload_failed' });
    expect(d.complete).not.toHaveBeenCalled();
  });

  it('surfaces the server note when processing fails', async () => {
    const d = deps({ get: vi.fn(async () => ({ ...ready, status: 'failed', note: 'The image could not be decoded' })) });
    const err = await runUpload(d, { contentType: 'image/jpeg', sizeBytes: 10, purpose: 'post' }).catch((e) => e);
    expect(err).toBeInstanceOf(MediaUploadError);
    expect(err.message).toBe('The image could not be decoded');
  });

  it('gives up after the processing timeout', async () => {
    const d = deps({ get: vi.fn(async () => ({ ...ready, status: 'processing' })) });
    await expect(runUpload(d, { contentType: 'image/jpeg', sizeBytes: 10, purpose: 'post', processTimeoutMs: 0 })).rejects.toMatchObject({ code: 'timeout' });
  });

  it('marks videos as video', async () => {
    const d = deps();
    await runUpload(d, { contentType: 'video/mp4', sizeBytes: 10, purpose: 'post' });
    expect(d.createUpload).toHaveBeenCalledWith(expect.objectContaining({ type: 'video' }));
  });

  it('picks a content type from what the device reported, then the extension', () => {
    expect(contentTypeFor('file:///a/b.png', 'image/jpg')).toBe('image/jpeg');
    expect(contentTypeFor('file:///a/b.PNG?x=1', '')).toBe('image/png');
    expect(contentTypeFor('content://media/123', null)).toBe('image/jpeg');
    expect(contentTypeFor('file:///a/b.heic', undefined)).toBe('image/heic');
    expect(contentTypeFor('file:///a/b.jpg', 'application/octet-stream')).toBe('image/jpeg');
  });
});
