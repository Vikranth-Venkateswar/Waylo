import type { PrismaService } from '../src/common/prisma/prisma.service.js';
import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

const V1 = '/api/v1';

describe('Users, follows and blocks (e2e)', () => {
  let t: TestApp;
  let prisma: PrismaService;
  beforeAll(async () => {
    t = await createTestApp();
    // Imported here, not at the top: the app's environment is read on first import, after createTestApp() picks the database.
    prisma = t.get<PrismaService>((await import('../src/common/prisma/prisma.service.js')).PrismaService);
  });
  afterAll(async () => {
    await t.close();
  });

  const get = (u: TestUser, path: string) => t.http.get(`${V1}${path}`).set('Authorization', u.bearer);
  const post = (u: TestUser, path: string, body?: object) => t.http.post(`${V1}${path}`).set('Authorization', u.bearer).send(body);
  const patch = (u: TestUser, path: string, body: object) => t.http.patch(`${V1}${path}`).set('Authorization', u.bearer).send(body);
  const del = (u: TestUser, path: string) => t.http.delete(`${V1}${path}`).set('Authorization', u.bearer);
  const counts = async (u: TestUser) => {
    const row = await prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { followerCount: true, followingCount: true } });
    return [row.followerCount, row.followingCount];
  };
  const notifs = (userId: string, type: string) => prisma.notification.count({ where: { userId, type: type as never } });

  describe('profiles', () => {
    it('requires sign-in', async () => {
      await t.http.get(`${V1}/users/suggested`).expect(401);
      await t.http.patch(`${V1}/users/me`).send({ bio: 'x' }).expect(401);
    });

    it('returns a profile by id and username with the viewer relationship; 404 for unknown', async () => {
      const [a, b] = [await createUser(t), await createUser(t)];
      const byId = await get(a, `/users/${b.id}`).expect(200);
      expect(byId.body).toMatchObject({ id: b.id, username: b.username, followers: 0, relationship: { following: 'none', followsYou: false, blocked: false } });
      expect(JSON.stringify(byId.body)).not.toContain('passwordHash');
      expect(byId.body.email).toBeUndefined();
      const byName = await get(a, `/users/by-username/${b.username.toUpperCase()}`).expect(200);
      expect(byName.body.id).toBe(b.id);
      await get(a, '/users/019a0000-0000-7000-8000-000000000000').expect(404);
      await get(a, '/users/not-a-uuid').expect(400);
      await get(a, '/users/by-username/nobody_here_xyz').expect(404);
    });

    it('updates the profile, validates input and rejects a taken username', async () => {
      const [a, b] = [await createUser(t), await createUser(t)];
      const res = await patch(a, '/users/me', { name: 'New Name', bio: 'Rides at dawn', location: 'Pune', interests: ['motorcycle', 'hiking'], website: 'https://example.com' }).expect(200);
      expect(res.body).toMatchObject({ name: 'New Name', bio: 'Rides at dawn', location: 'Pune', interests: ['motorcycle', 'hiking'] });
      const conflict = await patch(a, '/users/me', { username: b.username }).expect(409);
      expect(conflict.body.code).toBe('username_taken');
      await patch(a, '/users/me', { interests: ['skydiving'] }).expect(400);
      await patch(a, '/users/me', { avatarMediaId: '019a0000-0000-7000-8000-000000000000' }).expect(400);
    });

    it('accepts own READY image as avatar but not someone else\'s', async () => {
      const [a, b] = [await createUser(t), await createUser(t)];
      const mine = await prisma.media.create({ data: { ownerId: a.id, type: 'IMAGE', status: 'READY', storageKey: `t/av-${a.id}`, contentType: 'image/jpeg' } });
      const theirs = await prisma.media.create({ data: { ownerId: b.id, type: 'IMAGE', status: 'READY', storageKey: `t/av-${b.id}`, contentType: 'image/jpeg' } });
      const ok = await patch(a, '/users/me', { avatarMediaId: mine.id }).expect(200);
      expect(ok.body.avatarUri).toEqual(expect.any(String));
      const bad = await patch(a, '/users/me', { avatarMediaId: theirs.id }).expect(400);
      expect(bad.body.code).toBe('invalid_media');
    });

    it('updates settings, including per-type notification preferences', async () => {
      const a = await createUser(t);
      const res = await patch(a, '/users/me/settings', { notificationPrefs: { like: false, follow: true } }).expect(200);
      expect(res.body.settings.notificationPrefs).toMatchObject({ like: false });
      expect(res.body.settings.notificationPrefs.follow).toBeUndefined();
      await patch(a, '/users/me/settings', { notificationPrefs: { nonsense: false } }).expect(400);
    });

    it('manages privacy zones (owner only, validated, capped at 10)', async () => {
      const [a, b] = [await createUser(t), await createUser(t)];
      await post(a, '/users/me/privacy-zones', { label: 'Home', latitude: 91, longitude: 0 }).expect(400);
      const z = await post(a, '/users/me/privacy-zones', { label: 'Home', latitude: 18.52, longitude: 73.85 }).expect(201);
      expect(z.body).toMatchObject({ label: 'Home', latitude: 18.52, longitude: 73.85, radiusM: 500 });
      const upd = await patch(a, `/users/me/privacy-zones/${z.body.id}`, { radiusM: 800 }).expect(200);
      expect(upd.body.radiusM).toBe(800);
      expect((await get(a, '/users/me/privacy-zones').expect(200)).body.items).toHaveLength(1);
      expect((await get(b, '/users/me/privacy-zones').expect(200)).body.items).toHaveLength(0);
      await patch(b, `/users/me/privacy-zones/${z.body.id}`, { radiusM: 900 }).expect(404);
      await del(b, `/users/me/privacy-zones/${z.body.id}`).expect(404);
      for (let i = 0; i < 9; i++) await post(a, '/users/me/privacy-zones', { label: `Z${i}`, latitude: 10 + i, longitude: 70 }).expect(201);
      const over = await post(a, '/users/me/privacy-zones', { label: 'Too many', latitude: 1, longitude: 1 }).expect(409);
      expect(over.body.code).toBe('zone_limit');
      await del(a, `/users/me/privacy-zones/${z.body.id}`).expect(204);
      expect((await get(a, '/users/me/privacy-zones').expect(200)).body.items).toHaveLength(9);
    });
  });

  describe('follows', () => {
    it('follow and unfollow are idempotent, keep counters exact and notify once', async () => {
      const [a, b] = [await createUser(t), await createUser(t)];
      const f1 = await post(a, `/users/${b.id}/follow`).expect(200);
      expect(f1.body).toMatchObject({ following: 'accepted', followsYou: false });
      await post(a, `/users/${b.id}/follow`).expect(200);
      expect(await counts(b)).toEqual([1, 0]);
      expect(await counts(a)).toEqual([0, 1]);
      expect(await notifs(b.id, 'FOLLOW')).toBe(1);
      expect((await get(b, `/users/${a.id}`).expect(200)).body.relationship).toMatchObject({ following: 'none', followsYou: true });

      const followers = await get(a, `/users/${b.id}/followers`).expect(200);
      expect(followers.body.items.map((u: { id: string }) => u.id)).toEqual([a.id]);
      const following = await get(b, `/users/${a.id}/following`).expect(200);
      expect(following.body.items.map((u: { id: string }) => u.id)).toEqual([b.id]);

      const u1 = await del(a, `/users/${b.id}/follow`).expect(200);
      expect(u1.body.following).toBe('none');
      await del(a, `/users/${b.id}/follow`).expect(200);
      expect(await counts(b)).toEqual([0, 0]);
      expect(await counts(a)).toEqual([0, 0]);
      expect(await notifs(b.id, 'FOLLOW')).toBe(0);
    });

    it('rejects following yourself and unknown users', async () => {
      const a = await createUser(t);
      await post(a, `/users/${a.id}/follow`).expect(400);
      await post(a, '/users/019a0000-0000-7000-8000-000000000000/follow').expect(404);
    });

    it('private accounts get a request: accept, decline and cancel', async () => {
      const [priv, a, b, c] = [await createUser(t), await createUser(t), await createUser(t), await createUser(t)];
      await patch(priv, '/users/me', { isPrivate: true }).expect(200);

      for (const u of [a, b, c]) expect((await post(u, `/users/${priv.id}/follow`).expect(200)).body.following).toBe('pending');
      expect(await counts(priv)).toEqual([0, 0]);
      expect(await notifs(priv.id, 'FOLLOW_REQUEST')).toBe(3);
      // A pending follower still cannot see the lists.
      expect((await get(a, `/users/${priv.id}/followers`).expect(403)).body.code).toBe('private_account');

      const reqs = await get(priv, '/users/me/follow-requests').expect(200);
      expect(reqs.body.items.map((u: { id: string }) => u.id).sort()).toEqual([a.id, b.id, c.id].sort());

      await post(priv, `/users/me/follow-requests/${a.id}/accept`).expect(204);
      await post(priv, `/users/me/follow-requests/${a.id}/accept`).expect(404);
      await post(priv, `/users/me/follow-requests/${b.id}/decline`).expect(204);
      await del(c, `/users/${priv.id}/follow`).expect(200); // cancel own request
      expect(await counts(priv)).toEqual([1, 0]);
      expect(await counts(a)).toEqual([0, 1]);
      expect(await counts(b)).toEqual([0, 0]);
      expect((await get(a, `/users/${priv.id}`).expect(200)).body.relationship.following).toBe('accepted');
      expect((await get(b, `/users/${priv.id}`).expect(200)).body.relationship.following).toBe('none');
      expect((await get(priv, '/users/me/follow-requests').expect(200)).body.items).toHaveLength(0);
      await get(a, `/users/${priv.id}/followers`).expect(200);
      await get(b, `/users/${priv.id}/followers`).expect(403);
    });

    it('going public accepts every pending request', async () => {
      const [priv, a] = [await createUser(t), await createUser(t)];
      await patch(priv, '/users/me', { isPrivate: true }).expect(200);
      await post(a, `/users/${priv.id}/follow`).expect(200);
      await patch(priv, '/users/me', { isPrivate: false }).expect(200);
      expect(await counts(priv)).toEqual([1, 0]);
      expect((await get(a, `/users/${priv.id}`).expect(200)).body.relationship.following).toBe('accepted');
    });

    it('removes a follower', async () => {
      const [a, b] = [await createUser(t), await createUser(t)];
      await post(b, `/users/${a.id}/follow`).expect(200);
      await del(a, `/users/me/followers/${b.id}`).expect(204);
      await del(a, `/users/me/followers/${b.id}`).expect(404);
      expect(await counts(a)).toEqual([0, 0]);
      expect(await counts(b)).toEqual([0, 0]);
    });

    it('paginates followers without duplicates', async () => {
      const target = await createUser(t);
      const fans: TestUser[] = [];
      for (let i = 0; i < 5; i++) fans.push(await createUser(t));
      for (const f of fans) await post(f, `/users/${target.id}/follow`).expect(200);
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const res: { body: { items: any[]; nextCursor: string | null } } = await get(target, `/users/${target.id}/followers?limit=2${cursor ? `&cursor=${cursor}` : ''}`).expect(200);
        seen.push(...res.body.items.map((u: { id: string }) => u.id));
        cursor = res.body.nextCursor;
      } while (cursor);
      expect(seen).toHaveLength(5);
      expect(new Set(seen).size).toBe(5);
      await get(target, `/users/${target.id}/followers?cursor=garbage`).expect(400);
    });
  });

  describe('blocks', () => {
    it('blocking severs follows both ways, hides each from the other and prevents following', async () => {
      const [a, b] = [await createUser(t), await createUser(t)];
      await post(a, `/users/${b.id}/follow`).expect(200);
      await post(b, `/users/${a.id}/follow`).expect(200);
      expect(await counts(a)).toEqual([1, 1]);

      const blk = await post(a, `/users/${b.id}/block`).expect(200);
      expect(blk.body).toMatchObject({ blocked: true, following: 'none', followsYou: false });
      await post(a, `/users/${b.id}/block`).expect(200); // idempotent
      expect(await counts(a)).toEqual([0, 0]);
      expect(await counts(b)).toEqual([0, 0]);

      // The blocked user cannot find or follow the blocker.
      await get(b, `/users/${a.id}`).expect(404);
      await get(b, `/users/by-username/${a.username}`).expect(404);
      await post(b, `/users/${a.id}/follow`).expect(404);
      // The blocker cannot follow until they unblock.
      expect((await post(a, `/users/${b.id}/follow`).expect(403)).body.code).toBe('blocked');
      // Neither shows up in the other's search.
      const sb = await get(b, `/users/search?q=${a.username}`).expect(200);
      expect(sb.body.items.map((u: { id: string }) => u.id)).not.toContain(a.id);
      const sa = await get(a, `/users/search?q=${b.username}`).expect(200);
      expect(sa.body.items.map((u: { id: string }) => u.id)).not.toContain(b.id);

      const list = await get(a, '/users/me/blocks').expect(200);
      expect(list.body.items.map((u: { id: string }) => u.id)).toEqual([b.id]);

      const un = await del(a, `/users/${b.id}/block`).expect(200);
      expect(un.body.blocked).toBe(false);
      await get(b, `/users/${a.id}`).expect(200);
      expect((await get(a, '/users/me/blocks').expect(200)).body.items).toHaveLength(0);
    });

    it('cannot block yourself', async () => {
      const a = await createUser(t);
      await post(a, `/users/${a.id}/block`).expect(400);
    });
  });

  describe('discovery', () => {
    it('searches users by name and username; validates the query', async () => {
      const a = await createUser(t);
      const z = await createUser(t, { name: 'Zephyrine Quillfeather', username: 'zephyq_rider' });
      const byName = await get(a, '/users/search?q=zephyrine').expect(200);
      expect(byName.body.items[0]).toMatchObject({ id: z.id, relationship: { following: 'none' } });
      const byUser = await get(a, '/users/search?q=zephyq').expect(200);
      expect(byUser.body.items.map((u: { id: string }) => u.id)).toContain(z.id);
      await get(a, '/users/search').expect(400);
    });

    it('suggests people the viewer does not follow, never themselves or blocked users', async () => {
      const [a, b, c, d] = [await createUser(t), await createUser(t), await createUser(t), await createUser(t)];
      await post(a, `/users/${b.id}/follow`).expect(200);
      await post(a, `/users/${c.id}/block`).expect(200);
      const ids: string[] = [];
      let cursor: string | null = null;
      do {
        const res: { body: { items: any[]; nextCursor: string | null } } = await get(a, `/users/suggested?limit=50${cursor ? `&cursor=${cursor}` : ''}`).expect(200);
        ids.push(...res.body.items.map((u: { id: string }) => u.id));
        cursor = res.body.nextCursor;
      } while (cursor);
      expect(ids).toContain(d.id);
      expect(ids).not.toContain(a.id);
      expect(ids).not.toContain(b.id);
      expect(ids).not.toContain(c.id);
      expect(new Set(ids).size).toBe(ids.length);
    });
  });
});
