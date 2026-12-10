import type { AddressInfo, Server } from 'node:net';
import { io, type Socket } from 'socket.io-client';
// Types only: importing app code here would read the environment before the test database exists.
import type { PrismaService } from '../src/common/prisma/prisma.service.js';
import type { LiveStreamService } from '../src/modules/live/live-stream.service.js';
import type { CreatorsService } from '../src/modules/monetisation/creators.service.js';
import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Live streaming', () => {
  let t: TestApp;
  let url: string;
  let prisma: PrismaService;
  let stream: LiveStreamService;
  let creators: CreatorsService;
  let host: TestUser, founder: TestUser, viewer: TestUser, viewer2: TestUser, blocked: TestUser, plain: TestUser, admin: TestUser, moderator: TestUser;
  let sessionId: string;
  const sockets: Socket[] = [];
  let sHost: Socket, sViewer: Socket, sViewer2: Socket;

  const api = (u: TestUser) => ({
    get: (p: string) => t.http.get(`/api/v1${p}`).set('Authorization', u.bearer),
    post: (p: string, body: unknown = {}) => t.http.post(`/api/v1${p}`).set('Authorization', u.bearer).send(body as object),
    patch: (p: string, body: unknown) => t.http.patch(`/api/v1${p}`).set('Authorization', u.bearer).send(body as object),
  });
  const connect = (token: string | undefined) =>
    new Promise<Socket>((resolve, reject) => {
      const s = io(`${url}/rt`, { auth: token ? { token } : {}, transports: ['websocket'], forceNew: true, reconnection: false });
      sockets.push(s);
      s.once('ready', () => resolve(s));
      s.once('connect_error', (err) => reject(err));
    });
  const call = (s: Socket, event: string, payload: unknown): Promise<any> => s.timeout(8000).emitWithAck(event, payload);
  const next = (s: Socket, event: string, match: (p: any) => boolean = () => true, ms = 5000) =>
    new Promise<any>((resolve, reject) => {
      const timer = setTimeout(() => {
        s.off(event, on);
        reject(new Error(`timed out waiting for ${event}`));
      }, ms);
      const on = (p: any) => {
        if (!match(p)) return;
        clearTimeout(timer);
        s.off(event, on);
        resolve(p);
      };
      s.on(event, on);
    });
  const during = async (s: Socket, event: string, work: () => Promise<unknown>) => {
    const got: any[] = [];
    const on = (p: any) => got.push(p);
    s.on(event, on);
    await work();
    await sleep(300);
    s.off(event, on);
    return got;
  };
  const session = (id = sessionId) => prisma.liveSession.findUniqueOrThrow({ where: { id } });
  const goLive = async (u: TestUser, body: Record<string, unknown> = {}) => {
    const created = await api(u).post('/live/sessions', { title: 'Evening ride Q&A', ...body }).expect(201);
    await api(u).post(`/live/sessions/${created.body.id}/start`).expect(200);
    return created.body.id as string;
  };

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    url = `http://127.0.0.1:${((t.app.getHttpServer() as unknown as Server).address() as AddressInfo).port}`;
    prisma = t.get((await import('../src/common/prisma/prisma.service.js')).PrismaService);
    stream = t.get((await import('../src/modules/live/live-stream.service.js')).LiveStreamService);
    creators = t.get((await import('../src/modules/monetisation/creators.service.js')).CreatorsService);
    stream.commentIntervalMs = 0;

    [host, founder, viewer, viewer2, blocked, plain, admin, moderator] = await Promise.all(Array.from({ length: 8 }, () => createUser(t)));
    await prisma.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } });
    await prisma.user.update({ where: { id: moderator.id }, data: { role: 'MODERATOR' } });
    await creators.approve(host.id, null);
    // The founder is approved while the founding window is open.
    const founding = await prisma.commissionProgramme.findUniqueOrThrow({ where: { key: 'founding' } });
    await prisma.commissionProgramme.update({ where: { id: founding.id }, data: { opensAt: new Date(Date.now() - 86_400_000), closesAt: new Date(Date.now() + 86_400_000) } });
    await creators.approve(founder.id, null);
    await prisma.commissionProgramme.update({ where: { id: founding.id }, data: { closesAt: new Date(Date.now() - 1000) } });
    await api(host).post(`/users/${blocked.id}/block`).expect(200);

    [sHost, sViewer, sViewer2] = await Promise.all([connect(host.accessToken), connect(viewer.accessToken), connect(viewer2.accessToken)]);
  });

  afterAll(async () => {
    for (const s of sockets) s.disconnect();
    await t.close();
  });

  describe('eligibility and lifecycle', () => {
    it('only approved creators can go live', async () => {
      expect((await api(plain).get('/live/eligibility').expect(200)).body.canGoLive).toBe(false);
      await api(plain).post('/live/sessions', { title: 'Nope' }).expect(403);
      const ok = await api(host).get('/live/eligibility').expect(200);
      expect(ok.body).toMatchObject({ canGoLive: true, video: { available: false, provider: 'none' } });
      await t.http.post('/api/v1/live/sessions').send({ title: 'x' }).expect(401);
      await api(host).post('/live/sessions', { title: '' }).expect(400);
    });

    it('creates a session, says plainly that no video is carried, and allows one open session per host', async () => {
      const created = await api(host).post('/live/sessions', { title: 'Evening ride Q&A', description: 'Ask me anything', category: 'motorcycle', recordingConsent: true }).expect(201);
      sessionId = created.body.id;
      expect(created.body).toMatchObject({ status: 'created', isLive: false, category: 'motorcycle', video: { available: false, provider: 'none' }, recording: { consented: true, active: false } });
      await api(host).post('/live/sessions', { title: 'Second' }).expect(409);
      // Not discoverable or viewable before it starts.
      await api(viewer).get(`/live/sessions/${sessionId}`).expect(404);
      expect((await api(viewer).get('/live/sessions').expect(200)).body.items).toHaveLength(0);
      expect((await call(sViewer, 'live:join', { sessionId })).error).toBe('not_found');
      // Only the host can start it.
      await api(viewer).post(`/live/sessions/${sessionId}/start`).expect(403);
      const live = await api(host).post(`/live/sessions/${sessionId}/start`).expect(200);
      expect(live.body).toMatchObject({ status: 'live', isLive: true });
      expect(live.body.startedAt).toBeTruthy();
    });

    it('is discoverable, shows on the host profile lookup, and hides from blocked users', async () => {
      const list = await api(viewer).get('/live/sessions').expect(200);
      expect(list.body.items.map((s: any) => s.id)).toEqual([sessionId]);
      expect(list.body.items[0]).toMatchObject({ locked: false, host: { id: host.id } });
      expect((await api(viewer).get('/live/sessions?category=running').expect(200)).body.items).toHaveLength(0);
      expect((await api(viewer).get(`/live/users/${host.id}/active`).expect(200)).body.session.id).toBe(sessionId);
      expect((await api(viewer).get(`/live/users/${viewer2.id}/active`).expect(200)).body.session).toBeNull();
      expect((await stream.activeSessionIdsFor([host.id, viewer.id])).get(host.id)).toBe(sessionId);

      expect((await api(blocked).get('/live/sessions').expect(200)).body.items).toHaveLength(0);
      await api(blocked).get(`/live/sessions/${sessionId}`).expect(404);
      expect((await api(blocked).get(`/live/users/${host.id}/active`).expect(200)).body.session).toBeNull();
      const sBlocked = await connect(blocked.accessToken);
      expect((await call(sBlocked, 'live:join', { sessionId })).error).toBe('not_found');
      expect((await call(sBlocked, 'live:comment', { sessionId, text: 'hi' })).ok).toBe(false);
    });

    it('video access reports that no provider is configured', async () => {
      const a = await api(viewer).get(`/live/sessions/${sessionId}/access`).expect(200);
      expect(a.body).toMatchObject({ available: false, role: 'viewer', provider: 'none' });
      expect(a.body.connection).toBeUndefined();
      expect((await api(host).get(`/live/sessions/${sessionId}/access`).expect(200)).body.role).toBe('host');
    });
  });

  describe('realtime room', () => {
    it('counts viewers as they join and leave; the host is not a viewer', async () => {
      expect(await call(sHost, 'live:join', { sessionId })).toMatchObject({ ok: true, role: 'host' });
      const seen = next(sHost, 'live:viewers', (p) => p.viewerCount === 1);
      const joined = await call(sViewer, 'live:join', { sessionId });
      expect(joined).toMatchObject({ ok: true, role: 'viewer', muted: false, session: { id: sessionId, viewerCount: 1 } });
      await seen;
      // Joining twice on the same socket, or with a second device, is still one viewer.
      await call(sViewer, 'live:join', { sessionId });
      const second = await connect(viewer.accessToken);
      await call(second, 'live:join', { sessionId });
      expect((await session()).viewerCount).toBe(1);

      const two = next(sHost, 'live:viewers', (p) => p.viewerCount === 2);
      await call(sViewer2, 'live:join', { sessionId });
      await two;
      let s = await session();
      expect(s).toMatchObject({ viewerCount: 2, peakViewers: 2, totalViewers: 2 });

      // One of two devices leaving keeps the viewer; a dropped socket is cleaned up.
      second.disconnect();
      await sleep(300);
      expect((await session()).viewerCount).toBe(2);
      const one = next(sHost, 'live:viewers', (p) => p.viewerCount === 1);
      await call(sViewer2, 'live:leave', { sessionId });
      await one;
      s = await session();
      expect(s).toMatchObject({ viewerCount: 1, peakViewers: 2, totalViewers: 2 });
      await call(sViewer2, 'live:join', { sessionId });
      expect((await session()).totalViewers).toBe(2); // a returning viewer is not counted twice

      const viewers = await api(host).get(`/live/sessions/${sessionId}/viewers`).expect(200);
      expect(viewers.body.items.map((v: any) => v.user.id).sort()).toEqual([viewer.id, viewer2.id].sort());
      await api(viewer).get(`/live/sessions/${sessionId}/viewers`).expect(403);
    });

    it('delivers comments to everyone, stores them, and enforces limits', async () => {
      const atHost = next(sHost, 'live:comment', (c) => c.text === 'Hello from the road');
      const atOther = next(sViewer2, 'live:comment', (c) => c.text === 'Hello from the road');
      const sent = await call(sViewer, 'live:comment', { sessionId, text: '  Hello from the road  ' });
      expect(sent).toMatchObject({ ok: true, comment: { kind: 'comment', text: 'Hello from the road', isHost: false, user: { id: viewer.id } } });
      expect((await atHost).id).toBe(sent.comment.id);
      await atOther;

      const reply = await call(sHost, 'live:comment', { sessionId, text: 'Welcome!', replyToId: sent.comment.id });
      expect(reply.comment).toMatchObject({ isHost: true, replyToId: sent.comment.id });

      expect((await call(sViewer, 'live:comment', { sessionId, text: 'x'.repeat(301) })).error).toBe('invalid_payload');
      expect((await call(sViewer, 'live:comment', { sessionId, text: '   ' })).error).toBe('invalid_payload');
      // Someone who never joined cannot comment.
      const sPlain = await connect(plain.accessToken);
      expect((await call(sPlain, 'live:comment', { sessionId, text: 'drive-by' })).error).toBe('not_joined');
      expect((await call(sPlain, 'live:like', { sessionId })).error).toBe('not_joined');

      stream.commentIntervalMs = 5_000;
      expect((await call(sViewer, 'live:comment', { sessionId, text: 'one' })).ok).toBe(true);
      expect((await call(sViewer, 'live:comment', { sessionId, text: 'two' })).error).toBe('rate_limited');
      stream.commentIntervalMs = 0;

      const list = await api(viewer2).get(`/live/sessions/${sessionId}/comments?limit=2`).expect(200);
      expect(list.body.items).toHaveLength(2);
      expect(list.body.nextCursor).toBeTruthy();
      expect(list.body.items[0].text).toBe('one');
      const rest = await api(viewer2).get(`/live/sessions/${sessionId}/comments?cursor=${list.body.nextCursor}`).expect(200);
      expect(rest.body.items.map((c: any) => c.text)).toContain('Hello from the road');
    });

    it('counts likes and throttles them', async () => {
      const got = next(sHost, 'live:like', (p) => p.userId === viewer.id);
      const r = await call(sViewer, 'live:like', { sessionId, reaction: 'fire' });
      expect(r).toMatchObject({ ok: true, likeCount: 1 });
      expect(await got).toMatchObject({ reaction: 'fire', likeCount: 1 });
      stream.likesPerSecond = 2;
      const burst = await Promise.all(Array.from({ length: 8 }, () => call(sViewer2, 'live:like', { sessionId })));
      expect(burst.filter((b) => b.error === 'rate_limited').length).toBeGreaterThan(0);
      stream.likesPerSecond = 5;
      expect((await session()).likeCount).toBe(1 + burst.filter((b) => b.ok).length);
    });
  });

  describe('host moderation', () => {
    it('only the host can moderate', async () => {
      const c = await call(sViewer2, 'live:comment', { sessionId, text: 'spam spam' });
      await api(viewer).post(`/live/sessions/${sessionId}/comments/${c.comment.id}/hide`).expect(403);
      await api(viewer).post(`/live/sessions/${sessionId}/viewers/${viewer2.id}/mute`).expect(403);
      await api(viewer).post(`/live/sessions/${sessionId}/viewers/${viewer2.id}/remove`).expect(403);
      await api(viewer).patch(`/live/sessions/${sessionId}`, { commentsEnabled: false }).expect(403);
      await api(viewer).post(`/live/sessions/${sessionId}/end`).expect(403);
      await api(host).post(`/live/sessions/${sessionId}/viewers/${host.id}/remove`).expect(400);

      const hidden = next(sViewer, 'live:comment:hidden', (p) => p.commentId === c.comment.id);
      await api(host).post(`/live/sessions/${sessionId}/comments/${c.comment.id}/hide`).expect(204);
      await hidden;
      const list = await api(viewer).get(`/live/sessions/${sessionId}/comments?limit=50`).expect(200);
      expect(list.body.items.map((x: any) => x.id)).not.toContain(c.comment.id);
    });

    it('mutes, unmutes and turns comments off', async () => {
      const told = next(sViewer2, 'live:muted', (p) => p.muted === true);
      await api(host).post(`/live/sessions/${sessionId}/viewers/${viewer2.id}/mute`).expect(204);
      await told;
      expect((await call(sViewer2, 'live:comment', { sessionId, text: 'still here' })).error).toBe('muted');
      await api(host).post(`/live/sessions/${sessionId}/viewers/${viewer2.id}/unmute`).expect(204);
      expect((await call(sViewer2, 'live:comment', { sessionId, text: 'thanks' })).ok).toBe(true);

      const settings = next(sViewer, 'live:settings', (p) => p.commentsEnabled === false);
      await api(host).patch(`/live/sessions/${sessionId}`, { commentsEnabled: false }).expect(200);
      await settings;
      expect((await call(sViewer, 'live:comment', { sessionId, text: 'hello?' })).error).toBe('comments_disabled');
      expect((await call(sHost, 'live:comment', { sessionId, text: 'Host can still talk' })).ok).toBe(true);
      await api(host).patch(`/live/sessions/${sessionId}`, { commentsEnabled: true }).expect(200);
    });

    it('a removed viewer is disconnected from the session and cannot come back', async () => {
      const told = next(sViewer2, 'live:removed', (p) => p.sessionId === sessionId);
      const count = next(sHost, 'live:viewers', (p) => p.viewerCount === 1);
      await api(host).post(`/live/sessions/${sessionId}/viewers/${viewer2.id}/remove`).expect(204);
      await told;
      await count;
      // No longer receives the room's events.
      const got = await during(sViewer2, 'live:comment', () => call(sViewer, 'live:comment', { sessionId, text: 'after removal' }));
      expect(got).toHaveLength(0);
      expect((await call(sViewer2, 'live:join', { sessionId })).error).toBe('removed');
      expect((await call(sViewer2, 'live:comment', { sessionId, text: 'let me in' })).error).toBe('removed');
      await api(viewer2).get(`/live/sessions/${sessionId}`).expect(403);
      expect((await api(viewer2).get('/live/sessions').expect(200)).body.items).toHaveLength(0);
    });
  });

  describe('interrupted streams, ending and administration', () => {
    it('a silent host becomes interrupted, a heartbeat brings the stream back, long silence ends it', async () => {
      const second = await goLive(founder, { title: 'Round two' });
      const sv = await connect(viewer.accessToken);
      await call(sv, 'live:join', { sessionId: second });

      expect(await stream.sweep()).toEqual({ interrupted: 0, ended: 0 });
      const interrupted = next(sv, 'live:status', (p) => p.status === 'interrupted');
      const r = await stream.sweep(new Date(Date.now() + 40_000));
      expect(r.interrupted).toBeGreaterThanOrEqual(1);
      await interrupted;
      expect((await session(second)).status).toBe('INTERRUPTED');
      // Still discoverable and joinable while interrupted; the other session was interrupted too.
      expect((await api(viewer).get(`/live/sessions/${second}`).expect(200)).body).toMatchObject({ status: 'interrupted', isLive: true });

      const back = next(sv, 'live:status', (p) => p.status === 'live');
      expect((await api(founder).post(`/live/sessions/${second}/heartbeat`).expect(200)).body.status).toBe('live');
      await back;
      await api(viewer).post(`/live/sessions/${second}/heartbeat`).expect(404);
      expect((await call(sHost, 'live:heartbeat', { sessionId })).status).toBe('live');
      expect((await session()).status).toBe('LIVE');

      await stream.sweep(new Date(Date.now() + 40_000));
      const ended = next(sv, 'live:ended', (p) => p.sessionId === second);
      const r2 = await stream.sweep(new Date(Date.now() + 200_000));
      expect(r2.ended).toBeGreaterThanOrEqual(1);
      expect(await ended).toMatchObject({ status: 'ended', reason: 'host_disconnected' });
      const s = await session(second);
      expect(s).toMatchObject({ status: 'ENDED', endReason: 'host_disconnected', viewerCount: 0 });
      expect((await call(sv, 'live:comment', { sessionId: second, text: 'anyone?' })).error).toBe('not_live');
      await api(founder).post(`/live/sessions/${second}/start`).expect(409);
      // The first session was only interrupted by that clock jump, then ended by it too; restore for the next tests.
    });

    it('staff can list and terminate sessions; others cannot', async () => {
      const victim = await goLive(founder, { title: 'To be terminated' });
      const sv = await connect(viewer.accessToken);
      await call(sv, 'live:join', { sessionId: victim });
      await api(viewer).post('/reports', { targetType: 'liveSession', targetId: victim, reason: 'dangerousActivity' }).expect(201);
      const c = await call(sv, 'live:comment', { sessionId: victim, text: 'rude words' });
      await api(plain).post('/reports', { targetType: 'liveComment', targetId: c.comment.id, reason: 'harassment' }).expect(201);

      await api(viewer).get('/admin/live/sessions').expect(403);
      await api(viewer).post(`/admin/live/sessions/${victim}/terminate`, { reason: 'because' }).expect(403);
      await t.http.get('/api/v1/admin/live/sessions').expect(401);

      const reported = await api(moderator).get('/admin/live/sessions?reported=true').expect(200);
      expect(reported.body.items.map((s: any) => s.id)).toEqual([victim]);
      expect(reported.body.items[0].openReports).toBe(1);
      const live = await api(admin).get('/admin/live/sessions?status=live').expect(200);
      expect(live.body.items.every((s: any) => s.status === 'live')).toBe(true);
      expect((await api(admin).get(`/admin/live/sessions/${victim}`).expect(200)).body).toMatchObject({ openReports: 1, commentCount: 1 });

      await api(moderator).post(`/admin/live/sessions/${victim}/comments/${c.comment.id}/hide`).expect(204);
      await api(moderator).post(`/admin/live/sessions/${victim}/terminate`, {}).expect(400);
      const ended = next(sv, 'live:ended', (p) => p.sessionId === victim);
      const done = await api(moderator).post(`/admin/live/sessions/${victim}/terminate`, { reason: 'Dangerous riding on camera' }).expect(200);
      expect(done.body.terminated).toBe(true);
      expect(await ended).toMatchObject({ status: 'terminated' });
      expect(await session(victim)).toMatchObject({ status: 'TERMINATED', terminatedById: moderator.id, endReason: 'Dangerous riding on camera' });
      expect((await api(moderator).post(`/admin/live/sessions/${victim}/terminate`, { reason: 'again again' }).expect(200)).body.terminated).toBe(false);
      const actions = (await prisma.auditLog.findMany({ where: { actorId: moderator.id } })).map((a) => a.action);
      expect(actions.filter((a) => a === 'live.session.terminate')).toHaveLength(1);
      expect(actions).toContain('live.comment.hide');
      expect((await api(viewer).get('/live/sessions').expect(200)).body.items.map((s: any) => s.id)).not.toContain(victim);
    });

    it('a suspended host is taken off air', async () => {
      const id = await goLive(founder, { title: 'Suspended soon' });
      await prisma.user.update({ where: { id: founder.id }, data: { status: 'SUSPENDED' } });
      await api(viewer).get(`/live/sessions/${id}`).expect(404);
      await stream.sweep();
      expect(await session(id)).toMatchObject({ status: 'ENDED', endReason: 'host_unavailable' });
      await prisma.user.update({ where: { id: founder.id }, data: { status: 'ACTIVE' } });
    });

    it('the host ends the session: everyone is told, the room closes, history remains', async () => {
      // Bring the main session back on air if the clock-jump sweeps interrupted or ended it.
      let s = await session();
      if (s.status !== 'LIVE' && s.status !== 'INTERRUPTED') {
        sessionId = await goLive(host, { title: 'Back again' });
        await call(sHost, 'live:join', { sessionId });
        await call(sViewer, 'live:join', { sessionId });
      } else await api(host).post(`/live/sessions/${sessionId}/heartbeat`).expect(200);

      const ended = next(sViewer, 'live:ended', (p) => p.sessionId === sessionId);
      const done = await api(host).post(`/live/sessions/${sessionId}/end`).expect(200);
      expect(done.body).toMatchObject({ status: 'ended', isLive: false, endReason: 'ended_by_host', viewerCount: 0 });
      expect(await ended).toMatchObject({ reason: 'ended_by_host' });
      expect((await api(host).post(`/live/sessions/${sessionId}/end`).expect(200)).body.status).toBe('ended'); // idempotent

      expect((await call(sViewer, 'live:join', { sessionId })).error).toBe('not_live');
      expect((await call(sViewer, 'live:comment', { sessionId, text: 'gone?' })).error).toBe('not_live');
      expect((await api(viewer).get('/live/sessions').expect(200)).body.items.map((x: any) => x.id)).not.toContain(sessionId);
      expect((await api(viewer).get(`/live/users/${host.id}/active`).expect(200)).body.session).toBeNull();
      await api(viewer).get(`/live/sessions/${sessionId}/access`).expect(409);
      s = await session();
      expect(s.endedAt).not.toBeNull();
      expect(await prisma.liveViewer.count({ where: { sessionId, leftAt: null } })).toBe(0);

      const mine = await api(host).get('/live/sessions/mine').expect(200);
      expect(mine.body.items.length).toBeGreaterThanOrEqual(1);
      expect(mine.body.items.every((x: any) => x.host.id === host.id)).toBe(true);
      // The host can open a new session now.
      const again = await api(host).post('/live/sessions', { title: 'Next one' }).expect(201);
      await api(host).post(`/live/sessions/${again.body.id}/end`).expect(200);
    });

    it('subscriber-only sessions are locked to everyone but subscribers', async () => {
      const id = await goLive(host, { title: 'Members only', subscribersOnly: true });
      const list = await api(viewer).get('/live/sessions').expect(200);
      expect(list.body.items.find((x: any) => x.id === id)).toMatchObject({ locked: true, subscribersOnly: true });
      await api(viewer).get(`/live/sessions/${id}`).expect(403);
      await api(viewer).get(`/live/sessions/${id}/comments`).expect(403);
      await api(viewer).get(`/live/sessions/${id}/access`).expect(403);
      expect((await call(sViewer, 'live:join', { sessionId: id })).error).toBe('subscribers_only');

      const plan = await prisma.subscriptionPlan.create({ data: { creatorId: host.id, enabled: true, priceMinor: 9_900 } });
      await prisma.subscription.create({
        data: { subscriberId: viewer.id, creatorId: host.id, planId: plan.id, priceMinor: 9_900, status: 'ACTIVE', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 86_400_000) },
      });
      expect((await api(viewer).get('/live/sessions').expect(200)).body.items.find((x: any) => x.id === id).locked).toBe(false);
      expect((await call(sViewer, 'live:join', { sessionId: id })).ok).toBe(true);
      // An expired period locks it again.
      await prisma.subscription.updateMany({ where: { subscriberId: viewer.id }, data: { currentPeriodEnd: new Date(Date.now() - 1000) } });
      await api(viewer).get(`/live/sessions/${id}`).expect(403);
      expect((await call(sViewer, 'live:comment', { sessionId: id, text: 'still subscribed?' })).error).toBe('subscribers_only');
      await api(host).post(`/live/sessions/${id}/end`).expect(200);
    });
  });
});
