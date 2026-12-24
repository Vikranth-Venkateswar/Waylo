import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../config/env.js';
import { BUNNY_VARIANT, BunnyStreamService, bunnyPlayback, bunnyVideoId, storageKeysOfVariants } from './bunny-stream.service.js';

const mutable = env as unknown as Record<string, string | undefined>;
const saved = { id: env.BUNNY_STREAM_LIBRARY_ID, key: env.BUNNY_STREAM_API_KEY, host: env.BUNNY_STREAM_CDN_HOST };
function configure(on: boolean) {
  mutable.BUNNY_STREAM_LIBRARY_ID = on ? '123' : undefined;
  mutable.BUNNY_STREAM_API_KEY = on ? 'test-key' : undefined;
  mutable.BUNNY_STREAM_CDN_HOST = on ? 'vz-test.b-cdn.net' : undefined;
}

afterEach(() => {
  mutable.BUNNY_STREAM_LIBRARY_ID = saved.id;
  mutable.BUNNY_STREAM_API_KEY = saved.key;
  mutable.BUNNY_STREAM_CDN_HOST = saved.host;
  vi.unstubAllGlobals();
});

describe('Bunny Stream helpers', () => {
  it('is off unless all three settings are present', () => {
    configure(false);
    expect(new BunnyStreamService().enabled).toBe(false);
    configure(true);
    expect(new BunnyStreamService().enabled).toBe(true);
    mutable.BUNNY_STREAM_CDN_HOST = undefined;
    expect(new BunnyStreamService().enabled).toBe(false);
  });

  it('keeps the Bunny id apart from storage keys', () => {
    const variants = { video720: 'u/a/video720.mp4', [BUNNY_VARIANT]: 'guid-1' };
    expect(storageKeysOfVariants(variants)).toEqual(['u/a/video720.mp4']);
    expect(bunnyVideoId(variants)).toBe('guid-1');
    expect(bunnyVideoId({})).toBeUndefined();
  });

  it('builds playback links on the library CDN', () => {
    expect(bunnyPlayback('abc', 'https://vz-test.b-cdn.net/')).toEqual({ hls: 'https://vz-test.b-cdn.net/abc/playlist.m3u8', thumbnail: 'https://vz-test.b-cdn.net/abc/thumbnail.jpg' });
    expect(bunnyPlayback('abc', undefined)).toBeNull();
  });
});

describe('BunnyStreamService API calls', () => {
  it('creates a video with the library key and returns its id', async () => {
    configure(true);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ guid: 'g-1' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await new BunnyStreamService().createVideo('media-1')).toBe('g-1');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://video.bunnycdn.com/library/123/videos');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).AccessKey).toBe('test-key');
    expect(JSON.parse(init.body as string)).toEqual({ title: 'media-1' });
  });

  it('reports a missing video as null and a refused key as an error', async () => {
    configure(true);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    expect(await new BunnyStreamService().getVideo('gone')).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 401 })));
    await expect(new BunnyStreamService().getVideo('x')).rejects.toMatchObject({ name: 'BunnyError', status: 401 });
  });

  it('treats deleting an already-deleted video as done and never throws', async () => {
    configure(true);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    expect(await new BunnyStreamService().deleteVideo('gone')).toBe(true);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down'); }));
    expect(await new BunnyStreamService().deleteVideo('x')).toBe(false);
  });
});
