import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

type Prisma = InstanceType<typeof import('../src/common/prisma/prisma.service.js').PrismaService>;

describe('Reports (e2e)', () => {
  let t: TestApp;
  let prisma: Prisma;
  let alice: TestUser;
  let bob: TestUser;
  let carol: TestUser;
  let postId: string;

  const report = (user: TestUser, body: Record<string, unknown>) => t.http.post('/api/v1/reports').set('Authorization', user.bearer).send(body);
  const MISSING = '019b0000-0000-7000-8000-000000000000';

  beforeAll(async () => {
    t = await createTestApp();
    const { PrismaService } = await import('../src/common/prisma/prisma.service.js');
    prisma = t.get(PrismaService);
    alice = await createUser(t);
    bob = await createUser(t);
    carol = await createUser(t);
    postId = (await prisma.post.create({ data: { authorId: bob.id, kind: 'PHOTO', caption: 'Buy followers cheap!!!' } })).id;
  });
  afterAll(async () => {
    await t.close();
  });

  it('requires sign-in', async () => {
    await t.http.post('/api/v1/reports').send({ targetType: 'post', targetId: postId, reason: 'spam' }).expect(401);
    await t.http.get('/api/v1/reports/mine').expect(401);
  });

  it('files a report against a post', async () => {
    const res = await report(alice, { targetType: 'post', targetId: postId, reason: 'spam', details: '  Sells followers  ' }).expect(201);
    expect(res.body).toMatchObject({ targetType: 'post', targetId: postId, reason: 'spam', details: 'Sells followers', status: 'open', alreadyReported: false });
    const row = await prisma.report.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(row).toMatchObject({ reporterId: alice.id, targetType: 'POST', status: 'OPEN' });
  });

  it('does not duplicate an open report from the same person on the same target', async () => {
    const again = await report(alice, { targetType: 'post', targetId: postId, reason: 'scam' }).expect(200);
    expect(again.body.alreadyReported).toBe(true);
    expect(again.body.reason).toBe('spam');
    expect(await prisma.report.count({ where: { reporterId: alice.id, targetId: postId } })).toBe(1);

    // Somebody else reporting the same post is a separate report.
    await report(carol, { targetType: 'post', targetId: postId, reason: 'spam' }).expect(201);
    expect(await prisma.report.count({ where: { targetId: postId } })).toBe(2);
  });

  it('accepts a new report once the earlier one has been resolved', async () => {
    await prisma.report.updateMany({ where: { reporterId: alice.id, targetId: postId }, data: { status: 'DISMISSED' } });
    await report(alice, { targetType: 'post', targetId: postId, reason: 'harassment' }).expect(201);
    expect(await prisma.report.count({ where: { reporterId: alice.id, targetId: postId } })).toBe(2);
  });

  it('reports users, comments, stories, activities, groups and communities', async () => {
    const comment = await prisma.comment.create({ data: { postId, authorId: bob.id, text: 'rude' } });
    const activity = await prisma.activity.create({ data: { userId: bob.id, type: 'CYCLING', title: 'Ride' } });
    const community = await prisma.community.create({ data: { slug: `c-${Date.now()}`, name: 'Bad club', ownerId: bob.id } });
    const group = await prisma.group.create({
      data: { organiserId: bob.id, name: 'Night race', activityType: 'MOTORCYCLE', startName: 'A', startLat: 13, startLng: 80, destinationName: 'B', destinationLat: 13.1, destinationLng: 80.1, scheduledAt: new Date(Date.now() + 86_400_000), inviteCode: `inv${Date.now()}` },
    });
    for (const [targetType, targetId, reason] of [
      ['user', bob.id, 'impersonation'],
      ['comment', comment.id, 'harassment'],
      ['activity', activity.id, 'privacy'],
      ['community', community.id, 'hate'],
      ['group', group.id, 'dangerousActivity'],
    ] as const) {
      const res = await report(alice, { targetType, targetId, reason }).expect(201);
      expect(res.body).toMatchObject({ targetType, targetId, reason, status: 'open' });
    }
  });

  it('only lets a member of the conversation report a message', async () => {
    const conversation = await prisma.conversation.create({ data: { kind: 'DIRECT', members: { create: [{ userId: alice.id }, { userId: bob.id }] } } as never });
    const message = await prisma.message.create({ data: { conversationId: conversation.id, senderId: bob.id, text: 'threat' } });
    await report(carol, { targetType: 'message', targetId: message.id, reason: 'harassment' }).expect(404);
    await report(alice, { targetType: 'message', targetId: message.id, reason: 'harassment' }).expect(201);
  });

  it('rejects invalid reports', async () => {
    await report(alice, { targetType: 'user', targetId: alice.id, reason: 'spam' }).expect(400); // yourself
    await report(alice, { targetType: 'post', targetId: MISSING, reason: 'spam' }).expect(404);
    await report(alice, { targetType: 'user', targetId: MISSING, reason: 'spam' }).expect(404);
    await report(alice, { targetType: 'post', targetId: postId, reason: 'boring' }).expect(400);
    await report(alice, { targetType: 'advert', targetId: postId, reason: 'spam' }).expect(400);
    await report(alice, { targetType: 'post', targetId: 'abc', reason: 'spam' }).expect(400);
    await report(alice, { targetType: 'post', targetId: postId, reason: 'spam', details: 'x'.repeat(1001) }).expect(400);
    await report(alice, {}).expect(400);
  });

  it("lists the caller's own reports, newest first, and nobody else's", async () => {
    const res = await t.http.get('/api/v1/reports/mine?limit=3').set('Authorization', alice.bearer).expect(200);
    expect(res.body.items).toHaveLength(3);
    expect(res.body.nextCursor).toEqual(expect.any(String));
    const times = res.body.items.map((i: { createdAt: string }) => i.createdAt);
    expect([...times].sort().reverse()).toEqual(times);

    const all: string[] = res.body.items.map((i: { id: string }) => i.id);
    let cursor: string | null = res.body.nextCursor;
    while (cursor) {
      const page = await t.http.get(`/api/v1/reports/mine?limit=3&cursor=${cursor}`).set('Authorization', alice.bearer).expect(200);
      all.push(...page.body.items.map((i: { id: string }) => i.id));
      cursor = page.body.nextCursor;
    }
    expect(all.length).toBe(await prisma.report.count({ where: { reporterId: alice.id } }));
    expect(new Set(all).size).toBe(all.length);

    const carols = await t.http.get('/api/v1/reports/mine').set('Authorization', carol.bearer).expect(200);
    expect(carols.body.items).toHaveLength(1);
    // The person who was reported is never told who reported them.
    const bobs = await t.http.get('/api/v1/reports/mine').set('Authorization', bob.bearer).expect(200);
    expect(bobs.body.items).toEqual([]);
    expect(JSON.stringify(res.body)).not.toContain(alice.email);
  });
});
