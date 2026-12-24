import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

/**
 * Videos hosted on Bunny Stream, against a fake Bunny API (real local storage
 * and database). Covers the hand-off, finishing, every fallback to encoding
 * on this server, subscribers-only videos staying private, and deletion.
 */
describe('Media on Bunny Stream (e2e)', () => {
  let t: TestApp;
  let alice: TestUser;
  let prisma: InstanceType<typeof import('../src/common/prisma/prisma.service.js').PrismaService>;
  let storage: InstanceType<typeof import('../src/modules/media/storage.service.js').StorageService>;
  let queue: InstanceType<typeof import('../src/modules/media/media.queue.js').MediaQueue>;
  let env: Record<string, unknown>;
  const saved: Record<string, unknown> = {};
  const realFetch = globalThis.fetch;

  /** Fake Bunny library state. */
  const bunny = {
    videos: new Map<string, { status: number; length: number; width: number; height: number; bytes: number }>(),
    deleted: [] as string[],
    createStatus: 200,
    next: 1,
    calls: 0,
  };

  const put = (url: string, headers: Record<string, string>, body: Buffer) => realFetch(url, { method: 'PUT', headers, body: new Uint8Array(body) });
  // Minimal ISO-BMFF header: passes the signature check (not decodable).
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.from([0, 0, 0, 0]), Buffer.from('mp42isom'), Buffer.alloc(4096, 1)]);

  async function uploadVideo(purpose = 'post') {
    const ticket = await t.http.post('/api/v1/media/uploads').set('Authorization', alice.bearer).send({ type: 'video', contentType: 'video/mp4', sizeBytes: mp4.length, purpose }).expect(201);
    await put(ticket.body.upload.url, ticket.body.upload.headers, mp4);
    const done = await t.http.post(`/api/v1/media/${ticket.body.media.id}/complete`).set('Authorization', alice.bearer).expect(200);
    return { id: ticket.body.media.id as string, done: done.body, key: (await prisma.media.findUniqueOrThrow({ where: { id: ticket.body.media.id } })).storageKey };
  }

  beforeAll(async () => {
    t = await createTestApp();
    const { PrismaService } = await import('../src/common/prisma/prisma.service.js');
    const { StorageService } = await import('../src/modules/media/storage.service.js');
    const { MediaQueue } = await import('../src/modules/media/media.queue.js');
    env = (await import('../src/config/env.js')).env as unknown as Record<string, unknown>;
    prisma = t.get(PrismaService);
    storage = t.get(StorageService);
    queue = t.get(MediaQueue);
    alice = await createUser(t);

    for (const k of ['BUNNY_STREAM_LIBRARY_ID', 'BUNNY_STREAM_API_KEY', 'BUNNY_STREAM_CDN_HOST']) saved[k] = env[k];
    env.BUNNY_STREAM_LIBRARY_ID = '77';
    env.BUNNY_STREAM_API_KEY = 'fake-key';
    env.BUNNY_STREAM_CDN_HOST = 'vz-fake.b-cdn.net';

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (!url.startsWith('https://video.bunnycdn.com/')) return realFetch(input, init);
      bunny.calls++;
      expect((init?.headers as Record<string, string>).AccessKey).toBe('fake-key');
      const m = url.match(/\/library\/77\/videos(?:\/([^/?]+))?$/);
      if (!m) return new Response('', { status: 404 });
      const guid = m[1];
      const method = init?.method ?? 'GET';
      if (method === 'POST' && !guid) {
        if (bunny.createStatus !== 200) return new Response('', { status: bunny.createStatus });
        const g = `g-${bunny.next++}`;
        bunny.videos.set(g, { status: 0, length: 0, width: 0, height: 0, bytes: 0 });
        return Response.json({ guid: g });
      }
      const v = guid ? bunny.videos.get(guid) : undefined;
      if (method === 'PUT' && v) {
        v.bytes = (await new Response(init?.body as BodyInit).arrayBuffer()).byteLength;
        v.status = 2;
        return Response.json({ success: true });
      }
      if (method === 'DELETE' && guid) {
        bunny.deleted.push(guid);
        bunny.videos.delete(guid);
        return Response.json({ success: true });
      }
      if (method === 'GET' && v) return Response.json({ guid, ...v, storageSize: 12345 });
      return new Response('', { status: 404 });
    }) as typeof fetch;
  });

  afterAll(async () => {
    globalThis.fetch = realFetch;
    Object.assign(env, saved);
    await t.close();
  });

  it('hands a public video to Bunny and serves its HLS stream once encoded', async () => {
    const { id, done, key } = await uploadVideo();
    expect(done.status).toBe('processing');
    const row = await prisma.media.findUniqueOrThrow({ where: { id } });
    const guid = (row.variants as Record<string, string>).bunnyVideo;
    expect(guid).toMatch(/^g-/);
    expect(bunny.videos.get(guid)?.bytes).toBe(mp4.length); // streamed from storage in full

    expect(await queue.checkBunny()).toBe(0); // still encoding

    Object.assign(bunny.videos.get(guid)!, { status: 4, length: 15, width: 1080, height: 1920 });
    expect(await queue.checkBunny()).toBe(1);
    const res = await t.http.get(`/api/v1/media/${id}`).set('Authorization', alice.bearer).expect(200);
    expect(res.body).toMatchObject({ status: 'ready', uri: `https://vz-fake.b-cdn.net/${guid}/playlist.m3u8`, thumbnailUri: `https://vz-fake.b-cdn.net/${guid}/thumbnail.jpg`, durationSec: 15 });
    expect(res.body.aspect).toBeCloseTo(0.5625);
    expect(await storage.head(key)).toBeNull(); // the original is gone: Bunny holds the video

    await t.http.delete(`/api/v1/media/${id}`).set('Authorization', alice.bearer).expect(204);
    expect(bunny.deleted).toContain(guid);
  });

  it('resumes into the same Bunny video when an upload was cut off (server restart)', async () => {
    const { id } = await uploadVideo();
    const guid = ((await prisma.media.findUniqueOrThrow({ where: { id } })).variants as Record<string, string>).bunnyVideo;
    Object.assign(bunny.videos.get(guid)!, { status: 0, bytes: 0 }); // as if the server died mid-upload
    const created = bunny.next;
    const { MediaProcessorService } = await import('../src/modules/media/media.processor.service.js');
    await t.get<InstanceType<typeof MediaProcessorService>>(MediaProcessorService).process(id); // the retried job
    expect(bunny.next).toBe(created); // no second (orphaned) video
    expect(bunny.videos.get(guid)?.bytes).toBe(mp4.length);
    expect(((await prisma.media.findUniqueOrThrow({ where: { id } })).variants as Record<string, string>).bunnyVideo).toBe(guid);
  });

  it('encodes on this server when Bunny refuses the upload (e.g. trial ended)', async () => {
    bunny.createStatus = 401;
    try {
      const { id, done } = await uploadVideo();
      expect(['ready', 'failed']).toContain(done.status); // the stub is not decodable where ffmpeg exists
      const row = await prisma.media.findUniqueOrThrow({ where: { id } });
      expect((row.variants as Record<string, string>).bunnyVideo).toBeUndefined();
    } finally {
      bunny.createStatus = 200;
    }
  });

  it('falls back to encoding here when Bunny reports an encoding error', async () => {
    const { id } = await uploadVideo();
    const guid = ((await prisma.media.findUniqueOrThrow({ where: { id } })).variants as Record<string, string>).bunnyVideo;
    bunny.videos.get(guid)!.status = 5;
    await queue.checkBunny();
    const row = await prisma.media.findUniqueOrThrow({ where: { id } });
    expect(['READY', 'FAILED']).toContain(row.status);
    expect((row.variants as Record<string, string>).bunnyVideo).toBeUndefined();
    expect(bunny.deleted).toContain(guid);
  });

  it('never sends subscribers-only videos to Bunny (its links are public)', async () => {
    const before = bunny.calls;
    const { id } = await uploadVideo('exclusive');
    const row = await prisma.media.findUniqueOrThrow({ where: { id } });
    expect(row.storageKey.startsWith('x/')).toBe(true);
    expect((row.variants as Record<string, string>).bunnyVideo).toBeUndefined();
    expect(bunny.calls).toBe(before);
  });

  it('erases Bunny copies when the account is purged', async () => {
    const carol = await createUser(t);
    const ticket = await t.http.post('/api/v1/media/uploads').set('Authorization', carol.bearer).send({ type: 'video', contentType: 'video/mp4', sizeBytes: mp4.length, purpose: 'post' }).expect(201);
    await put(ticket.body.upload.url, ticket.body.upload.headers, mp4);
    await t.http.post(`/api/v1/media/${ticket.body.media.id}/complete`).set('Authorization', carol.bearer).expect(200);
    const guid = ((await prisma.media.findUniqueOrThrow({ where: { id: ticket.body.media.id } })).variants as Record<string, string>).bunnyVideo;
    const { AccountPurgeService } = await import('../src/modules/auth/account-purge.service.js');
    await t.get<InstanceType<typeof AccountPurgeService>>(AccountPurgeService).purge(carol.id);
    expect(bunny.deleted).toContain(guid);
  });
});
