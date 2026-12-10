import type { AddressInfo, Server } from 'node:net';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { Redis } from 'ioredis';
import { io, type Socket } from 'socket.io-client';
// Types only: importing app code here would read the environment before the test database exists.
import type { PrismaService } from '../src/common/prisma/prisma.service.js';
import type { LiveService } from '../src/modules/groups/live.service.js';
import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

const START = { latitude: 13.0, longitude: 80.25 };
const DEST = { latitude: 12.62, longitude: 80.19 };
/** A point `f` (0..1) of the way along the straight planned route. */
const along = (f: number) => ({ latitude: START.latitude + (DEST.latitude - START.latitude) * f, longitude: START.longitude + (DEST.longitude - START.longitude) * f });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Live group map over Socket.IO (/rt)', () => {
  let t: TestApp;
  let url: string;
  let prisma: PrismaService;
  let live: LiveService;
  let redis: Redis;
  let a: TestUser, b: TestUser, c: TestUser, e: TestUser, outsider: TestUser;
  let groupId: string;
  const member: Record<string, string> = {};
  const sockets: Socket[] = [];
  let sa: Socket, sb: Socket, sc: Socket, se: Socket, sd: Socket;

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
  /** Collects every `event` a socket receives while `work` runs, plus a short settle time. */
  const during = async (s: Socket, event: string, work: () => Promise<unknown>) => {
    const got: any[] = [];
    const on = (p: any) => got.push(p);
    s.on(event, on);
    await work();
    await sleep(300);
    s.off(event, on);
    return got;
  };
  const sendFix = (s: Socket, coord: { latitude: number; longitude: number }, extra: Record<string, unknown> = {}) => call(s, 'location:update', { groupId, ...coord, ...extra });
  const share = (u: TestUser) => t.http.post(`/api/v1/groups/${groupId}/sharing/start`).set('Authorization', u.bearer).expect(200);
  const memberRow = (u: TestUser) => prisma.groupMember.findUniqueOrThrow({ where: { groupId_userId: { groupId, userId: u.id } } });

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    url = `http://127.0.0.1:${((t.app.getHttpServer() as unknown as Server).address() as AddressInfo).port}`;
    prisma = t.get((await import('../src/common/prisma/prisma.service.js')).PrismaService);
    live = t.get((await import('../src/modules/groups/live.service.js')).LiveService);
    redis = t.get((await import('../src/common/redis/redis.module.js')).REDIS);
    live.minIntervalMs = 0;
    live.ctxTtlMs = 0;
    [a, b, c, e, outsider] = await Promise.all([createUser(t), createUser(t), createUser(t), createUser(t), createUser(t)]);

    const created = await t.http
      .post('/api/v1/groups')
      .set('Authorization', a.bearer)
      .send({ name: 'Coast ride', activityType: 'motorcycle', startName: 'Chennai', startCoord: START, destinationName: 'Mahabalipuram', destinationCoord: DEST, scheduledAt: new Date(Date.now() + 3600_000).toISOString() })
      .expect(201);
    groupId = created.body.id;
    member[a.id] = created.body.myMembership.participantId;
    for (const u of [b, c, e]) {
      const joined = await t.http.post('/api/v1/groups/join').set('Authorization', u.bearer).send({ code: created.body.inviteCode }).expect(200);
      member[u.id] = joined.body.myMembership.participantId;
    }
  });

  afterAll(async () => {
    for (const s of sockets) s.disconnect();
    await t.close();
  });

  it('refuses a connection without a valid access token', async () => {
    await expect(connect(undefined)).rejects.toThrow(/unauthorized/);
    await expect(connect('not-a-token')).rejects.toThrow(/unauthorized/);
    await expect(connect(a.refreshToken)).rejects.toThrow(/unauthorized/);
  });

  it('accepts a valid token, and auth:refresh only takes a valid token of the same user', async () => {
    [sa, sb, sc, se, sd] = await Promise.all([a, b, c, e, outsider].map((u) => connect(u.accessToken)));
    expect(sa.connected).toBe(true);
    expect(await call(sa, 'auth:refresh', { token: 'garbage' })).toEqual({ ok: false, error: 'unauthorized' });
    expect(await call(sa, 'auth:refresh', { token: b.accessToken })).toEqual({ ok: false, error: 'unauthorized' });
    expect(await call(sa, 'auth:refresh', { token: a.accessToken })).toEqual({ ok: true });
  });

  it('does not allow sharing before the ride is live', async () => {
    expect(await call(sa, 'sharing:start', { groupId })).toEqual({ ok: false, error: 'group_not_live' });
    await t.http.post(`/api/v1/groups/${groupId}/sharing/start`).set('Authorization', a.bearer).expect(409);
    await t.http.post(`/api/v1/groups/${groupId}/start`).set('Authorization', a.bearer).expect(200);
  });

  it('lets only joined members open the live view', async () => {
    expect(await call(sd, 'group:join', { groupId })).toEqual({ ok: false, error: 'not_a_member' });
    await t.http.get(`/api/v1/groups/${groupId}/live`).set('Authorization', outsider.bearer).expect(404);
    for (const s of [sa, sb, sc, se]) {
      const res = await call(s, 'group:join', { groupId });
      expect(res.ok).toBe(true);
      expect(res.state).toMatchObject({ groupId, status: 'live', participants: [], sharing: false });
    }
  });

  it('rejects malformed payloads', async () => {
    expect(await call(sa, 'location:update', { groupId, latitude: 999, longitude: 0 })).toEqual({ ok: false, error: 'invalid_payload' });
    expect(await call(sa, 'group:join', { groupId: 'nope' })).toEqual({ ok: false, error: 'invalid_payload' });
  });

  it('is opt-in: a position is refused until the member turns sharing on', async () => {
    expect(await sendFix(sb, START)).toEqual({ ok: false, error: 'not_sharing' });
    await t.http.post(`/api/v1/groups/${groupId}/location`).set('Authorization', b.bearer).send(START).expect(409);
    expect(await sendFix(sd, START)).toEqual({ ok: false, error: 'not_a_member' });
    expect(await prisma.groupLiveLocation.count({ where: { groupId } })).toBe(0);
  });

  it('announces that a member started sharing', async () => {
    const seen = next(sb, 'sharing:changed');
    expect(await call(sa, 'sharing:start', { groupId })).toEqual({ ok: true, sharing: true });
    expect(await seen).toEqual({ groupId, participantId: member[a.id], userId: a.id, sharing: true });
    expect((await memberRow(a)).sharingLocation).toBe(true);
  });

  it('delivers a position to joined members only, exactly as sent', async () => {
    const forB = next(sb, 'participant:update');
    const forC = next(sc, 'participant:update');
    const outsiderGot = during(sd, 'participant:update', async () => {
      const ack = await sendFix(sa, START);
      expect(ack.ok).toBe(true);
      // No speed, heading, accuracy or battery was sent: none is invented.
      expect(ack.participant).toMatchObject({ participantId: member[a.id], userId: a.id, coord: START, speedKmh: null, headingDeg: null, accuracyM: null, batteryPct: null, progress: 0, gapKm: 0 });
    });
    expect((await forB).participant.coord).toEqual(START);
    expect((await forC).groupId).toBe(groupId);
    expect(await outsiderGot).toEqual([]);

    const row = await prisma.groupLiveLocation.findUniqueOrThrow({ where: { memberId: member[a.id]! } });
    expect(row).toMatchObject({ lat: START.latitude, lng: START.longitude, speedMps: null });

    const viaRest = await t.http.get(`/api/v1/groups/${groupId}/live`).set('Authorization', b.bearer).expect(200);
    expect(viaRest.body.participants).toHaveLength(1);
    expect(viaRest.body.participants[0].userId).toBe(a.id);
    expect(viaRest.body.sharing).toBe(false);
  });

  it('reports speed, progress and status from real readings', async () => {
    const ack = await sendFix(sa, along(0.5), { speedMps: 10, headingDeg: 190, accuracyM: 6, batteryPct: 80 });
    expect(ack.participant).toMatchObject({ speedKmh: 36, headingDeg: 190, accuracyM: 6, batteryPct: 80, status: 'riding' });
    expect(ack.participant.progress).toBeGreaterThan(0.49);
    expect(ack.participant.progress).toBeLessThan(0.51);
    expect((await sendFix(sa, along(0.5), { speedMps: 0 })).participant.status).toBe('stopped');
    expect((await sendFix(sa, DEST, { speedMps: 0 })).participant.status).toBe('arrived');
    await sendFix(sa, START, { speedMps: 5 });
  });

  it('rate limits positions and refuses stale ones', async () => {
    live.minIntervalMs = 1000;
    expect((await sendFix(sa, START)).ok).toBe(true);
    expect(await sendFix(sa, START)).toEqual({ ok: false, error: 'rate_limited' });
    live.minIntervalMs = 0;
    await redis.del(`live:rl:${member[a.id]}`);
    expect(await sendFix(sa, START, { recordedAt: new Date(Date.now() - 10 * 60_000).toISOString() })).toEqual({ ok: false, error: 'stale_location' });
  });

  it('accepts positions over HTTP when the socket is unavailable', async () => {
    await share(b);
    const forA = next(sa, 'participant:update', (p) => p.participant.userId === b.id);
    const res = await t.http.post(`/api/v1/groups/${groupId}/location`).set('Authorization', b.bearer).send({ ...START, speedMps: 4 }).expect(200);
    expect(res.body.participant.userId).toBe(b.id);
    expect((await forA).participant.coord).toEqual(START);
  });

  it('raises one separation alert when a rider drifts from the group, with a cooldown', async () => {
    await share(c);
    await sendFix(sc, START, { speedMps: 5 });
    const alert = next(sa, 'group:alert');
    const far = await sendFix(sc, along(0.12), { speedMps: 5 }); // about 5 km ahead of A and B
    expect(far.participant.status).toBe('separated');
    expect(far.participant.gapKm).toBeGreaterThan(4);
    expect(await alert).toMatchObject({ groupId, kind: 'separation', userId: c.id, participantId: member[c.id] });

    const count = () => prisma.notification.count({ where: { type: 'SEPARATION', userId: a.id } });
    expect(await count()).toBe(1);
    expect(await prisma.notification.count({ where: { type: 'SEPARATION', userId: c.id } })).toBe(1);

    // Hysteresis: still separated just under the threshold, clear once well inside it.
    expect((await sendFix(sc, along(0.03), { speedMps: 5 })).participant.status).toBe('separated'); // ~1.3 km
    expect((await sendFix(sc, along(0.01), { speedMps: 5 })).participant.status).toBe('riding'); // ~0.4 km
    // Drifting again within the cooldown does not notify again.
    expect((await sendFix(sc, along(0.12), { speedMps: 5 })).participant.status).toBe('separated');
    await sleep(200);
    expect(await count()).toBe(1);
    await sendFix(sc, START, { speedMps: 5 });
  });

  it('gives a reconnecting member the current picture, even after Redis lost it', async () => {
    const again = await connect(e.accessToken);
    const res = await call(again, 'group:join', { groupId });
    expect(res.state.participants.map((p: any) => p.userId).sort()).toEqual([a.id, b.id, c.id].sort());
    again.disconnect();

    await redis.del(`live:g:${groupId}`);
    const recovered = await t.http.get(`/api/v1/groups/${groupId}/live`).set('Authorization', e.bearer).expect(200);
    expect(recovered.body.participants.map((p: any) => p.userId).sort()).toEqual([a.id, b.id, c.id].sort());
  });

  it('never sends a position across a block', async () => {
    await t.http.post(`/api/v1/users/${a.id}/block`).set('Authorization', c.bearer).expect((r) => expect(r.status).toBeLessThan(300));
    const forB = next(sb, 'participant:update', (p) => p.participant.userId === a.id);
    const cGot = during(sc, 'participant:update', () => sendFix(sa, along(0.01), { speedMps: 5 }));
    await forB;
    expect(await cGot).toEqual([]);
    const aGot = await during(sa, 'participant:update', () => sendFix(sc, along(0.01), { speedMps: 5 }));
    expect(aGot.filter((p) => p.participant.userId === c.id)).toEqual([]);

    const forC = await t.http.get(`/api/v1/groups/${groupId}/live`).set('Authorization', c.bearer).expect(200);
    expect(forC.body.participants.map((p: any) => p.userId)).not.toContain(a.id);
    const forA = await call(sa, 'group:join', { groupId });
    expect(forA.state.participants.map((p: any) => p.userId)).not.toContain(c.id);
  });

  it('marks a silent rider offline', async () => {
    live.offlineAfterMs = 60;
    await sleep(120);
    const forB = next(sb, 'participant:update', (p) => p.participant.userId === a.id && p.participant.status === 'offline');
    const swept = await live.sweep();
    expect(swept.offline).toBeGreaterThanOrEqual(3);
    expect((await forB).participant.lastUpdateSec).toBeGreaterThanOrEqual(0);
    expect((await prisma.groupLiveLocation.findUniqueOrThrow({ where: { memberId: member[a.id]! } })).status).toBe('OFFLINE');
    live.offlineAfterMs = 45_000;
    for (const s of [sa, sb, sc]) expect((await sendFix(s, along(0.01), { speedMps: 5 })).participant.status).toBe('riding');
  });

  it('alerts the ride members about an emergency, ignoring notification preferences, and says it does not call emergency services', async () => {
    await prisma.user.update({ where: { id: a.id }, data: { notificationPrefs: { EMERGENCY: false } } });
    const forA = next(sa, 'emergency:raised');
    const forOutsider = during(sd, 'emergency:raised', async () => {
      const res = await t.http.post(`/api/v1/groups/${groupId}/emergencies`).set('Authorization', b.bearer).send({ type: 'breakdown', note: 'Chain snapped' }).expect(201);
      expect(res.body.notice).toMatch(/does not contact emergency services/);
      // No coordinate was sent: the position B is already sharing with the ride is used.
      expect(res.body.alert).toMatchObject({ groupId, type: 'breakdown', participantId: member[b.id], status: 'active', note: 'Chain snapped', coord: along(0.01) });
    });
    const raised = await forA;
    expect(raised.notice).toMatch(/only to the members of this ride/);
    expect(await forOutsider).toEqual([]);

    expect(await prisma.notification.count({ where: { userId: a.id, type: 'EMERGENCY' } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: outsider.id } })).toBe(0);

    const again = await t.http.post(`/api/v1/groups/${groupId}/emergencies`).set('Authorization', b.bearer).send({ type: 'medical' }).expect(201);
    expect(again.body.alert.id).toBe(raised.alert.id);

    const state = await t.http.get(`/api/v1/groups/${groupId}/live`).set('Authorization', a.bearer).expect(200);
    expect(state.body.emergencies).toHaveLength(1);
    expect(state.body.participants.find((p: any) => p.userId === b.id).status).toBe('emergency');

    await t.http.post(`/api/v1/groups/${groupId}/emergencies`).set('Authorization', outsider.bearer).send({ type: 'other' }).expect(404);
    await t.http.get(`/api/v1/groups/${groupId}/emergencies`).set('Authorization', outsider.bearer).expect(404);
    await t.http.patch(`/api/v1/groups/${groupId}/emergencies/${raised.alert.id}`).set('Authorization', e.bearer).send({ status: 'resolved' }).expect(403);
    await t.http.patch(`/api/v1/groups/${groupId}/emergencies/${raised.alert.id}`).set('Authorization', a.bearer).send({ status: 'cancelled' }).expect(403);

    const updated = next(sa, 'emergency:updated');
    const resolved = await t.http.patch(`/api/v1/groups/${groupId}/emergencies/${raised.alert.id}`).set('Authorization', b.bearer).send({ status: 'resolved' }).expect(200);
    expect(resolved.body.status).toBe('resolved');
    expect((await updated).alert.status).toBe('resolved');
    const list = await t.http.get(`/api/v1/groups/${groupId}/emergencies`).set('Authorization', a.bearer).expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.notice).toMatch(/does not contact emergency services/);
  });

  it('erases the position when a member stops sharing', async () => {
    const forB = next(sb, 'sharing:changed', (p) => p.userId === a.id);
    expect(await call(sa, 'sharing:stop', { groupId })).toEqual({ ok: true, sharing: false });
    expect(await forB).toMatchObject({ sharing: false, reason: 'stopped' });
    expect(await prisma.groupLiveLocation.count({ where: { memberId: member[a.id]! } })).toBe(0);
    expect(await redis.hexists(`live:g:${groupId}`, member[a.id]!)).toBe(0);
    const row = await memberRow(a);
    expect(row.sharingLocation).toBe(false);
    expect(row.sharingEndedAt).not.toBeNull();
    expect(await sendFix(sa, START)).toEqual({ ok: false, error: 'not_sharing' });
    const state = await t.http.get(`/api/v1/groups/${groupId}/live`).set('Authorization', b.bearer).expect(200);
    expect(state.body.participants.map((p: any) => p.userId)).not.toContain(a.id);
  });

  it('expires sharing that has gone silent', async () => {
    live.sharingIdleExpiryMs = 20;
    await sleep(60);
    const ended = next(sb, 'sharing:ended');
    const swept = await live.sweep();
    live.sharingIdleExpiryMs = 30 * 60_000;
    expect(swept.expired).toBeGreaterThanOrEqual(2);
    expect(await ended).toEqual({ groupId, reason: 'expired' });
    expect(await prisma.groupMember.count({ where: { groupId, sharingLocation: true } })).toBe(0);
    expect(await prisma.groupLiveLocation.count({ where: { groupId } })).toBe(0);
  });

  it('ends sharing and closes the map for a member who leaves', async () => {
    await share(e);
    await sendFix(se, START);
    await share(b);
    await t.http.post(`/api/v1/groups/${groupId}/leave`).set('Authorization', e.bearer).expect(204);
    const row = await memberRow(e);
    expect(row).toMatchObject({ status: 'LEFT', sharingLocation: false });
    expect(await prisma.groupLiveLocation.count({ where: { memberId: member[e.id]! } })).toBe(0);
    const eGot = await during(se, 'participant:update', () => sendFix(sb, along(0.02)));
    expect(eGot).toEqual([]);
    expect(await sendFix(se, START)).toEqual({ ok: false, error: 'not_a_member' });
    expect(await call(se, 'group:join', { groupId })).toEqual({ ok: false, error: 'not_a_member' });
    await t.http.get(`/api/v1/groups/${groupId}/live`).set('Authorization', e.bearer).expect(404);
  });

  it('ends sharing for a member the organiser removes', async () => {
    await share(c);
    await sendFix(sc, START);
    const ended = next(sc, 'sharing:ended');
    await t.http.delete(`/api/v1/groups/${groupId}/members/${c.id}`).set('Authorization', a.bearer).expect(204);
    expect(await ended).toEqual({ groupId, reason: 'removed' });
    expect(await memberRow(c)).toMatchObject({ status: 'REMOVED', sharingLocation: false });
    const cGot = await during(sc, 'participant:update', () => sendFix(sb, along(0.03)));
    expect(cGot).toEqual([]);
    expect(await sendFix(sc, START)).toEqual({ ok: false, error: 'not_a_member' });
  });

  it('ends sharing and drops the socket when the account is deactivated', async () => {
    const dropped = new Promise<string>((resolve) => sb.once('disconnect', resolve));
    await t.get<EventEmitter2>(EventEmitter2).emitAsync('account.deactivated', { userId: b.id });
    await dropped;
    expect(sb.connected).toBe(false);
    expect((await memberRow(b)).sharingLocation).toBe(false);
    expect(await prisma.groupLiveLocation.count({ where: { memberId: member[b.id]! } })).toBe(0);
  });

  it('ends all sharing when the ride finishes', async () => {
    await share(a);
    await sendFix(sa, along(0.9));
    const ended = next(sa, 'sharing:ended');
    const updated = next(sa, 'group:updated');
    await t.http.post(`/api/v1/groups/${groupId}/finish`).set('Authorization', a.bearer).expect(200);
    expect(await ended).toEqual({ groupId, reason: 'finished' });
    await updated;
    expect(await prisma.groupMember.count({ where: { groupId, sharingLocation: true } })).toBe(0);
    expect(await prisma.groupLiveLocation.count({ where: { groupId } })).toBe(0);
    expect(await redis.exists(`live:g:${groupId}`)).toBe(0);
    expect(await sendFix(sa, START)).toEqual({ ok: false, error: 'group_not_live' });
    expect(await call(sa, 'sharing:start', { groupId })).toEqual({ ok: false, error: 'group_not_live' });
  });
});
