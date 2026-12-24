import sharp from 'sharp';
import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

describe('Media uploads (e2e)', () => {
  let t: TestApp;
  let alice: TestUser;
  let bob: TestUser;
  let prisma: InstanceType<typeof import('../src/common/prisma/prisma.service.js').PrismaService>;
  let storage: InstanceType<typeof import('../src/modules/media/storage.service.js').StorageService>;
  let media: InstanceType<typeof import('../src/modules/media/media.service.js').MediaService>;

  /** A real JPEG that carries EXIF GPS coordinates, like a phone photo. */
  const photoWithGps = () =>
    sharp({ create: { width: 2000, height: 1200, channels: 3, background: { r: 30, g: 120, b: 200 } } })
      .jpeg()
      .withExif({ IFD0: { Make: 'WayloTestCam' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '13/1 4/1 57/1', GPSLongitudeRef: 'E', GPSLongitude: '80/1 16/1 14/1' } })
      .toBuffer();

  const put = (url: string, headers: Record<string, string>, body: Buffer) => fetch(url, { method: 'PUT', headers, body: new Uint8Array(body) });

  function startUpload(user: TestUser, body: Record<string, unknown>) {
    return t.http.post('/api/v1/media/uploads').set('Authorization', user.bearer).send(body);
  }

  beforeAll(async () => {
    t = await createTestApp();
    const { PrismaService } = await import('../src/common/prisma/prisma.service.js');
    const { StorageService } = await import('../src/modules/media/storage.service.js');
    const { MediaService } = await import('../src/modules/media/media.service.js');
    prisma = t.get(PrismaService);
    storage = t.get(StorageService);
    media = t.get(MediaService);
    alice = await createUser(t);
    bob = await createUser(t);
  });
  afterAll(async () => {
    await t.close();
  });

  it('requires sign-in', async () => {
    await t.http.post('/api/v1/media/uploads').send({ type: 'image', contentType: 'image/jpeg', sizeBytes: 10 }).expect(401);
  });

  it('uploads an image straight to storage, processes it and strips EXIF / GPS from every stored file', async () => {
    const file = await photoWithGps();
    const before = await sharp(file).metadata();
    expect(before.exif).toBeDefined(); // the test file really carries metadata

    const ticket = await startUpload(alice, { type: 'image', contentType: 'image/jpeg', sizeBytes: file.length, purpose: 'post' }).expect(201);
    expect(ticket.body.media.status).toBe('pending');
    expect(ticket.body.upload.method).toBe('PUT');
    const id: string = ticket.body.media.id;

    // Completing before the PUT is refused.
    const early = await t.http.post(`/api/v1/media/${id}/complete`).set('Authorization', alice.bearer).expect(409);
    expect(early.body.code).toBe('upload_missing');

    const res = await put(ticket.body.upload.url, ticket.body.upload.headers, file);
    expect(res.ok).toBe(true);

    const done = await t.http.post(`/api/v1/media/${id}/complete`).set('Authorization', alice.bearer).expect(200);
    expect(done.body).toMatchObject({ id, type: 'image', status: 'ready', contentType: 'image/jpeg' });
    expect(done.body.aspect).toBeCloseTo(2000 / 1200, 2);
    expect(done.body.thumbnailUri).toContain('/thumb.jpg');
    expect(done.body.uri).toContain('/lg.jpg');

    const row = await prisma.media.findUniqueOrThrow({ where: { id } });
    const variants = row.variants as Record<string, string>;
    expect(Object.keys(variants).sort()).toEqual(['lg', 'md', 'sm']);
    expect(row.width).toBe(2000);
    expect(row.height).toBe(1200);
    expect(row.storageKey).toBe(`u/${alice.id}/${id}/original.jpg`);

    // Every stored object exists, has the right size, and carries no metadata at all.
    const edges: Record<string, number> = { sm: 320, md: 720, lg: 1440 };
    for (const key of [row.storageKey, row.thumbnailKey!, ...Object.values(variants)]) {
      const meta = await sharp(await storage.getBuffer(key)).metadata();
      expect(meta.exif, key).toBeUndefined();
      expect(meta.icc, key).toBeUndefined();
    }
    for (const [name, key] of Object.entries(variants)) {
      expect((await sharp(await storage.getBuffer(key)).metadata()).width).toBe(edges[name]);
    }

    // Completing twice is harmless.
    const again = await t.http.post(`/api/v1/media/${id}/complete`).set('Authorization', alice.bearer).expect(200);
    expect(again.body.status).toBe('ready');
    const got = await t.http.get(`/api/v1/media/${id}`).set('Authorization', alice.bearer).expect(200);
    expect(got.body.id).toBe(id);
  });

  it('applies the EXIF orientation before removing it', async () => {
    const file = await sharp({ create: { width: 800, height: 400, channels: 3, background: '#335577' } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const ticket = await startUpload(alice, { type: 'image', contentType: 'image/jpeg', sizeBytes: file.length }).expect(201);
    await put(ticket.body.upload.url, ticket.body.upload.headers, file);
    const done = await t.http.post(`/api/v1/media/${ticket.body.media.id}/complete`).set('Authorization', alice.bearer).expect(200);
    expect(done.body.aspect).toBeCloseTo(0.5, 2); // portrait once rotated
  });

  it('rejects unsupported types and oversize declarations before any upload', async () => {
    const type = await startUpload(alice, { type: 'image', contentType: 'image/gif', sizeBytes: 1000 }).expect(400);
    expect(type.body.code).toBe('unsupported_media_type');
    await startUpload(alice, { type: 'video', contentType: 'image/jpeg', sizeBytes: 1000 }).expect(400);
    const big = await startUpload(alice, { type: 'image', contentType: 'image/jpeg', sizeBytes: 500 * 1024 * 1024 }).expect(413);
    expect(big.body.code).toBe('file_too_large');
    await startUpload(alice, { type: 'image', contentType: 'image/jpeg', sizeBytes: -1 }).expect(400);
    await startUpload(alice, { type: 'audio', contentType: 'audio/mpeg', sizeBytes: 10 }).expect(400);
  });

  it('rejects a file whose bytes do not match the declared kind, and removes it from storage', async () => {
    const notAnImage = Buffer.from('#!/bin/sh\necho "definitely not a jpeg"\n'.repeat(20));
    const ticket = await startUpload(alice, { type: 'image', contentType: 'image/jpeg', sizeBytes: notAnImage.length }).expect(201);
    await put(ticket.body.upload.url, ticket.body.upload.headers, notAnImage);
    const res = await t.http.post(`/api/v1/media/${ticket.body.media.id}/complete`).set('Authorization', alice.bearer).expect(400);
    expect(res.body.code).toBe('content_mismatch');
    const row = await prisma.media.findUniqueOrThrow({ where: { id: ticket.body.media.id } });
    expect(row.status).toBe('FAILED');
    expect(await storage.head(row.storageKey)).toBeNull();

    // A real image uploaded as a "video" is refused too.
    const img = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#fff' } }).png().toBuffer();
    const t2 = await startUpload(alice, { type: 'video', contentType: 'video/mp4', sizeBytes: img.length }).expect(201);
    await put(t2.body.upload.url, t2.body.upload.headers, img);
    const r2 = await t.http.post(`/api/v1/media/${t2.body.media.id}/complete`).set('Authorization', alice.bearer).expect(400);
    expect(r2.body.code).toBe('content_mismatch');
  });

  it('rejects an upload that is larger than the limit even when a small size was declared', async () => {
    const { env } = await import('../src/config/env.js');
    const original = env.MEDIA_MAX_IMAGE_BYTES;
    const file = await photoWithGps();
    const ticket = await startUpload(alice, { type: 'image', contentType: 'image/jpeg', sizeBytes: 100 }).expect(201);
    await put(ticket.body.upload.url, ticket.body.upload.headers, file);
    (env as { MEDIA_MAX_IMAGE_BYTES: number }).MEDIA_MAX_IMAGE_BYTES = 1000;
    try {
      const res = await t.http.post(`/api/v1/media/${ticket.body.media.id}/complete`).set('Authorization', alice.bearer).expect(400);
      expect(res.body.code).toBe('file_too_large');
    } finally {
      (env as { MEDIA_MAX_IMAGE_BYTES: number }).MEDIA_MAX_IMAGE_BYTES = original;
    }
    expect((await prisma.media.findUniqueOrThrow({ where: { id: ticket.body.media.id } })).status).toBe('FAILED');
  });

  it('marks a corrupt image as failed with a reason', async () => {
    const corrupt = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]);
    const ticket = await startUpload(alice, { type: 'image', contentType: 'image/jpeg', sizeBytes: corrupt.length }).expect(201);
    await put(ticket.body.upload.url, ticket.body.upload.headers, corrupt);
    const done = await t.http.post(`/api/v1/media/${ticket.body.media.id}/complete`).set('Authorization', alice.bearer).expect(200);
    expect(done.body.status).toBe('failed');
    expect(done.body.note).toEqual(expect.any(String));
  });

  it('accepts a video; without ffmpeg it is served as uploaded and says so', async () => {
    // Minimal ISO-BMFF header: enough for the signature check (not a playable video).
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.from([0, 0, 0, 0]), Buffer.from('mp42isom'), Buffer.alloc(512, 1)]);
    const ticket = await startUpload(alice, { type: 'video', contentType: 'video/mp4', sizeBytes: mp4.length, purpose: 'post' }).expect(201);
    await put(ticket.body.upload.url, ticket.body.upload.headers, mp4);
    const done = await t.http.post(`/api/v1/media/${ticket.body.media.id}/complete`).set('Authorization', alice.bearer).expect(200);
    const { MediaProcessorService } = await import('../src/modules/media/media.processor.service.js');
    const hasFfmpeg = (await t.get<InstanceType<typeof MediaProcessorService>>(MediaProcessorService).findFfmpeg()) !== null;
    if (!hasFfmpeg) {
      expect(done.body).toMatchObject({ type: 'video', status: 'ready' });
      expect(done.body.note).toContain('video_not_transcoded');
      expect(done.body.uri).toContain('/original.mp4');
    } else {
      expect(['ready', 'failed']).toContain(done.body.status); // the stub is not decodable
    }
  });

  it("never lets another user see, complete or delete someone's upload", async () => {
    const file = await photoWithGps();
    const ticket = await startUpload(alice, { type: 'image', contentType: 'image/jpeg', sizeBytes: file.length }).expect(201);
    const id: string = ticket.body.media.id;
    await put(ticket.body.upload.url, ticket.body.upload.headers, file);
    await t.http.post(`/api/v1/media/${id}/complete`).set('Authorization', bob.bearer).expect(404);
    await t.http.get(`/api/v1/media/${id}`).set('Authorization', bob.bearer).expect(404);
    await t.http.delete(`/api/v1/media/${id}`).set('Authorization', bob.bearer).expect(404);
    await t.http.get('/api/v1/media/not-a-uuid').set('Authorization', alice.bearer).expect(400);
    expect((await prisma.media.findUniqueOrThrow({ where: { id } })).status).toBe('PENDING');
  });

  it('deletes unused media with all its files, and refuses while it is in use', async () => {
    const file = await photoWithGps();
    const ticket = await startUpload(alice, { type: 'image', contentType: 'image/jpeg', sizeBytes: file.length, purpose: 'avatar' }).expect(201);
    const id: string = ticket.body.media.id;
    await put(ticket.body.upload.url, ticket.body.upload.headers, file);
    await t.http.post(`/api/v1/media/${id}/complete`).set('Authorization', alice.bearer).expect(200);
    const row = await prisma.media.findUniqueOrThrow({ where: { id } });
    const keys = [row.storageKey, row.thumbnailKey!, ...Object.values(row.variants as Record<string, string>)];

    await prisma.user.update({ where: { id: alice.id }, data: { avatarMediaId: id } });
    const inUse = await t.http.delete(`/api/v1/media/${id}`).set('Authorization', alice.bearer).expect(409);
    expect(inUse.body.code).toBe('media_in_use');
    expect(await storage.head(row.storageKey)).not.toBeNull();

    await prisma.user.update({ where: { id: alice.id }, data: { avatarMediaId: null } });
    await t.http.delete(`/api/v1/media/${id}`).set('Authorization', alice.bearer).expect(204);
    for (const key of keys) expect(await storage.head(key), key).toBeNull();
    await t.http.get(`/api/v1/media/${id}`).set('Authorization', alice.bearer).expect(404);
  });

  it('cleans up uploads that were started but never completed', async () => {
    const file = await photoWithGps();
    const abandoned = await startUpload(bob, { type: 'image', contentType: 'image/jpeg', sizeBytes: file.length }).expect(201);
    await put(abandoned.body.upload.url, abandoned.body.upload.headers, file); // uploaded, never completed
    const neverSent = await startUpload(bob, { type: 'image', contentType: 'image/jpeg', sizeBytes: 123 }).expect(201);
    const fresh = await startUpload(bob, { type: 'image', contentType: 'image/jpeg', sizeBytes: 123 }).expect(201);
    const ids = [abandoned.body.media.id, neverSent.body.media.id];
    await prisma.media.updateMany({ where: { id: { in: ids } }, data: { createdAt: new Date(Date.now() - 25 * 3600 * 1000) } });

    expect(await media.cleanupStale()).toBe(2);
    expect(await prisma.media.count({ where: { id: { in: ids } } })).toBe(0);
    expect(await storage.head(`u/${bob.id}/${abandoned.body.media.id}/original.jpg`)).toBeNull();
    expect(await prisma.media.count({ where: { id: fresh.body.media.id } })).toBe(1);
  });

  it('frees the files of old failed uploads, except ones still in use', async () => {
    const corrupt = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]);
    const fail = async () => {
      const ticket = await startUpload(bob, { type: 'image', contentType: 'image/jpeg', sizeBytes: corrupt.length }).expect(201);
      await put(ticket.body.upload.url, ticket.body.upload.headers, corrupt);
      await t.http.post(`/api/v1/media/${ticket.body.media.id}/complete`).set('Authorization', bob.bearer).expect(200);
      return ticket.body.media.id as string;
    };
    const [old, attached, recent] = [await fail(), await fail(), await fail()];
    await prisma.user.update({ where: { id: bob.id }, data: { avatarMediaId: attached } });
    await prisma.media.updateMany({ where: { id: { in: [old, attached] } }, data: { updatedAt: new Date(Date.now() - 25 * 3600 * 1000) } });

    expect(await media.cleanupFailed()).toBe(1);
    expect((await prisma.media.findUniqueOrThrow({ where: { id: old } })).status).toBe('DELETED');
    expect(await storage.head(`u/${bob.id}/${old}/original.jpg`)).toBeNull();
    expect((await prisma.media.findUniqueOrThrow({ where: { id: attached } })).status).toBe('FAILED');
    expect((await prisma.media.findUniqueOrThrow({ where: { id: recent } })).status).toBe('FAILED');
    await prisma.user.update({ where: { id: bob.id }, data: { avatarMediaId: null } });
  });

  it("erases every stored file when the owner's account is purged", async () => {
    const carol = await createUser(t);
    const file = await photoWithGps();
    const ticket = await startUpload(carol, { type: 'image', contentType: 'image/jpeg', sizeBytes: file.length }).expect(201);
    await put(ticket.body.upload.url, ticket.body.upload.headers, file);
    await t.http.post(`/api/v1/media/${ticket.body.media.id}/complete`).set('Authorization', carol.bearer).expect(200);
    expect((await storage.list(`u/${carol.id}/`)).length).toBeGreaterThanOrEqual(5);

    const { AccountPurgeService } = await import('../src/modules/auth/account-purge.service.js');
    await t.get<InstanceType<typeof AccountPurgeService>>(AccountPurgeService).purge(carol.id);
    expect(await storage.list(`u/${carol.id}/`)).toHaveLength(0);
    expect(await prisma.media.count({ where: { ownerId: carol.id } })).toBe(0);
  });
});
