import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

type Prisma = InstanceType<typeof import('../src/common/prisma/prisma.service.js').PrismaService>;

const MISSING = '019b0000-0000-7000-8000-000000000000';
const DAY = 86_400_000;

describe('Admin API (e2e)', () => {
  let t: TestApp;
  let prisma: Prisma;
  let admin: TestUser;
  let mod: TestUser;
  let user: TestUser;

  const as = (who: TestUser) => ({
    get: (path: string) => t.http.get(`/api/v1/admin${path}`).set('Authorization', who.bearer),
    post: (path: string, body?: object) => t.http.post(`/api/v1/admin${path}`).set('Authorization', who.bearer).send(body ?? {}),
    patch: (path: string, body: object) => t.http.patch(`/api/v1/admin${path}`).set('Authorization', who.bearer).send(body),
    del: (path: string) => t.http.delete(`/api/v1/admin${path}`).set('Authorization', who.bearer),
  });
  const audits = (action: string, targetId?: string) => prisma.auditLog.findMany({ where: { action, targetId }, orderBy: { createdAt: 'asc' } });
  const login = (who: TestUser) => t.http.post('/api/v1/auth/login').send({ email: who.email, password: who.password });

  beforeAll(async () => {
    t = await createTestApp();
    const { PrismaService } = await import('../src/common/prisma/prisma.service.js');
    prisma = t.get(PrismaService);
    admin = await createUser(t, { name: 'Ada Admin' });
    mod = await createUser(t, { name: 'Mo Moderator' });
    user = await createUser(t, { name: 'Una User' });
    await prisma.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } });
    await prisma.user.update({ where: { id: mod.id }, data: { role: 'MODERATOR' } });
  });
  afterAll(async () => {
    await t.close();
  });

  describe('access control', () => {
    /** Every route of the admin API: [method, path, minimum role]. */
    const ROUTES: [string, string, 'mod' | 'admin'][] = [
      ['get', '/me', 'mod'],
      ['get', '/users', 'mod'],
      ['get', `/users/${MISSING}`, 'mod'],
      ['post', `/users/${MISSING}/suspend`, 'mod'],
      ['post', `/users/${MISSING}/unsuspend`, 'mod'],
      ['post', `/users/${MISSING}/sign-out`, 'mod'],
      ['patch', `/users/${MISSING}/role`, 'admin'],
      ['patch', `/users/${MISSING}/verified`, 'admin'],
      ['delete', `/users/${MISSING}`, 'admin'],
      ['get', '/content/posts', 'mod'],
      ['post', `/content/posts/${MISSING}/remove`, 'mod'],
      ['post', `/content/posts/${MISSING}/restore`, 'mod'],
      ['get', '/reports', 'mod'],
      ['get', `/reports/${MISSING}`, 'mod'],
      ['post', `/reports/${MISSING}/review`, 'mod'],
      ['post', `/reports/${MISSING}/action`, 'mod'],
      ['post', `/reports/${MISSING}/dismiss`, 'mod'],
      ['get', '/analytics/overview', 'mod'],
      ['get', '/system/health', 'mod'],
      ['get', '/costs', 'admin'],
      ['get', '/audit-logs', 'admin'],
      ['get', '/sponsors', 'admin'],
      ['post', '/sponsors', 'admin'],
      ['get', `/sponsors/${MISSING}`, 'admin'],
      ['patch', `/sponsors/${MISSING}`, 'admin'],
      ['delete', `/sponsors/${MISSING}`, 'admin'],
      ['get', '/campaigns', 'admin'],
      ['post', '/campaigns', 'admin'],
      ['get', `/campaigns/${MISSING}`, 'admin'],
      ['patch', `/campaigns/${MISSING}`, 'admin'],
      ['post', `/campaigns/${MISSING}/status`, 'admin'],
      ['delete', `/campaigns/${MISSING}`, 'admin'],
      ['get', '/ads', 'admin'],
      ['post', '/ads', 'admin'],
      ['get', `/ads/${MISSING}`, 'admin'],
      ['patch', `/ads/${MISSING}`, 'admin'],
      ['post', `/ads/${MISSING}/approve`, 'admin'],
      ['post', `/ads/${MISSING}/pause`, 'admin'],
      ['post', `/ads/${MISSING}/reject`, 'admin'],
      ['delete', `/ads/${MISSING}`, 'admin'],
      ['get', '/sponsored-events', 'admin'],
      ['post', '/sponsored-events', 'admin'],
      ['get', `/sponsored-events/${MISSING}`, 'admin'],
      ['patch', `/sponsored-events/${MISSING}`, 'admin'],
      ['post', `/sponsored-events/${MISSING}/publish`, 'admin'],
      ['post', `/sponsored-events/${MISSING}/unpublish`, 'admin'],
      ['delete', `/sponsored-events/${MISSING}`, 'admin'],
      ['get', `/reporting/campaigns/${MISSING}`, 'admin'],
      ['get', `/reporting/ads/${MISSING}`, 'admin'],
      ['get', `/reporting/events/${MISSING}`, 'admin'],
    ];
    const call = (method: string, path: string, bearer?: string) => {
      const req = (t.http as unknown as Record<string, (p: string) => ReturnType<typeof t.http.get>>)[method]!(`/api/v1/admin${path}`);
      return bearer ? req.set('Authorization', bearer) : req;
    };

    it('covers every route the admin controllers declare', async () => {
      const { RequestMethod } = await import('@nestjs/common');
      const { AdminController } = await import('../src/modules/admin/admin.controller.js');
      const { AdminAdsController } = await import('../src/modules/admin/admin-ads.controller.js');
      const declared: string[] = [];
      for (const controller of [AdminController, AdminAdsController]) {
        for (const name of Object.getOwnPropertyNames(controller.prototype)) {
          if (name === 'constructor') continue;
          const handler = (controller.prototype as unknown as Record<string, unknown>)[name] as object;
          const path = Reflect.getMetadata('path', handler) as string | undefined;
          if (path === undefined) continue;
          const method = RequestMethod[Reflect.getMetadata('method', handler) as number]!.toLowerCase();
          declared.push(`${method} /${path}`);
        }
      }
      const tested = ROUTES.map(([m, p]) => `${m} ${p.replaceAll(MISSING, ':id').replace('/content/posts', '/content/:kind')}`);
      expect(declared.sort()).toEqual(tested.sort());
      expect(declared.length).toBe(50);
    });

    it('rejects anonymous callers on every route (401)', async () => {
      for (const [method, path] of ROUTES) {
        const res = await call(method, path);
        expect([method, path, res.status]).toEqual([method, path, 401]);
      }
    });

    it('rejects ordinary users on every route (403)', async () => {
      for (const [method, path] of ROUTES) {
        const res = await call(method, path, user.bearer);
        expect([method, path, res.status]).toEqual([method, path, 403]);
      }
      expect(await prisma.auditLog.count()).toBe(0);
    });

    it('keeps moderators out of administrator-only routes', async () => {
      for (const [method, path, min] of ROUTES) {
        const res = await call(method, path, mod.bearer);
        if (min === 'admin') expect([method, path, res.status]).toEqual([method, path, 403]);
        else expect([method, path, res.status === 403 || res.status === 401]).toEqual([method, path, false]);
      }
    });

    it('lets an administrator through every route', async () => {
      for (const [method, path] of ROUTES) {
        const res = await call(method, path, admin.bearer);
        expect([method, path, res.status === 403 || res.status === 401 || res.status >= 500]).toEqual([method, path, false]);
      }
    });

    it('reports who is signed in', async () => {
      expect((await as(mod).get('/me').expect(200)).body).toMatchObject({ id: mod.id, role: 'moderator' });
      expect((await as(admin).get('/me').expect(200)).body).toMatchObject({ id: admin.id, role: 'admin' });
    });
  });

  describe('users', () => {
    it('lists and searches users', async () => {
      const all = await as(mod).get('/users?limit=50').expect(200);
      expect(all.body.items.map((u: { id: string }) => u.id)).toEqual(expect.arrayContaining([admin.id, mod.id, user.id]));
      const found = await as(mod).get(`/users?q=${user.username.toUpperCase()}`).expect(200);
      expect(found.body.items).toHaveLength(1);
      expect(found.body.items[0]).toMatchObject({ id: user.id, email: user.email, role: 'user', status: 'active' });
      expect(found.body.items[0].passwordHash).toBeUndefined();
      expect((await as(mod).get('/users?role=admin').expect(200)).body.items.map((u: { id: string }) => u.id)).toEqual([admin.id]);
      expect((await as(mod).get('/users?status=suspended').expect(200)).body.items).toEqual([]);
      await as(mod).get('/users?status=banned').expect(400);
      const detail = await as(mod).get(`/users/${user.id}`).expect(200);
      expect(detail.body).toMatchObject({ id: user.id, counts: { activities: 0, reportsAgainst: 0 }, recentActions: [] });
      await as(mod).get(`/users/${MISSING}`).expect(404);
    });

    it('suspending a user blocks sign-in and API access immediately, and is audited', async () => {
      const target = await createUser(t);
      await t.http.get('/api/v1/auth/me').set('Authorization', target.bearer).expect(200);

      await as(mod).post(`/users/${target.id}/suspend`, {}).expect(400); // a reason is required
      const res = await as(mod).post(`/users/${target.id}/suspend`, { reason: 'Repeated harassment' }).expect(200);
      expect(res.body).toMatchObject({ id: target.id, status: 'suspended', suspensionReason: 'Repeated harassment' });

      // The access token they already hold stops working, as does refresh and a fresh sign-in.
      await t.http.get('/api/v1/auth/me').set('Authorization', target.bearer).expect(401);
      await t.http.get('/api/v1/ads/next?placement=homeFeed').set('Authorization', target.bearer).expect(401);
      const refreshed = await t.http.post('/api/v1/auth/refresh').send({ refreshToken: target.refreshToken });
      expect(refreshed.status).toBeGreaterThanOrEqual(400);
      const signIn = await login(target);
      expect(signIn.status).toBe(403);
      expect(JSON.stringify(signIn.body)).toContain('account_suspended');

      const log = await audits('user.suspend', target.id);
      expect(log).toHaveLength(1);
      expect(log[0]).toMatchObject({ actorId: mod.id, targetType: 'user', metadata: { reason: 'Repeated harassment', until: null } });
      expect(log[0]!.ip).toEqual(expect.any(String));

      await as(mod).post(`/users/${target.id}/unsuspend`).expect(200);
      await as(mod).post(`/users/${target.id}/unsuspend`).expect(400);
      await login(target).expect(200);
      expect(await audits('user.unsuspend', target.id)).toHaveLength(1);
    });

    it('rejects a suspension that ends in the past', async () => {
      await as(mod).post(`/users/${user.id}/suspend`, { reason: 'Test reason', until: new Date(Date.now() - DAY).toISOString() }).expect(400);
      expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).status).toBe('ACTIVE');
    });

    it('protects staff accounts from moderators and everyone from themselves', async () => {
      await as(mod).post(`/users/${admin.id}/suspend`, { reason: 'Coup attempt' }).expect(403);
      await as(mod).post(`/users/${admin.id}/sign-out`).expect(403);
      await as(mod).post(`/users/${mod.id}/suspend`, { reason: 'Self suspend' }).expect(403);
      await as(admin).patch(`/users/${admin.id}/role`, { role: 'user' }).expect(403);
      await as(admin).del(`/users/${admin.id}`).expect(403);
      expect((await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).status).toBe('ACTIVE');
      expect(await audits('user.suspend', admin.id)).toHaveLength(0);
    });

    it('changes roles and verification (administrators only)', async () => {
      const target = await createUser(t);
      await as(admin).patch(`/users/${target.id}/role`, { role: 'owner' }).expect(400);
      expect((await as(admin).patch(`/users/${target.id}/role`, { role: 'moderator' }).expect(200)).body.role).toBe('moderator');
      // The promotion takes effect on their next request.
      await t.http.get('/api/v1/admin/reports').set('Authorization', target.bearer).expect(200);
      expect((await as(admin).patch(`/users/${target.id}/role`, { role: 'user' }).expect(200)).body.role).toBe('user');
      await t.http.get('/api/v1/admin/reports').set('Authorization', target.bearer).expect(403);
      const roleLog = await audits('user.role', target.id);
      expect(roleLog.map((l) => l.metadata)).toEqual([
        { from: 'USER', to: 'MODERATOR' },
        { from: 'MODERATOR', to: 'USER' },
      ]);

      expect((await as(admin).patch(`/users/${target.id}/verified`, { isVerified: true }).expect(200)).body.isVerified).toBe(true);
      expect(await audits('user.verify', target.id)).toHaveLength(1);
    });

    it('signs a user out of every device', async () => {
      const target = await createUser(t);
      await as(mod).post(`/users/${target.id}/sign-out`).expect(204);
      const refreshed = await t.http.post('/api/v1/auth/refresh').send({ refreshToken: target.refreshToken });
      expect(refreshed.status).toBeGreaterThanOrEqual(400);
      expect(await audits('user.sign_out', target.id)).toHaveLength(1);
      await login(target).expect(200); // not suspended: they can sign in again
    });

    it('deletes an account (soft), and purges one completely', async () => {
      const soft = await createUser(t);
      expect((await as(admin).del(`/users/${soft.id}`).expect(200)).body).toEqual({ purged: false });
      const row = await prisma.user.findUniqueOrThrow({ where: { id: soft.id } });
      expect(row.status).toBe('DELETED');
      expect(row.deletedAt).not.toBeNull();
      await t.http.get('/api/v1/auth/me').set('Authorization', soft.bearer).expect(401);
      expect((await login(soft)).status).toBeGreaterThanOrEqual(400);
      expect(await audits('user.delete', soft.id)).toHaveLength(1);

      const hard = await createUser(t);
      await prisma.post.create({ data: { authorId: hard.id, kind: 'PHOTO', caption: 'gone soon' } });
      expect((await as(admin).del(`/users/${hard.id}?purge=true`).expect(200)).body).toEqual({ purged: true });
      expect(await prisma.user.findUnique({ where: { id: hard.id } })).toBeNull();
      expect(await prisma.post.count({ where: { authorId: hard.id } })).toBe(0);
      // The audit entry outlives the account it describes.
      expect(await audits('user.purge', hard.id)).toHaveLength(1);
      await as(admin).del(`/users/${MISSING}`).expect(404);
    });
  });

  describe('content moderation', () => {
    it('removes and restores a post, keeping the author post count right', async () => {
      const author = await createUser(t);
      const post = await prisma.post.create({ data: { authorId: author.id, kind: 'PHOTO', caption: 'Totally legit crypto giveaway' } });
      await prisma.user.update({ where: { id: author.id }, data: { postCount: 1 } });

      const listed = await as(mod).get('/content/posts?q=CRYPTO').expect(200);
      expect(listed.body.items).toHaveLength(1);
      expect(listed.body.items[0]).toMatchObject({ id: post.id, kind: 'post', removed: false, owner: { id: author.id } });

      await as(mod).post(`/content/posts/${post.id}/remove`, { reason: '' }).expect(400);
      expect((await as(mod).post(`/content/posts/${post.id}/remove`, { reason: 'Scam' }).expect(200)).body).toEqual({ id: post.id, removed: true });
      const removed = await prisma.post.findUniqueOrThrow({ where: { id: post.id } });
      expect(removed.removedAt).not.toBeNull();
      expect(removed.removedReason).toBe('Scam');
      expect(removed.deletedAt).toBeNull(); // kept for appeals
      expect((await prisma.user.findUniqueOrThrow({ where: { id: author.id } })).postCount).toBe(0);
      await as(mod).post(`/content/posts/${post.id}/remove`, { reason: 'Scam again' }).expect(400);

      expect((await as(mod).get('/content/posts?removed=true').expect(200)).body.items.map((i: { id: string }) => i.id)).toContain(post.id);
      expect((await as(mod).get('/content/posts?removed=false').expect(200)).body.items.map((i: { id: string }) => i.id)).not.toContain(post.id);

      await as(mod).post(`/content/posts/${post.id}/restore`).expect(200);
      expect((await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).removedAt).toBeNull();
      expect((await prisma.user.findUniqueOrThrow({ where: { id: author.id } })).postCount).toBe(1);
      await as(mod).post(`/content/posts/${post.id}/restore`).expect(400);

      expect((await audits('post.remove', post.id)).map((l) => [l.actorId, l.metadata])).toEqual([[mod.id, { reason: 'Scam' }]]);
      expect(await audits('post.restore', post.id)).toHaveLength(1);
    });

    it('removes comments, stories, groups and communities', async () => {
      const author = await createUser(t);
      const post = await prisma.post.create({ data: { authorId: author.id, kind: 'PHOTO', caption: 'host', commentCount: 1 } });
      const comment = await prisma.comment.create({ data: { postId: post.id, authorId: author.id, text: 'abuse' } });
      const community = await prisma.community.create({ data: { slug: `bad-${Date.now()}`, name: 'Bad community', ownerId: author.id } });
      const group = await prisma.group.create({
        data: { organiserId: author.id, name: 'Street race', activityType: 'CAR', startName: 'A', startLat: 13, startLng: 80, destinationName: 'B', destinationLat: 13.1, destinationLng: 80.1, scheduledAt: new Date(Date.now() + DAY), inviteCode: `r${Date.now()}` },
      });
      await prisma.groupMember.create({ data: { groupId: group.id, userId: author.id, role: 'ORGANISER', status: 'JOINED', sharingLocation: true } as never });

      await as(mod).post(`/content/comments/${comment.id}/remove`, { reason: 'Abusive' }).expect(200);
      expect((await prisma.comment.findUniqueOrThrow({ where: { id: comment.id } })).removedAt).not.toBeNull();
      expect((await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).commentCount).toBe(0);

      await as(mod).post(`/content/communities/${community.id}/remove`, { reason: 'Hate group' }).expect(200);
      expect((await prisma.community.findUniqueOrThrow({ where: { id: community.id } })).removedAt).not.toBeNull();

      await as(mod).post(`/content/groups/${group.id}/remove`, { reason: 'Illegal racing' }).expect(200);
      expect((await prisma.group.findUniqueOrThrow({ where: { id: group.id } })).removedAt).not.toBeNull();
      // Live location sharing into a removed group stops.
      expect(await prisma.groupMember.count({ where: { groupId: group.id, sharingLocation: true } })).toBe(0);

      for (const kind of ['comments', 'stories', 'groups', 'communities']) {
        await as(mod).get(`/content/${kind}`).expect(200);
        await as(mod).post(`/content/${kind}/${MISSING}/remove`, { reason: 'Nothing there' }).expect(404);
      }
      await as(mod).get('/content/messages').expect(400); // private messages are not browsable by staff
      expect(await audits('comment.remove', comment.id)).toHaveLength(1);
      expect(await audits('group.remove', group.id)).toHaveLength(1);
      expect(await audits('community.remove', community.id)).toHaveLength(1);
    });
  });

  describe('reports queue', () => {
    it('reviews, actions (removing the content) and dismisses reports', async () => {
      const author = await createUser(t);
      const reporter = await createUser(t);
      const reporter2 = await createUser(t);
      const post = await prisma.post.create({ data: { authorId: author.id, kind: 'PHOTO', caption: 'Hateful caption' } });
      const file = (who: TestUser, body: object) => t.http.post('/api/v1/reports').set('Authorization', who.bearer).send(body).expect(201);
      const r1 = (await file(reporter, { targetType: 'post', targetId: post.id, reason: 'hate', details: 'see caption' })).body.id as string;
      const r2 = (await file(reporter2, { targetType: 'post', targetId: post.id, reason: 'hate' })).body.id as string;
      const r3 = (await file(reporter, { targetType: 'user', targetId: author.id, reason: 'spam' })).body.id as string;

      const queue = await as(mod).get('/reports?status=open').expect(200);
      expect(queue.body.items.map((r: { id: string }) => r.id)).toEqual(expect.arrayContaining([r1, r2, r3]));
      expect((await as(mod).get('/reports?status=open&targetType=user').expect(200)).body.items.map((r: { id: string }) => r.id)).toEqual([r3]);

      const detail = await as(mod).get(`/reports/${r1}`).expect(200);
      expect(detail.body).toMatchObject({
        id: r1,
        status: 'open',
        reason: 'hate',
        details: 'see caption',
        reporter: { id: reporter.id },
        target: { exists: true, text: 'Hateful caption', removed: false, owner: { id: author.id } },
        otherReportsOnTarget: 1,
        canRemoveContent: true,
      });

      expect((await as(mod).post(`/reports/${r1}/review`).expect(200)).body.status).toBe('reviewing');
      await as(mod).post(`/reports/${r1}/review`).expect(400);
      await as(mod).post(`/reports/${r1}/action`, {}).expect(400);

      const done = await as(mod).post(`/reports/${r1}/action`, { resolution: 'Removed for hate speech', removeContent: true }).expect(200);
      expect(done.body).toMatchObject({ status: 'actioned', resolution: 'Removed for hate speech', contentRemoved: true, resolvedBy: { id: mod.id } });
      expect((await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).removedAt).not.toBeNull();
      // The second report about the same post is settled by the same decision.
      expect((await prisma.report.findUniqueOrThrow({ where: { id: r2 } })).status).toBe('ACTIONED');
      await as(mod).post(`/reports/${r1}/action`, { resolution: 'Twice' }).expect(400);
      await as(mod).post(`/reports/${r1}/dismiss`, { resolution: 'Too late' }).expect(400);

      // A reported account cannot be "removed" from the report: it has to be suspended.
      await as(mod).post(`/reports/${r3}/action`, { resolution: 'Remove them', removeContent: true }).expect(400);
      expect((await as(mod).post(`/reports/${r3}/dismiss`, { resolution: 'Not spam' }).expect(200)).body.status).toBe('dismissed');

      // The reporter sees the outcome.
      const mine = await t.http.get('/api/v1/reports/mine').set('Authorization', reporter.bearer).expect(200);
      expect(mine.body.items.map((r: { id: string; status: string }) => [r.id, r.status]).sort()).toEqual([[r1, 'actioned'], [r3, 'dismissed']].sort());

      expect(await audits('report.review', r1)).toHaveLength(1);
      expect((await audits('report.action', r1))[0]).toMatchObject({ actorId: mod.id, metadata: { resolution: 'Removed for hate speech', contentRemoved: true } });
      expect((await audits('post.remove', post.id))[0]).toMatchObject({ metadata: { reportId: r1 } });
      expect(await audits('report.dismiss', r3)).toHaveLength(1);
      await as(mod).get(`/reports/${MISSING}`).expect(404);
    });

    it('never shows staff the body of a reported private message', async () => {
      const a = await createUser(t);
      const b = await createUser(t);
      const conversation = await prisma.conversation.create({ data: { kind: 'DIRECT', members: { create: [{ userId: a.id }, { userId: b.id }] } } as never });
      const message = await prisma.message.create({ data: { conversationId: conversation.id, senderId: b.id, text: 'SECRET-BODY-123' } });
      const id = (await t.http.post('/api/v1/reports').set('Authorization', a.bearer).send({ targetType: 'message', targetId: message.id, reason: 'harassment' }).expect(201)).body.id;
      const detail = await as(mod).get(`/reports/${id}`).expect(200);
      expect(detail.body.target).toMatchObject({ exists: true, owner: { id: b.id } });
      expect(detail.body.canRemoveContent).toBe(false);
      expect(JSON.stringify(detail.body)).not.toContain('SECRET-BODY-123');
    });
  });

  describe('sponsors, campaigns, ads and sponsored events', () => {
    let sponsorId: string;
    let campaignId: string;
    let adId: string;
    let eventId: string;
    const starts = new Date(Date.now() - DAY).toISOString();
    const ends = new Date(Date.now() + 7 * DAY).toISOString();

    it('manages sponsors', async () => {
      await as(admin).post('/sponsors', { name: '' }).expect(400);
      await as(admin).post('/sponsors', { name: 'X', website: 'javascript:alert(1)' }).expect(400);
      const created = await as(admin).post('/sponsors', { name: 'Trailhead Gear', website: 'https://example.com', contactEmail: 'ads@example.com' }).expect(201);
      sponsorId = created.body.id;
      expect(created.body).toMatchObject({ name: 'Trailhead Gear', status: 'active', campaignCount: 0 });
      expect((await as(admin).patch(`/sponsors/${sponsorId}`, { notes: 'Net 30', status: 'paused' }).expect(200)).body).toMatchObject({ notes: 'Net 30', status: 'paused' });
      await as(admin).patch(`/sponsors/${sponsorId}`, { status: 'active' }).expect(200);
      expect((await as(admin).get('/sponsors').expect(200)).body.items.map((s: { id: string }) => s.id)).toContain(sponsorId);
      expect((await audits('sponsor.create', sponsorId))[0]).toMatchObject({ actorId: admin.id });
      expect(await audits('sponsor.update', sponsorId)).toHaveLength(2);

      const spare = (await as(admin).post('/sponsors', { name: 'Never ran' }).expect(201)).body.id;
      expect((await as(admin).del(`/sponsors/${spare}`).expect(200)).body).toEqual({ deleted: true, archived: false });
      expect(await audits('sponsor.delete', spare)).toHaveLength(1);
    });

    it('manages campaigns and enforces status transitions', async () => {
      const base = { sponsorId, type: 'advertising', name: 'Monsoon launch', startsAt: starts, endsAt: ends };
      await as(admin).post('/campaigns', { ...base, endsAt: starts }).expect(400);
      await as(admin).post('/campaigns', { ...base, type: 'subscription' }).expect(400);
      await as(admin).post('/campaigns', { ...base, sponsorId: MISSING }).expect(404);
      const created = await as(admin).post('/campaigns', { ...base, targeting: { activityTypes: ['cycling'] }, impressionCap: 1000 }).expect(201);
      campaignId = created.body.id;
      expect(created.body).toMatchObject({ status: 'draft', type: 'advertising', targeting: { activityTypes: ['cycling'] }, impressionCap: 1000, allowedStatuses: ['scheduled', 'active'] });
      expect((await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).targeting).toEqual({ activityTypes: ['CYCLING'] });

      const bad = await as(admin).post(`/campaigns/${campaignId}/status`, { status: 'ended' }).expect(409);
      expect(bad.body).toMatchObject({ code: 'invalid_transition', allowed: ['scheduled', 'active'] });
      await as(admin).post(`/campaigns/${campaignId}/status`, { status: 'paused' }).expect(409);
      await as(admin).post(`/campaigns/${campaignId}/status`, { status: 'cancelled' }).expect(400);
      expect((await as(admin).post(`/campaigns/${campaignId}/status`, { status: 'scheduled' }).expect(200)).body.status).toBe('scheduled');
      expect((await as(admin).post(`/campaigns/${campaignId}/status`, { status: 'active' }).expect(200)).body.status).toBe('active');
      await as(admin).post(`/campaigns/${campaignId}/status`, { status: 'draft' }).expect(409);
      expect((await as(admin).post(`/campaigns/${campaignId}/status`, { status: 'paused' }).expect(200)).body.status).toBe('paused');
      expect((await as(admin).post(`/campaigns/${campaignId}/status`, { status: 'active' }).expect(200)).body.status).toBe('active');
      expect((await audits('campaign.status', campaignId)).map((l) => l.metadata)).toEqual([
        { from: 'DRAFT', to: 'SCHEDULED' },
        { from: 'SCHEDULED', to: 'ACTIVE' },
        { from: 'ACTIVE', to: 'PAUSED' },
        { from: 'PAUSED', to: 'ACTIVE' },
      ]);

      expect((await as(admin).patch(`/campaigns/${campaignId}`, { name: 'Monsoon launch v2', impressionCap: null }).expect(200)).body).toMatchObject({ name: 'Monsoon launch v2', impressionCap: null, targeting: { activityTypes: ['cycling'] } });
      await as(admin).patch(`/campaigns/${campaignId}`, { endsAt: new Date(Date.now() - 30 * DAY).toISOString() }).expect(400);
      await as(admin).del(`/campaigns/${campaignId}`).expect(409); // only drafts can be deleted

      // An ended campaign is final.
      const old = (await as(admin).post('/campaigns', { ...base, name: 'Old' }).expect(201)).body.id;
      await as(admin).post(`/campaigns/${old}/status`, { status: 'active' }).expect(200);
      await as(admin).post(`/campaigns/${old}/status`, { status: 'ended' }).expect(200);
      await as(admin).post(`/campaigns/${old}/status`, { status: 'active' }).expect(409);
      await as(admin).patch(`/campaigns/${old}`, { name: 'Rewrite history' }).expect(409);
      await as(admin).post('/ads', { campaignId: old, placement: 'homeFeed', headline: 'Late', ctaUrl: 'https://example.com' }).expect(409);

      const draft = (await as(admin).post('/campaigns', { ...base, name: 'Scrapped' }).expect(201)).body.id;
      await as(admin).del(`/campaigns/${draft}`).expect(204);
      expect(await audits('campaign.delete', draft)).toHaveLength(1);

      // A sponsor that has campaigns is archived, not erased.
      expect((await as(admin).del(`/sponsors/${sponsorId}`).expect(200)).body).toEqual({ deleted: false, archived: true });
      await as(admin).post('/campaigns', { ...base, name: 'After archive' }).expect(400);
      await as(admin).patch(`/sponsors/${sponsorId}`, { status: 'active' }).expect(200);
    });

    it('creates ads as drafts that reach users only after approval', async () => {
      const feed = () => t.http.get('/api/v1/ads/next?placement=homeFeed&count=3').set('Authorization', user.bearer).expect(200);
      await prisma.user.update({ where: { id: user.id }, data: { interests: ['CYCLING'] } });
      const base = { campaignId, placement: 'homeFeed', headline: 'Panniers that last', body: 'Waterproof.', ctaUrl: 'https://example.com/panniers' };
      await as(admin).post('/ads', { ...base, placement: 'trackingScreen' }).expect(400);
      await as(admin).post('/ads', { ...base, placement: 'map' }).expect(400);
      await as(admin).post('/ads', { ...base, ctaUrl: 'ftp://example.com' }).expect(400);
      await as(admin).post('/ads', { ...base, mediaId: MISSING }).expect(400);
      const created = await as(admin).post('/ads', base).expect(201);
      adId = created.body.id;
      expect(created.body).toMatchObject({ status: 'draft', placement: 'homeFeed', ctaLabel: 'Learn more', weight: 1, impressions: 0, clicks: 0, sponsor: { name: 'Trailhead Gear' } });
      expect((await feed()).body.items).toEqual([]);

      await as(admin).post(`/ads/${adId}/pause`).expect(409); // not active yet
      expect((await as(admin).post(`/ads/${adId}/approve`).expect(200)).body.status).toBe('active');
      const served = (await feed()).body.items;
      expect(served).toHaveLength(1);
      expect(served[0]).toMatchObject({ id: adId, sponsored: true, label: 'Sponsored' });

      expect((await as(admin).post(`/ads/${adId}/pause`).expect(200)).body.status).toBe('paused');
      expect((await feed()).body.items).toEqual([]);
      expect((await as(admin).post(`/ads/${adId}/reject`).expect(200)).body.status).toBe('rejected');
      expect((await feed()).body.items).toEqual([]);
      await as(admin).post(`/ads/${adId}/approve`).expect(200);

      // A partial update changes only what was sent.
      expect((await as(admin).patch(`/ads/${adId}`, { headline: 'Panniers that really last', weight: 5 }).expect(200)).body).toMatchObject({ headline: 'Panniers that really last', weight: 5, body: 'Waterproof.', ctaLabel: 'Learn more', placement: 'homeFeed' });
      expect((await as(admin).get(`/ads?campaignId=${campaignId}&status=active`).expect(200)).body.items.map((a: { id: string }) => a.id)).toEqual([adId]);
      for (const action of ['ad.create', 'ad.pause', 'ad.reject', 'ad.update']) expect(await audits(action, adId)).toHaveLength(1);
      expect(await audits('ad.approve', adId)).toHaveLength(2);

      const spare = (await as(admin).post('/ads', { ...base, headline: 'Unused' }).expect(201)).body.id;
      await as(admin).del(`/ads/${spare}`).expect(204);
    });

    it('reports delivery as aggregates', async () => {
      const other = await createUser(t);
      await t.http.post(`/api/v1/ads/${adId}/impression`).set('Authorization', user.bearer).expect(200);
      await t.http.post(`/api/v1/ads/${adId}/impression`).set('Authorization', other.bearer).expect(200);
      await t.http.post(`/api/v1/ads/${adId}/click`).set('Authorization', user.bearer).expect(200);

      const today = new Date().toISOString().slice(0, 10);
      const adReport = await as(admin).get(`/reporting/ads/${adId}`).expect(200);
      expect(adReport.body.totals).toEqual({ impressions: 2, clicks: 1, ctr: 50 });
      expect(adReport.body.daily).toEqual([{ day: today, impressions: 2, clicks: 1, ctr: 50 }]);

      const report = await as(admin).get(`/reporting/campaigns/${campaignId}`).expect(200);
      expect(report.body.totals).toMatchObject({ impressions: 2, clicks: 1, ctr: 50, impressionCap: null, capUsedPct: null });
      expect(report.body.daily).toEqual([{ day: today, impressions: 2, clicks: 1, ctr: 50 }]);
      expect(report.body.ads.map((a: { id: string }) => a.id)).toEqual([adId]);
      // Sponsors get totals, never the people behind them.
      const text = JSON.stringify(report.body) + JSON.stringify(adReport.body);
      expect(text).not.toContain(user.id);
      expect(text).not.toContain(other.id);

      await as(admin).del(`/ads/${adId}`).expect(409); // shown ads are kept for reporting
    });

    it('manages sponsored events and reports participation', async () => {
      const base = { campaignId, kind: 'challenge', title: 'Monsoon 100', description: 'Ride 100 km', startsAt: starts, endsAt: ends, goalType: 'distanceKm', goalValue: 100, activityType: 'cycling' };
      await as(admin).post('/sponsored-events', { ...base, goalValue: undefined }).expect(400);
      await as(admin).post('/sponsored-events', { ...base, kind: 'livestream' }).expect(400);
      await as(admin).post('/sponsored-events', { ...base, lat: 123 }).expect(400);
      const created = await as(admin).post('/sponsored-events', base).expect(201);
      eventId = created.body.id;
      expect(created.body).toMatchObject({ published: false, kind: 'challenge', goalType: 'distanceKm', goalValue: 100, activityType: 'cycling', participantCount: 0 });

      await t.http.get(`/api/v1/sponsored-events/${eventId}`).expect(404); // unpublished
      expect((await as(admin).post(`/sponsored-events/${eventId}/publish`).expect(200)).body.published).toBe(true);
      expect((await t.http.get(`/api/v1/sponsored-events/${eventId}`).expect(200)).body).toMatchObject({ sponsored: true, label: 'Sponsored', title: 'Monsoon 100' });

      await as(admin).patch(`/sponsored-events/${eventId}`, { goalType: 'activityCount', goalValue: null }).expect(400);
      expect((await as(admin).patch(`/sponsored-events/${eventId}`, { title: 'Monsoon 50', goalValue: 50 }).expect(200)).body).toMatchObject({ title: 'Monsoon 50', goalValue: 50, goalType: 'distanceKm', description: 'Ride 100 km', activityType: 'cycling' });

      const rider = await createUser(t);
      await t.http.post(`/api/v1/sponsored-events/${eventId}/join`).set('Authorization', rider.bearer).expect(200);
      await t.http.post(`/api/v1/sponsored-events/${eventId}/join`).set('Authorization', user.bearer).expect(200);
      await prisma.activity.create({ data: { userId: rider.id, type: 'CYCLING', status: 'COMPLETED', startedAt: new Date(Date.now() - 7_200_000), endedAt: new Date(Date.now() - 3_600_000), distanceM: 60_000, movingSec: 3600 } });
      const { SponsoredEventsService } = await import('../src/modules/ads/sponsored-events.service.js');
      await t.get<InstanceType<typeof SponsoredEventsService>>(SponsoredEventsService).recompute(rider.id, eventId);

      const report = await as(admin).get(`/reporting/events/${eventId}`).expect(200);
      expect(report.body.totals).toEqual({ participants: 2, completed: 1, completionRatePct: 50, totalProgress: 60, averageProgress: 30 });
      expect(report.body.joinsByDay).toEqual([{ day: new Date().toISOString().slice(0, 10), joins: 2 }]);
      expect(JSON.stringify(report.body)).not.toContain(rider.id);
      expect((await as(admin).get(`/reporting/campaigns/${campaignId}`).expect(200)).body.totals).toMatchObject({ eventParticipants: 2, eventCompletions: 1 });

      await as(admin).del(`/sponsored-events/${eventId}`).expect(409); // people have joined
      expect((await as(admin).post(`/sponsored-events/${eventId}/unpublish`).expect(200)).body.published).toBe(false);
      await t.http.get(`/api/v1/sponsored-events/${eventId}`).expect(404);
      for (const action of ['sponsored_event.create', 'sponsored_event.publish', 'sponsored_event.update', 'sponsored_event.unpublish']) expect(await audits(action, eventId)).toHaveLength(1);

      const spare = (await as(admin).post('/sponsored-events', { ...base, title: 'Scrapped', goalType: 'none', goalValue: undefined }).expect(201)).body.id;
      await as(admin).del(`/sponsored-events/${spare}`).expect(204);
      expect(await audits('sponsored_event.delete', spare)).toHaveLength(1);
    });
  });

  describe('insights', () => {
    it('returns platform analytics without personal data', async () => {
      const res = await as(mod).get('/analytics/overview?days=7').expect(200);
      expect(res.body.days).toBe(7);
      expect(res.body.users.total).toBe(await prisma.user.count({ where: { status: { not: 'DELETED' } } }));
      expect(res.body.users.new).toBeGreaterThanOrEqual(3);
      expect(res.body.ads).toMatchObject({ impressions: 2, clicks: 1, ctr: 50 });
      expect(res.body.series.signups).toHaveLength(8);
      expect(res.body.series.signups.at(-1)).toMatchObject({ day: new Date().toISOString().slice(0, 10) });
      expect(res.body.series.signups.reduce((n: number, d: { count: number }) => n + d.count, 0)).toBe(res.body.users.new);
      expect(res.body.activitiesByType).toEqual([{ type: 'cycling', count: 1 }]);
      expect(JSON.stringify(res.body)).not.toMatch(/@example\.com|latitude|polyline/);
      await as(mod).get('/analytics/overview?days=0').expect(400);
      await as(mod).get('/analytics/overview?days=9999').expect(400);
    });

    it('reports system health without exposing credentials', async () => {
      const res = await as(mod).get('/system/health').expect(200);
      expect(res.body).toMatchObject({ status: 'ok', environment: 'test', database: { status: 'up' }, redis: { status: 'up' }, storage: { status: 'up' } });
      expect(res.body.maps).toMatchObject({ enabled: expect.any(Boolean), today: expect.any(Number), cap: expect.any(Number) });
      for (const value of Object.values(res.body.integrations)) expect(typeof value).toBe('boolean');
      expect(JSON.stringify(res.body)).not.toMatch(/secret|password|AKIA|-----BEGIN/i);
    });

    it('lists the audit log, filterable, newest first', async () => {
      const total = await prisma.auditLog.count();
      expect(total).toBeGreaterThan(30);
      const first = await as(admin).get('/audit-logs?limit=10').expect(200);
      expect(first.body.items).toHaveLength(10);
      expect(first.body.nextCursor).toEqual(expect.any(String));
      const times = first.body.items.map((i: { createdAt: string }) => i.createdAt);
      expect([...times].sort().reverse()).toEqual(times);
      expect(first.body.items[0]).toMatchObject({ action: expect.any(String), actor: { id: expect.any(String) } });

      const byMod = await as(admin).get(`/audit-logs?actorId=${mod.id}&limit=50`).expect(200);
      expect(byMod.body.items.length).toBeGreaterThan(5);
      expect(byMod.body.items.every((i: { actor: { id: string } }) => i.actor.id === mod.id)).toBe(true);
      const campaigns = await as(admin).get('/audit-logs?action=campaign.&limit=50').expect(200);
      expect(campaigns.body.items.length).toBeGreaterThan(5);
      expect(campaigns.body.items.every((i: { action: string }) => i.action.startsWith('campaign.'))).toBe(true);

      // Reading never writes: the log only grows on mutations.
      expect(await prisma.auditLog.count()).toBe(total);
    });
  });
});
