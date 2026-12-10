import type { PrismaService } from '../src/common/prisma/prisma.service.js';
import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

const V1 = '/api/v1';
const MISSING = '019a0000-0000-7000-8000-000000000000';
type Item = { id: string };

describe('Communities (e2e)', () => {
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
  const memberIds = (res: { body: { items: { user: Item }[] } }) => res.body.items.map((m) => m.user.id);
  const media = async (u: TestUser) =>
    (await prisma.media.create({ data: { ownerId: u.id, type: 'IMAGE', status: 'READY', storageKey: `t/c/${u.id}/${mediaSeq++}`, contentType: 'image/jpeg' } })).id;
  const community = async (u: TestUser, body: object = {}) =>
    (await post(u, '/communities', { name: `Riders ${mediaSeq++} club`, ...body }).expect(201)).body as Item & Record<string, any>;
  const communityPost = async (u: TestUser, communityId: string, status: number) =>
    post(u, '/posts', { kind: 'photo', mediaIds: [await media(u)], caption: 'club ride', communityId }).expect(status);
  const memberCount = async (id: string) => (await prisma.community.findUniqueOrThrow({ where: { id } })).memberCount;

  it('requires sign-in and validates input', async () => {
    await t.http.get(`${V1}/communities`).expect(401);
    await t.http.post(`${V1}/communities`).send({ name: 'Nope club' }).expect(401);
    const a = await createUser(t);
    await post(a, '/communities', { name: 'ab' }).expect(400);
    await post(a, '/communities', { name: 'Valid name', activityType: 'swimming' }).expect(400);
    await post(a, '/communities', { name: 'Valid name', coverMediaId: MISSING }).expect(400);
    await get(a, `/communities/${MISSING}`).expect(404);
    await get(a, '/communities/no-such-slug').expect(404);
  });

  it('creates a community with the creator as owner and a unique slug', async () => {
    const a = await createUser(t);
    const cover = await media(a);
    const res = await post(a, '/communities', { name: 'Western Ghats Riders', description: 'Weekend loops', activityType: 'motorcycle', coverMediaId: cover }).expect(201);
    expect(res.body).toMatchObject({
      slug: 'western-ghats-riders',
      name: 'Western Ghats Riders',
      description: 'Weekend loops',
      activityType: 'motorcycle',
      isPrivate: false,
      memberCount: 1,
      owner: { id: a.id },
      cover: { id: cover },
      viewer: { status: 'member', role: 'owner' },
    });
    const again = await post(a, '/communities', { name: 'Western Ghats Riders' }).expect(201);
    expect(again.body.slug).not.toBe('western-ghats-riders');
    expect(again.body.slug.startsWith('western-ghats-riders-')).toBe(true);
    expect((await get(a, '/communities/western-ghats-riders').expect(200)).body.id).toBe(res.body.id);
    expect((await get(a, `/communities/${res.body.id}`).expect(200)).body.slug).toBe('western-ghats-riders');
  });

  it('public community: join and leave are idempotent with an exact member count', async () => {
    const [owner, b, stranger] = [await createUser(t), await createUser(t), await createUser(t)];
    const c = await community(owner);
    expect((await get(b, `/communities/${c.id}`).expect(200)).body.viewer).toEqual({ status: 'none' });
    expect((await post(b, `/communities/${c.id}/join`).expect(200)).body).toMatchObject({ memberCount: 2, viewer: { status: 'member', role: 'member' } });
    await post(b, `/communities/${c.id}/join`).expect(200);
    expect(await memberCount(c.id)).toBe(2);
    expect(memberIds(await get(stranger, `/communities/${c.id}/members`).expect(200))).toEqual([owner.id, b.id]);
    expect(ids(await get(b, '/communities/mine').expect(200))).toEqual([c.id]);
    expect(ids(await get(stranger, '/communities/mine').expect(200))).toEqual([]);

    expect((await del(b, `/communities/${c.id}/join`).expect(200)).body).toMatchObject({ memberCount: 1, viewer: { status: 'none' } });
    await del(b, `/communities/${c.id}/join`).expect(200);
    expect(await memberCount(c.id)).toBe(1);
    expect((await del(owner, `/communities/${c.id}/join`).expect(409)).body.code).toBe('owner_cannot_leave');
  });

  it('only members post; the community feed shows those posts and they stay out of other feeds', async () => {
    const [owner, member, outsider] = [await createUser(t), await createUser(t), await createUser(t)];
    const c = await community(owner);
    await post(member, `/communities/${c.id}/join`).expect(200);
    await post(outsider, `/users/${member.id}/follow`).expect(200);
    expect((await communityPost(outsider, c.id, 403)).body.code).toBe('not_community_member');
    const p1 = (await communityPost(owner, c.id, 201)).body;
    const p2 = (await communityPost(member, c.id, 201)).body;
    expect(p2.communityId).toBe(c.id);

    // Public community: anyone can read the feed.
    expect(ids(await get(outsider, `/communities/${c.id}/posts`).expect(200))).toEqual([p2.id, p1.id]);
    const paged = await get(outsider, `/communities/${c.id}/posts?limit=1`).expect(200);
    expect(ids(paged)).toEqual([p2.id]);
    expect(ids(await get(outsider, `/communities/${c.id}/posts?limit=1&cursor=${paged.body.nextCursor}`).expect(200))).toEqual([p1.id]);
    // Community posts are not on the profile grid or in the home / explore feeds.
    expect(ids(await get(outsider, `/users/${member.id}/posts`).expect(200))).toEqual([]);
    expect(ids(await get(outsider, '/feed/home?limit=50').expect(200))).not.toContain(p2.id);
    expect(ids(await get(outsider, '/feed/explore?limit=50').expect(200))).not.toContain(p2.id);
  });

  it('private community: join needs approval; members, requests and posts are restricted', async () => {
    const [owner, mod, a, b, outsider] = [await createUser(t), await createUser(t), await createUser(t), await createUser(t), await createUser(t)];
    const c = await community(owner, { isPrivate: true });
    const p = (await communityPost(owner, c.id, 201)).body;

    expect((await post(a, `/communities/${c.id}/join`).expect(200)).body).toMatchObject({ memberCount: 1, viewer: { status: 'pending' } });
    await post(a, `/communities/${c.id}/join`).expect(200);
    await post(b, `/communities/${c.id}/join`).expect(200);
    expect(await memberCount(c.id)).toBe(1);

    // Pending and outside users see the card, nothing inside.
    expect((await get(outsider, `/communities/${c.id}`).expect(200)).body).toMatchObject({ isPrivate: true, viewer: { status: 'none' } });
    for (const u of [a, outsider]) {
      expect((await get(u, `/communities/${c.id}/posts`).expect(403)).body.code).toBe('private_community');
      await get(u, `/communities/${c.id}/members`).expect(403);
      await get(u, `/posts/${p.id}`).expect(404);
      await get(u, `/communities/${c.id}/requests`).expect(403);
    }
    await communityPost(a, c.id, 403);

    expect(memberIds(await get(owner, `/communities/${c.id}/requests`).expect(200)).sort()).toEqual([a.id, b.id].sort());
    await post(a, `/communities/${c.id}/members/${b.id}/approve`).expect(403);
    await post(owner, `/communities/${c.id}/members/${a.id}/approve`).expect(204);
    await post(owner, `/communities/${c.id}/members/${a.id}/approve`).expect(404);
    expect(await memberCount(c.id)).toBe(2);
    expect((await get(a, `/communities/${c.id}`).expect(200)).body.viewer).toEqual({ status: 'member', role: 'member' });
    expect(ids(await get(a, `/communities/${c.id}/posts`).expect(200))).toEqual([p.id]);
    await get(a, `/posts/${p.id}`).expect(200);
    await communityPost(a, c.id, 201);
    await get(a, `/communities/${c.id}/requests`).expect(403);

    // Declining a request = removing the pending row; the count does not move.
    await del(owner, `/communities/${c.id}/members/${b.id}`).expect(204);
    expect(await memberCount(c.id)).toBe(2);
    expect((await get(b, `/communities/${c.id}`).expect(200)).body.viewer).toEqual({ status: 'none' });

    // Moderators can approve and remove members, but not other moderators or the owner.
    await post(mod, `/communities/${c.id}/join`).expect(200);
    await post(owner, `/communities/${c.id}/members/${mod.id}/approve`).expect(204);
    await patch(a, `/communities/${c.id}/members/${mod.id}`, { role: 'moderator' }).expect(403);
    expect((await patch(owner, `/communities/${c.id}/members/${mod.id}`, { role: 'moderator' }).expect(200)).body).toMatchObject({ user: { id: mod.id }, role: 'moderator' });
    await patch(owner, `/communities/${c.id}/members/${mod.id}`, { role: 'owner' }).expect(400);
    await patch(owner, `/communities/${c.id}/members/${outsider.id}`, { role: 'moderator' }).expect(404);
    await post(b, `/communities/${c.id}/join`).expect(200);
    await post(mod, `/communities/${c.id}/members/${b.id}/approve`).expect(204);
    expect(await memberCount(c.id)).toBe(4);
    await del(mod, `/communities/${c.id}/members/${owner.id}`).expect(403);
    await patch(owner, `/communities/${c.id}/members/${a.id}`, { role: 'moderator' }).expect(200);
    await del(mod, `/communities/${c.id}/members/${a.id}`).expect(403);
    await del(a, `/communities/${c.id}/members/${b.id}`).expect(204);
    await del(a, `/communities/${c.id}/members/${b.id}`).expect(404);
    await del(b, `/communities/${c.id}/members/${a.id}`).expect(403);
    expect(await memberCount(c.id)).toBe(3);
    expect(memberIds(await get(owner, `/communities/${c.id}/members`).expect(200)).sort()).toEqual([owner.id, mod.id, a.id].sort());
  });

  it('update: owner and moderators edit, only the owner changes privacy; opening up admits pending requests', async () => {
    const [owner, mod, member, waiting] = [await createUser(t), await createUser(t), await createUser(t), await createUser(t)];
    const c = await community(owner);
    await post(mod, `/communities/${c.id}/join`).expect(200);
    await post(member, `/communities/${c.id}/join`).expect(200);
    await patch(owner, `/communities/${c.id}/members/${mod.id}`, { role: 'moderator' }).expect(200);

    await patch(member, `/communities/${c.id}`, { description: 'hijack' }).expect(403);
    await patch(owner, `/communities/${c.id}`, {}).expect(400);
    expect((await patch(mod, `/communities/${c.id}`, { description: 'Updated by a moderator', activityType: 'cycling' }).expect(200)).body).toMatchObject({
      description: 'Updated by a moderator',
      activityType: 'cycling',
    });
    await patch(mod, `/communities/${c.id}`, { isPrivate: true }).expect(403);
    expect((await patch(owner, `/communities/${c.id}`, { isPrivate: true, name: 'Renamed club' }).expect(200)).body).toMatchObject({ isPrivate: true, name: 'Renamed club', slug: c.slug });

    expect((await post(waiting, `/communities/${c.id}/join`).expect(200)).body.viewer.status).toBe('pending');
    expect(await memberCount(c.id)).toBe(3);
    await patch(owner, `/communities/${c.id}`, { isPrivate: false }).expect(200);
    expect(await memberCount(c.id)).toBe(4);
    expect((await get(waiting, `/communities/${c.id}`).expect(200)).body.viewer.status).toBe('member');
  });

  it('lists and searches communities, filtered by activity, paginated without duplicates', async () => {
    const [a, b] = [await createUser(t), await createUser(t)];
    const big = await community(a, { name: 'Quokkatrail Hikers', activityType: 'hiking', description: 'Sahyadri treks' });
    const small = await community(a, { name: 'Quokkatrail Runners', activityType: 'running' });
    const priv = await community(a, { name: 'Quokkatrail Secret', isPrivate: true });
    await post(b, `/communities/${big.id}/join`).expect(200);

    const found = await get(b, '/communities?q=quokkatrail').expect(200);
    expect(ids(found)).toHaveLength(3);
    expect(ids(found)[0]).toBe(big.id); // most members first
    expect(found.body.items[0].viewer.status).toBe('member');
    expect(ids(found)).toEqual(expect.arrayContaining([small.id, priv.id]));
    expect(ids(await get(b, '/communities?q=quokkatrail&activityType=running').expect(200))).toEqual([small.id]);
    expect(ids(await get(b, '/communities?q=sahyadri').expect(200))).toEqual([big.id]);
    await get(b, '/communities?activityType=swimming').expect(400);

    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const res: { body: { items: Item[]; nextCursor: string | null } } = await get(b, `/communities?q=quokkatrail&limit=2${cursor ? `&cursor=${cursor}` : ''}`).expect(200);
      seen.push(...res.body.items.map((i) => i.id));
      cursor = res.body.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(3);
    expect(new Set(seen).size).toBe(3);
  });

  it('delete: owner only; the community and its posts disappear', async () => {
    const [owner, member] = [await createUser(t), await createUser(t)];
    const c = await community(owner, { name: 'Shortlived Zebrafinch' });
    await post(member, `/communities/${c.id}/join`).expect(200);
    const p = (await communityPost(member, c.id, 201)).body;
    await del(member, `/communities/${c.id}`).expect(403);
    await del(owner, `/communities/${c.id}`).expect(204);
    await get(owner, `/communities/${c.id}`).expect(404);
    await del(owner, `/communities/${c.id}`).expect(404);
    await get(member, `/posts/${p.id}`).expect(404);
    await post(member, `/communities/${c.id}/join`).expect(404);
    await communityPost(member, c.id, 403);
    expect(ids(await get(member, '/communities/mine').expect(200))).toEqual([]);
    expect(ids(await get(member, '/communities?q=zebrafinch').expect(200))).toEqual([]);
  });

  it('blocks hide a community from the blocked owner\'s counterpart', async () => {
    const [owner, other] = [await createUser(t), await createUser(t)];
    const c = await community(owner, { name: 'Blocktest Ibexpath' });
    await post(owner, `/users/${other.id}/block`).expect(200);
    await get(other, `/communities/${c.id}`).expect(404);
    await post(other, `/communities/${c.id}/join`).expect(404);
    expect(ids(await get(other, '/communities?q=ibexpath').expect(200))).toEqual([]);
  });
});
