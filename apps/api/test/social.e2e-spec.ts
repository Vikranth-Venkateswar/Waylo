import type { PrismaService } from '../src/common/prisma/prisma.service.js';
import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

const V1 = '/api/v1';
const MISSING = '019a0000-0000-7000-8000-000000000000';
type Item = { id: string };

describe('Posts, comments, feeds, stories and search (e2e)', () => {
  let t: TestApp;
  let prisma: PrismaService;
  let mediaSeq = 0;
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
  const ids = (res: { body: { items: Item[] } }) => res.body.items.map((i) => i.id);

  /** The media API belongs to another area, so uploads are simulated with READY rows. */
  const media = async (u: TestUser, type: 'IMAGE' | 'VIDEO' = 'IMAGE') =>
    (
      await prisma.media.create({
        data: { ownerId: u.id, type, status: 'READY', storageKey: `t/${u.id}/${mediaSeq++}`, contentType: type === 'IMAGE' ? 'image/jpeg' : 'video/mp4' },
      })
    ).id;
  const photo = async (u: TestUser, extra: object = {}) =>
    (await post(u, '/posts', { kind: 'photo', mediaIds: [await media(u)], caption: 'A ride', ...extra }).expect(201)).body as Item & Record<string, any>;
  const follow = (a: TestUser, b: TestUser) => post(a, `/users/${b.id}/follow`).expect(200);
  const all = async (u: TestUser, path: string, limit: number) => {
    const out: any[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const sep = path.includes('?') ? '&' : '?';
      const res: { body: { items: any[]; nextCursor: string | null } } = await get(u, `${path}${sep}limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`).expect(200);
      out.push(...res.body.items);
      cursor = res.body.nextCursor;
      if (++pages > 50) throw new Error('pagination did not terminate');
    } while (cursor);
    return out;
  };

  describe('posts', () => {
    it('requires sign-in', async () => {
      await t.http.get(`${V1}/feed/home`).expect(401);
      await t.http.post(`${V1}/posts`).send({ kind: 'photo' }).expect(401);
      await t.http.get(`${V1}/posts/${MISSING}`).expect(401);
    });

    it('creates a photo post with hashtags, and returns the full DTO', async () => {
      const a = await createUser(t);
      const m = await media(a);
      const res = await post(a, '/posts', { kind: 'photo', mediaIds: [m], caption: 'Dawn loop #MonsoonRide', hashtags: ['#Ghats'], location: 'Lonavala', category: 'motorcycle' }).expect(201);
      expect(res.body).toMatchObject({
        kind: 'photo',
        caption: 'Dawn loop #MonsoonRide',
        location: 'Lonavala',
        category: 'motorcycle',
        visibility: 'public',
        likeCount: 0,
        commentCount: 0,
        shareCount: 0,
        saveCount: 0,
        viewer: { liked: false, saved: false },
        author: { id: a.id, username: a.username },
      });
      expect([...res.body.hashtags].sort()).toEqual(['ghats', 'monsoonride']);
      expect(res.body.media).toHaveLength(1);
      expect(res.body.media[0]).toMatchObject({ id: m, type: 'image' });
      expect((await prisma.user.findUniqueOrThrow({ where: { id: a.id } })).postCount).toBe(1);
      const fetched = await get(a, `/posts/${res.body.id}`).expect(200);
      expect(fetched.body.id).toBe(res.body.id);
    });

    it('validates kind / media rules and ownership of media', async () => {
      const [a, b] = [await createUser(t), await createUser(t)];
      await post(a, '/posts', { kind: 'nonsense', mediaIds: [] }).expect(400);
      await post(a, '/posts', { kind: 'photo', mediaIds: [] }).expect(400);
      await post(a, '/posts', { kind: 'carousel', mediaIds: [await media(a)] }).expect(400);
      await post(a, '/posts', { kind: 'reel', mediaIds: [await media(a, 'IMAGE')] }).expect(400);
      const foreign = await post(a, '/posts', { kind: 'photo', mediaIds: [await media(b)] }).expect(400);
      expect(foreign.body.code).toBe('invalid_media');
      await post(a, '/posts', { kind: 'photo', mediaIds: [await media(a)], caption: 'x'.repeat(2201) }).expect(400);
      expect((await post(a, '/posts', { kind: 'activity', mediaIds: [] }).expect(400)).body.code).toBe('activity_required');
      const carousel = await post(a, '/posts', { kind: 'carousel', mediaIds: [await media(a), await media(a), await media(a)] }).expect(201);
      expect(carousel.body.media).toHaveLength(3);
      const reel = await post(a, '/posts', { kind: 'reel', mediaIds: [await media(a, 'VIDEO')] }).expect(201);
      expect(reel.body.kind).toBe('reel');
    });

    it('updates and deletes: author only; 404 after delete; hashtags follow the caption', async () => {
      const [a, b] = [await createUser(t), await createUser(t)];
      const p = await photo(a, { caption: 'First #alpha' });
      await patch(b, `/posts/${p.id}`, { caption: 'hijack' }).expect(403);
      await del(b, `/posts/${p.id}`).expect(403);
      const upd = await patch(a, `/posts/${p.id}`, { caption: 'Second #beta', visibility: 'followers' }).expect(200);
      expect(upd.body).toMatchObject({ caption: 'Second #beta', visibility: 'followers', hashtags: ['beta'] });
      await patch(a, `/posts/${MISSING}`, { caption: 'x' }).expect(404);
      await del(a, `/posts/${p.id}`).expect(204);
      await get(a, `/posts/${p.id}`).expect(404);
      await del(a, `/posts/${p.id}`).expect(404);
      expect((await prisma.user.findUniqueOrThrow({ where: { id: a.id } })).postCount).toBe(0);
      expect(ids(await get(a, `/users/${a.id}/posts`).expect(200))).toEqual([]);
    });

    it('like and save are idempotent with exact counters and viewer state', async () => {
      const [a, b, c] = [await createUser(t), await createUser(t), await createUser(t)];
      const p = await photo(a);
      expect((await post(b, `/posts/${p.id}/like`).expect(200)).body).toEqual({ liked: true, likeCount: 1 });
      expect((await post(b, `/posts/${p.id}/like`).expect(200)).body).toEqual({ liked: true, likeCount: 1 });
      expect((await post(c, `/posts/${p.id}/like`).expect(200)).body).toEqual({ liked: true, likeCount: 2 });
      expect((await post(b, `/posts/${p.id}/save`).expect(200)).body).toEqual({ saved: true, saveCount: 1 });
      expect((await post(b, `/posts/${p.id}/save`).expect(200)).body).toEqual({ saved: true, saveCount: 1 });

      expect((await get(b, `/posts/${p.id}`).expect(200)).body).toMatchObject({ likeCount: 2, saveCount: 1, viewer: { liked: true, saved: true } });
      expect((await get(a, `/posts/${p.id}`).expect(200)).body.viewer).toEqual({ liked: false, saved: false });
      expect(ids(await get(b, '/posts/saved').expect(200))).toEqual([p.id]);
      expect(ids(await get(c, '/posts/saved').expect(200))).toEqual([]);
      expect(await prisma.notification.count({ where: { userId: a.id, type: 'LIKE' } })).toBe(2);

      expect((await del(b, `/posts/${p.id}/like`).expect(200)).body).toEqual({ liked: false, likeCount: 1 });
      expect((await del(b, `/posts/${p.id}/like`).expect(200)).body).toEqual({ liked: false, likeCount: 1 });
      expect((await del(b, `/posts/${p.id}/save`).expect(200)).body).toEqual({ saved: false, saveCount: 0 });
      expect((await del(b, `/posts/${p.id}/save`).expect(200)).body).toEqual({ saved: false, saveCount: 0 });
      const row = await prisma.post.findUniqueOrThrow({ where: { id: p.id } });
      expect([row.likeCount, row.saveCount]).toEqual([1, 0]);
      expect(await prisma.notification.count({ where: { userId: a.id, type: 'LIKE' } })).toBe(1);

      await post(b, `/posts/${MISSING}/like`).expect(404);
      await post(b, '/posts/nope/like').expect(400);
    });

    it('liking your own post does not notify you; share and view count', async () => {
      const [a, b] = [await createUser(t), await createUser(t)];
      const p = await photo(a);
      await post(a, `/posts/${p.id}/like`).expect(200);
      expect(await prisma.notification.count({ where: { userId: a.id } })).toBe(0);
      expect((await post(b, `/posts/${p.id}/share`, { channel: 'external' }).expect(200)).body.shareCount).toBe(1);
      await post(b, `/posts/${p.id}/share`, { channel: 'fax' }).expect(400);
      const v = await post(b, `/posts/${p.id}/view`).expect(200);
      expect(v.body.viewCount).toBeGreaterThanOrEqual(1);
    });

    it('mentions notify the mentioned user once', async () => {
      const [a, b] = [await createUser(t), await createUser(t)];
      await photo(a, { caption: `Great day with @${b.username} and @${b.username} and @${a.username}` });
      expect(await prisma.notification.count({ where: { userId: b.id, type: 'MENTION' } })).toBe(1);
      expect(await prisma.notification.count({ where: { userId: a.id, type: 'MENTION' } })).toBe(0);
    });

    it("lists a user's posts newest first, filtered by kind, paginated without duplicates", async () => {
      const [a, b] = [await createUser(t), await createUser(t)];
      const made: string[] = [];
      for (let i = 0; i < 5; i++) made.push((await photo(a, { caption: `p${i}` })).id);
      const reel = await post(a, '/posts', { kind: 'reel', mediaIds: [await media(a, 'VIDEO')] }).expect(201);
      const got = (await all(b, `/users/${a.id}/posts`, 2)).map((p) => p.id);
      expect(got).toEqual([reel.body.id, ...made.reverse()]);
      expect(ids(await get(b, `/users/${a.id}/posts?kind=reel`).expect(200))).toEqual([reel.body.id]);
      await get(b, `/users/${a.id}/posts?limit=500`).expect(400);
      await get(b, `/users/${MISSING}/posts`).expect(404);
    });
  });

  describe('visibility', () => {
    it('private account: stranger and pending follower cannot see; accepted follower and owner can', async () => {
      const [owner, follower, pending, stranger] = [await createUser(t), await createUser(t), await createUser(t), await createUser(t)];
      await follow(follower, owner);
      await patch(owner, '/users/me', { isPrivate: true }).expect(200);
      await follow(pending, owner);
      const p = await photo(owner, { caption: 'private thoughts #secretridex' });

      await get(owner, `/posts/${p.id}`).expect(200);
      await get(follower, `/posts/${p.id}`).expect(200);
      await get(stranger, `/posts/${p.id}`).expect(404);
      await get(pending, `/posts/${p.id}`).expect(404);

      expect(ids(await get(follower, `/users/${owner.id}/posts`).expect(200))).toEqual([p.id]);
      expect((await get(stranger, `/users/${owner.id}/posts`).expect(403)).body.code).toBe('private_account');
      await get(pending, `/users/${owner.id}/posts`).expect(403);

      // Not interactable, not discoverable.
      await post(stranger, `/posts/${p.id}/like`).expect(404);
      await post(stranger, `/posts/${p.id}/comments`, { text: 'hi' }).expect(404);
      await get(stranger, `/posts/${p.id}/comments`).expect(404);
      expect(ids(await get(stranger, '/feed/explore?limit=50').expect(200))).not.toContain(p.id);
      expect(ids(await get(follower, '/feed/explore?limit=50').expect(200))).not.toContain(p.id);
      expect(ids(await get(stranger, '/hashtags/secretridex/posts').expect(200))).toEqual([]);
      expect(ids(await get(follower, '/hashtags/secretridex/posts').expect(200))).toEqual([p.id]);
      expect(ids(await get(follower, '/feed/home').expect(200))).toContain(p.id);
    });

    it('followers-only and private posts on a public account', async () => {
      const [owner, follower, stranger] = [await createUser(t), await createUser(t), await createUser(t)];
      await follow(follower, owner);
      const pub = await photo(owner);
      const fo = await photo(owner, { visibility: 'followers' });
      const pr = await photo(owner, { visibility: 'private' });

      expect(ids(await get(owner, `/users/${owner.id}/posts`).expect(200))).toEqual([pr.id, fo.id, pub.id]);
      expect(ids(await get(follower, `/users/${owner.id}/posts`).expect(200))).toEqual([fo.id, pub.id]);
      expect(ids(await get(stranger, `/users/${owner.id}/posts`).expect(200))).toEqual([pub.id]);
      await get(stranger, `/posts/${fo.id}`).expect(404);
      await get(follower, `/posts/${fo.id}`).expect(200);
      await get(follower, `/posts/${pr.id}`).expect(404);
      await get(owner, `/posts/${pr.id}`).expect(200);
      const home = ids(await get(follower, '/feed/home?limit=50').expect(200));
      expect(home).toContain(fo.id);
      expect(home).not.toContain(pr.id);
    });

    it('blocks hide posts both ways everywhere', async () => {
      const [a, b] = [await createUser(t), await createUser(t)];
      const pa = await photo(a, { caption: 'from a #blocktagx' });
      const pb = await photo(b, { caption: 'from b #blocktagx' });
      await post(b, `/posts/${pa.id}/save`).expect(200);
      await post(a, `/users/${b.id}/block`).expect(200);

      await get(b, `/posts/${pa.id}`).expect(404);
      await get(a, `/posts/${pb.id}`).expect(404);
      await get(b, `/users/${a.id}/posts`).expect(404);
      expect(ids(await get(b, '/feed/explore?limit=50').expect(200))).not.toContain(pa.id);
      expect(ids(await get(a, '/feed/explore?limit=50').expect(200))).not.toContain(pb.id);
      expect(ids(await get(b, '/feed/home?limit=50').expect(200))).not.toContain(pa.id);
      expect(ids(await get(a, '/hashtags/blocktagx/posts').expect(200))).toEqual([pa.id]);
      expect(ids(await get(b, '/hashtags/blocktagx/posts').expect(200))).toEqual([pb.id]);
      expect(ids(await get(b, '/posts/saved').expect(200))).toEqual([]);
      await post(b, `/posts/${pa.id}/comments`, { text: 'still here' }).expect(404);
    });
  });

  describe('comments', () => {
    it('comments and one-level replies with counters, notifications and likes', async () => {
      const [author, b, c] = [await createUser(t), await createUser(t), await createUser(t)];
      const p = await photo(author);
      const c1 = await post(b, `/posts/${p.id}/comments`, { text: 'Lovely route' }).expect(201);
      expect(c1.body).toMatchObject({ postId: p.id, text: 'Lovely route', likeCount: 0, replyCount: 0, viewer: { liked: false }, author: { id: b.id } });
      expect(c1.body.parentId).toBeUndefined();
      const r1 = await post(c, `/posts/${p.id}/comments`, { text: 'Agreed', parentId: c1.body.id }).expect(201);
      expect(r1.body.parentId).toBe(c1.body.id);
      // A reply to a reply is attached to the top-level comment.
      const r2 = await post(author, `/posts/${p.id}/comments`, { text: 'Thanks both', parentId: r1.body.id }).expect(201);
      expect(r2.body.parentId).toBe(c1.body.id);
      const c2 = await post(c, `/posts/${p.id}/comments`, { text: 'Second top-level' }).expect(201);

      expect((await get(author, `/posts/${p.id}`).expect(200)).body.commentCount).toBe(4);
      const top = await get(author, `/posts/${p.id}/comments`).expect(200);
      expect(ids(top)).toEqual([c1.body.id, c2.body.id]);
      expect(top.body.items[0].replyCount).toBe(2);
      const flat = await get(author, `/posts/${p.id}/comments?flat=true`).expect(200);
      expect(ids(flat)).toEqual([c1.body.id, r1.body.id, r2.body.id, c2.body.id]);
      const replies = await get(author, `/comments/${c1.body.id}/replies`).expect(200);
      expect(ids(replies)).toEqual([r1.body.id, r2.body.id]);

      expect(await prisma.notification.count({ where: { userId: author.id, type: 'COMMENT' } })).toBeGreaterThanOrEqual(1);
      expect(await prisma.notification.count({ where: { userId: b.id, type: 'COMMENT' } })).toBeGreaterThanOrEqual(1);

      expect((await post(author, `/comments/${c1.body.id}/like`).expect(200)).body).toEqual({ liked: true, likeCount: 1 });
      expect((await post(author, `/comments/${c1.body.id}/like`).expect(200)).body).toEqual({ liked: true, likeCount: 1 });
      expect((await get(author, `/posts/${p.id}/comments`).expect(200)).body.items[0]).toMatchObject({ likeCount: 1, viewer: { liked: true } });
      expect((await get(b, `/posts/${p.id}/comments`).expect(200)).body.items[0].viewer.liked).toBe(false);
      expect((await del(author, `/comments/${c1.body.id}/like`).expect(200)).body).toEqual({ liked: false, likeCount: 0 });
      expect((await del(author, `/comments/${c1.body.id}/like`).expect(200)).body).toEqual({ liked: false, likeCount: 0 });
    });

    it('validates comments and rejects a parent from another post', async () => {
      const [a, b] = [await createUser(t), await createUser(t)];
      const [p1, p2] = [await photo(a), await photo(a)];
      await post(b, `/posts/${p1.id}/comments`, { text: '   ' }).expect(400);
      await post(b, `/posts/${p1.id}/comments`, { text: 'x'.repeat(1001) }).expect(400);
      await post(b, `/posts/${MISSING}/comments`, { text: 'hello' }).expect(404);
      const other = await post(b, `/posts/${p2.id}/comments`, { text: 'on p2' }).expect(201);
      const bad = await post(b, `/posts/${p1.id}/comments`, { text: 'cross', parentId: other.body.id }).expect(400);
      expect(bad.body.code).toBe('invalid_parent');
      await get(b, `/comments/${MISSING}/replies`).expect(404);
    });

    it('delete: comment author or post author only; replies go with the parent; counters stay exact', async () => {
      const [author, b, c] = [await createUser(t), await createUser(t), await createUser(t)];
      const p = await photo(author);
      const c1 = (await post(b, `/posts/${p.id}/comments`, { text: 'one' }).expect(201)).body;
      await post(c, `/posts/${p.id}/comments`, { text: 'reply', parentId: c1.id }).expect(201);
      const c2 = (await post(c, `/posts/${p.id}/comments`, { text: 'two' }).expect(201)).body;
      await del(b, `/comments/${c2.id}`).expect(403);
      await del(c, `/comments/${c2.id}`).expect(204);
      await del(c, `/comments/${c2.id}`).expect(404);
      expect((await get(author, `/posts/${p.id}`).expect(200)).body.commentCount).toBe(2);
      await del(author, `/comments/${c1.id}`).expect(204); // post author removes b's comment and its reply
      expect((await get(author, `/posts/${p.id}`).expect(200)).body.commentCount).toBe(0);
      expect(ids(await get(author, `/posts/${p.id}/comments?flat=true`).expect(200))).toEqual([]);
    });
  });

  describe('feeds', () => {
    it('home: followed and own posts newest first, recommended flagged, no duplicates across pages', async () => {
      const [viewer, f1, f2, stranger, privStranger] = [await createUser(t), await createUser(t), await createUser(t), await createUser(t), await createUser(t)];
      await follow(viewer, f1);
      await follow(viewer, f2);
      const followed: string[] = [];
      for (let i = 0; i < 4; i++) {
        followed.push((await photo(f1, { caption: `f1-${i}` })).id);
        followed.push((await photo(f2, { caption: `f2-${i}` })).id);
      }
      followed.push((await photo(viewer, { caption: 'mine' })).id);
      const strangerPosts: string[] = [];
      for (let i = 0; i < 4; i++) strangerPosts.push((await photo(stranger, { caption: `s-${i}` })).id);
      const hidden = [
        (await photo(stranger, { visibility: 'followers' })).id,
        (await photo(privStranger)).id,
        (await photo(f1, { visibility: 'private' })).id,
      ];
      await patch(privStranger, '/users/me', { isPrivate: true }).expect(200);

      const items = await all(viewer, '/feed/home', 5);
      const got = items.map((p) => p.id);
      expect(new Set(got).size).toBe(got.length);
      for (const id of [...followed, ...strangerPosts]) expect(got).toContain(id);
      for (const id of hidden) expect(got).not.toContain(id);

      const main = items.filter((p) => !p.recommended).map((p) => p.id);
      expect(main).toEqual([...followed].reverse());
      const rec = items.filter((p) => p.recommended);
      expect(rec.map((p) => p.id).filter((id) => strangerPosts.includes(id)).sort()).toEqual([...strangerPosts].sort());
      for (const p of rec) expect([viewer.id, f1.id, f2.id]).not.toContain(p.author.id);

      // First page: 4 followed posts then one recommended.
      const first = await get(viewer, '/feed/home?limit=5').expect(200);
      expect(first.body.items.map((p: any) => !!p.recommended)).toEqual([false, false, false, false, true]);
      expect(first.body.nextCursor).toEqual(expect.any(String));

      // A post published mid-scroll does not shift later pages into duplicates.
      await photo(f1, { caption: 'breaking' });
      await photo(stranger, { caption: 'breaking too' });
      const page2 = await get(viewer, `/feed/home?limit=5&cursor=${first.body.nextCursor}`).expect(200);
      expect(ids(page2).filter((id) => ids(first).includes(id))).toEqual([]);

      await get(viewer, '/feed/home?cursor=not-a-cursor').expect(400);
      await get(viewer, '/feed/home?limit=0').expect(400);
    });

    it('following feed has only followed and own posts', async () => {
      const [viewer, f, stranger] = [await createUser(t), await createUser(t), await createUser(t)];
      await follow(viewer, f);
      const a = await photo(f);
      const b = await photo(viewer);
      await photo(stranger);
      expect((await all(viewer, '/feed/following', 1)).map((p) => p.id)).toEqual([b.id, a.id]);
    });

    it('explore filters by category; reels returns only reels', async () => {
      const a = await createUser(t);
      const viewer = await createUser(t);
      const hike = await photo(a, { category: 'hiking' });
      const run = await photo(a, { category: 'running' });
      const reel = (await post(a, '/posts', { kind: 'reel', mediaIds: [await media(a, 'VIDEO')], category: 'hiking' }).expect(201)).body;
      const hiking = (await all(viewer, '/feed/explore?category=hiking', 50)).map((p) => p.id);
      expect(hiking).toContain(hike.id);
      expect(hiking).toContain(reel.id);
      expect(hiking).not.toContain(run.id);
      const everything = (await all(viewer, '/feed/explore', 50)).map((p) => p.id);
      expect(everything).toEqual(expect.arrayContaining([hike.id, run.id, reel.id]));
      expect(new Set(everything).size).toBe(everything.length);
      const reels = await all(viewer, '/feed/reels', 50);
      expect(reels.map((p) => p.id)).toContain(reel.id);
      expect(reels.every((p) => p.kind === 'reel')).toBe(true);
      await get(viewer, '/feed/explore?category=swimming').expect(400);
    });
  });

  describe('stories', () => {
    it('creates stories, groups the tray, tracks seen state and viewers', async () => {
      const [author, follower, stranger] = [await createUser(t), await createUser(t), await createUser(t)];
      await follow(follower, author);
      const s1 = (await post(author, '/stories', { mediaId: await media(author), caption: 'one' }).expect(201)).body;
      const s2 = (await post(author, '/stories', { mediaId: await media(author, 'VIDEO') }).expect(201)).body;
      expect(s1).toMatchObject({ caption: 'one', seen: true, viewCount: 0 }); // your own stories always count as seen
      expect(new Date(s1.expiresAt).getTime() - new Date(s1.createdAt).getTime()).toBeGreaterThan(23.9 * 3600_000);
      await post(author, '/stories', { mediaId: await media(follower) }).expect(400);
      await post(author, '/stories', {}).expect(400);

      const tray = await get(follower, '/stories').expect(200);
      expect(tray.body.items).toHaveLength(1);
      expect(tray.body.items[0]).toMatchObject({ id: author.id, user: { id: author.id }, seen: false });
      expect(tray.body.items[0].items.map((i: Item) => i.id)).toEqual([s1.id, s2.id]);
      // People you do not follow are not in your tray, but a public account's stories can be opened from the profile.
      expect((await get(stranger, '/stories').expect(200)).body.items).toHaveLength(0);
      expect((await get(stranger, `/users/${author.id}/stories`).expect(200)).body.items).toHaveLength(2);

      expect((await post(follower, `/stories/${s1.id}/view`).expect(200)).body).toEqual({ seen: true });
      await post(follower, `/stories/${s1.id}/view`).expect(200);
      let mine = (await get(follower, '/stories').expect(200)).body.items[0];
      expect(mine.seen).toBe(false);
      expect(mine.items.map((i: any) => i.seen)).toEqual([true, false]);
      await post(follower, `/stories/${s2.id}/view`).expect(200);
      mine = (await get(follower, '/stories').expect(200)).body.items[0];
      expect(mine.seen).toBe(true);

      const viewers = await get(author, `/stories/${s1.id}/viewers`).expect(200);
      expect(viewers.body.items.map((u: Item) => u.id)).toEqual([follower.id]);
      await get(follower, `/stories/${s1.id}/viewers`).expect(403);
      // The author sees their own tray entry first with view counts.
      const own = (await get(author, '/stories').expect(200)).body.items[0];
      expect(own.id).toBe(author.id);
      expect(own.items[0].viewCount).toBe(1);

      await del(follower, `/stories/${s1.id}`).expect(403);
      await del(author, `/stories/${s1.id}`).expect(204);
      await del(author, `/stories/${s1.id}`).expect(404);
      expect((await get(follower, '/stories').expect(200)).body.items[0].items.map((i: Item) => i.id)).toEqual([s2.id]);
      await post(follower, `/stories/${MISSING}/view`).expect(404);
    });

    it('expired stories disappear from the tray, the profile and viewing', async () => {
      const [author, follower] = [await createUser(t), await createUser(t)];
      await follow(follower, author);
      const s = (await post(author, '/stories', { mediaId: await media(author) }).expect(201)).body;
      expect((await get(follower, '/stories').expect(200)).body.items).toHaveLength(1);
      await prisma.story.update({ where: { id: s.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      expect((await get(follower, '/stories').expect(200)).body.items).toHaveLength(0);
      await get(follower, `/users/${author.id}/stories`).expect(404);
      await post(follower, `/stories/${s.id}/view`).expect(404);
    });

    it('private-account and blocked stories are hidden', async () => {
      const [author, follower, stranger] = [await createUser(t), await createUser(t), await createUser(t)];
      await follow(follower, author);
      await patch(author, '/users/me', { isPrivate: true }).expect(200);
      const s = (await post(author, '/stories', { mediaId: await media(author) }).expect(201)).body;
      await get(stranger, `/users/${author.id}/stories`).expect(404);
      await post(stranger, `/stories/${s.id}/view`).expect(404);
      await get(follower, `/users/${author.id}/stories`).expect(200);
      await post(author, `/users/${follower.id}/block`).expect(200);
      expect((await get(follower, '/stories').expect(200)).body.items).toHaveLength(0);
      await get(follower, `/users/${author.id}/stories`).expect(404);
    });
  });

  describe('search and hashtags', () => {
    it('searches users, posts and hashtags together', async () => {
      const viewer = await createUser(t);
      const u = await createUser(t, { name: 'Kestrelwing Voyager', username: 'kestrelwing_v' });
      const p = await photo(u, { caption: 'Crossing the kestrelwing pass #kestrelwingpass' });
      const res = await get(viewer, '/search?q=kestrelwing').expect(200);
      expect(res.body.users.map((x: Item) => x.id)).toContain(u.id);
      expect(res.body.posts.map((x: Item) => x.id)).toContain(p.id);
      expect(res.body.hashtags.map((h: { tag: string }) => h.tag)).toContain('kestrelwingpass');
      expect(res.body.posts[0].viewer).toEqual({ liked: false, saved: false });
      await get(viewer, '/search').expect(400);
      await get(viewer, '/search?q=').expect(400);
      expect(ids(await get(viewer, '/posts/search?q=kestrelwing').expect(200))).toEqual([p.id]);
    });

    it('hashtags: counts, trending order, lookup, posts by tag, counts drop on delete', async () => {
      const [a, b] = [await createUser(t), await createUser(t)];
      const p1 = await photo(a, { caption: '#trendtestbig one' });
      const p2 = await photo(b, { caption: '#TrendTestBig two #trendtestsmall' });
      const trending = await get(a, '/hashtags/trending?limit=50').expect(200);
      const tags: { tag: string; postCount: number }[] = trending.body.items;
      const big = tags.find((h) => h.tag === 'trendtestbig')!;
      const small = tags.find((h) => h.tag === 'trendtestsmall')!;
      expect(big.postCount).toBe(2);
      expect(small.postCount).toBe(1);
      expect(tags.indexOf(big)).toBeLessThan(tags.indexOf(small));
      for (let i = 1; i < tags.length; i++) expect(tags[i - 1]!.postCount).toBeGreaterThanOrEqual(tags[i]!.postCount);

      expect((await get(a, '/hashtags?q=trendtests').expect(200)).body.items.map((h: { tag: string }) => h.tag)).toEqual(['trendtestsmall']);
      expect((await get(a, '/hashtags/TrendTestBig').expect(200)).body).toMatchObject({ tag: 'trendtestbig', postCount: 2 });
      expect((await get(a, '/hashtags/neverusedtagzzz').expect(200)).body).toEqual({ tag: 'neverusedtagzzz', postCount: 0, category: 'general' });
      expect(ids(await get(a, '/hashtags/trendtestbig/posts').expect(200))).toEqual([p2.id, p1.id]);
      expect(ids(await get(a, '/hashtags/neverusedtagzzz/posts').expect(200))).toEqual([]);

      await del(b, `/posts/${p2.id}`).expect(204);
      expect((await get(a, '/hashtags/trendtestbig').expect(200)).body.postCount).toBe(1);
      expect(ids(await get(a, '/hashtags/trendtestbig/posts').expect(200))).toEqual([p1.id]);
    });
  });
});
