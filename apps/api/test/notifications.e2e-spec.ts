import type { AddressInfo, Server } from 'node:net';
import { io, type Socket } from 'socket.io-client';
// Types only: importing app code here would read the environment before the test database exists.
import type { PrismaService } from '../src/common/prisma/prisma.service.js';
import type { NotificationsService } from '../src/modules/notifications/notifications.service.js';
import type { PushAdapter, PushMessage } from '../src/modules/notifications/push/push.adapters.js';
import type { PushService } from '../src/modules/notifications/push/push.service.js';
import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Notifications, devices and push', () => {
  let t: TestApp;
  let prisma: PrismaService;
  let notifications: NotificationsService;
  let push: PushService;
  let adapters: typeof import('../src/modules/notifications/push/push.adapters.js');
  let me: TestUser, actor: TestUser, other: TestUser;
  const sent: { provider: string; tokens: string[]; message: PushMessage }[] = [];
  let deadTokens: string[] = [];

  const fake = (provider: PushAdapter['provider']): PushAdapter => ({
    provider,
    configured: true,
    send: async (tokens, message) => {
      sent.push({ provider, tokens, message });
      return { sent: tokens.filter((x) => !deadTokens.includes(x)).length, invalidTokens: tokens.filter((x) => deadTokens.includes(x)) };
    },
  });
  const api = (u: TestUser) => ({
    get: (path: string) => t.http.get(`/api/v1${path}`).set('Authorization', u.bearer),
    post: (path: string, body: unknown = {}) => t.http.post(`/api/v1${path}`).set('Authorization', u.bearer).send(body as object),
    del: (path: string) => t.http.delete(`/api/v1${path}`).set('Authorization', u.bearer),
  });
  const like = (userId: string, postId: string, extra: Record<string, unknown> = {}) =>
    notifications.notify({ userId, type: 'LIKE', actorId: actor.id, text: 'liked your post', target: { kind: 'post', id: postId }, ...extra });
  const id = (n: number) => `01900000-0000-7000-8000-${n.toString().padStart(12, '0')}`;

  beforeAll(async () => {
    t = await createTestApp();
    prisma = t.get((await import('../src/common/prisma/prisma.service.js')).PrismaService);
    notifications = t.get((await import('../src/modules/notifications/notifications.service.js')).NotificationsService);
    push = t.get((await import('../src/modules/notifications/push/push.service.js')).PushService);
    adapters = await import('../src/modules/notifications/push/push.adapters.js');
    [me, actor, other] = await Promise.all([createUser(t), createUser(t, { name: 'Asha Actor' }), createUser(t)]);
  });
  afterAll(() => t.close());

  it('reports every push provider as unconfigured until credentials are supplied, without failing', async () => {
    expect(push.status()).toEqual({ fcm: false, apns: false, expo: true });
    const fcm = new adapters.FcmAdapter();
    const apns = new adapters.ApnsAdapter();
    expect(fcm.configured).toBe(false);
    expect(apns.configured).toBe(false);
    expect(await fcm.send(['token'], { title: 't', body: 'b', data: {} })).toEqual({ sent: 0, invalidTokens: [] });
    expect(await apns.send(['token'], { title: 't', body: 'b', data: {} })).toEqual({ sent: 0, invalidTokens: [] });
    // A user with an FCM device and no FCM credentials: nothing is sent and nothing throws.
    await api(other).post('/devices', { platform: 'android', provider: 'fcm', token: 'fcm-token-other' }).expect(200);
    expect(await push.sendToUser(other.id, { title: 't', body: 'b', data: {} })).toBe(0);
  });

  it('lists notifications newest first with an unread count', async () => {
    await t.http.get('/api/v1/notifications').expect(401);
    for (let i = 1; i <= 3; i++) await like(me.id, id(i));
    await notifications.notify({ userId: me.id, type: 'SYSTEM', text: 'Welcome to Waylo', target: { kind: 'user', id: me.id } });
    await sleep(100);

    const list = (await api(me).get('/notifications').expect(200)).body;
    expect(list.items).toHaveLength(4);
    expect(list.items[0]).toMatchObject({ type: 'system', text: 'Welcome to Waylo', read: false, target: { kind: 'user', userId: me.id } });
    expect(list.items[0].actor).toBeUndefined();
    expect(list.items[1]).toMatchObject({ type: 'like', text: 'liked your post', read: false, actor: { id: actor.id, name: 'Asha Actor' }, target: { kind: 'post', postId: id(3) } });
    expect((await api(me).get('/notifications/unread-count').expect(200)).body).toEqual({ count: 4 });
    expect((await api(other).get('/notifications').expect(200)).body.items).toEqual([]);

    const p1 = (await api(me).get('/notifications?limit=3').expect(200)).body;
    expect(p1.items).toHaveLength(3);
    const p2 = (await api(me).get(`/notifications?limit=3&cursor=${encodeURIComponent(p1.nextCursor)}`).expect(200)).body;
    expect(p2.items).toHaveLength(1);
    expect(p2.nextCursor).toBeNull();
  });

  it('does not notify yourself, repeat a deduplicated one, or cross a block', async () => {
    const before = await prisma.notification.count({ where: { userId: me.id } });
    await notifications.notify({ userId: me.id, type: 'LIKE', actorId: me.id, text: 'liked your post', target: { kind: 'post', id: id(9) } });
    await like(me.id, id(1), { dedupe: true });
    expect(await prisma.notification.count({ where: { userId: me.id } })).toBe(before);

    await api(other).post(`/users/${actor.id}/block`).expect(200);
    await like(other.id, id(1));
    expect(await prisma.notification.count({ where: { userId: other.id } })).toBe(0);
  });

  it('marks one or all as read, and deletes, only for the owner', async () => {
    const list = (await api(me).get('/notifications').expect(200)).body.items;
    await api(other).post(`/notifications/${list[0].id}/read`).expect(404);
    await api(other).del(`/notifications/${list[0].id}`).expect(404);
    await api(me).post(`/notifications/${list[0].id}/read`).expect(204);
    expect((await api(me).get('/notifications/unread-count').expect(200)).body.count).toBe(3);
    const unread = (await api(me).get('/notifications?unread=true').expect(200)).body.items;
    expect(unread).toHaveLength(3);
    expect(unread.map((n: any) => n.id)).not.toContain(list[0].id);

    await api(me).del(`/notifications/${list[1].id}`).expect(204);
    await api(me).del(`/notifications/${list[1].id}`).expect(404);
    expect((await api(me).post('/notifications/read-all').expect(200)).body).toEqual({ updated: 2 });
    expect((await api(me).get('/notifications/unread-count').expect(200)).body.count).toBe(0);
    expect((await api(me).get('/notifications').expect(200)).body.items.every((n: any) => n.read)).toBe(true);
  });

  it('respects notification preferences, except for safety alerts', async () => {
    await prisma.user.update({ where: { id: me.id }, data: { notificationPrefs: { LIKE: false, EMERGENCY: false } } });
    const count = () => prisma.notification.count({ where: { userId: me.id } });
    const before = await count();
    await like(me.id, id(20));
    expect(await count()).toBe(before);
    await notifications.notify({ userId: me.id, type: 'EMERGENCY', actorId: actor.id, text: 'raised an emergency alert', target: { kind: 'groupMap', id: id(30) }, force: true });
    expect(await count()).toBe(before + 1);
    await prisma.user.update({ where: { id: me.id }, data: { notificationPrefs: {} } });
  });

  it('registers devices without ever returning the token', async () => {
    await api(me).post('/devices', { platform: 'ios', provider: 'carrier-pigeon', token: 'x' }).expect(400);
    const first = (await api(me).post('/devices', { platform: 'ios', provider: 'expo', token: 'ExponentPushToken[me-1]', appVersion: '1.0.0', locale: 'en-IN' }).expect(200)).body;
    expect(first).toMatchObject({ platform: 'ios', provider: 'expo' });
    // Registering again updates the same device.
    expect((await api(me).post('/devices', { platform: 'ios', provider: 'expo', token: 'ExponentPushToken[me-1]', appVersion: '1.0.1' }).expect(200)).body.id).toBe(first.id);
    await api(me).post('/devices', { platform: 'ios', provider: 'apns', token: 'apns-me-2' }).expect(200);

    const list = (await api(me).get('/devices').expect(200)).body.items;
    expect(list).toHaveLength(2);
    expect(JSON.stringify(list)).not.toContain('ExponentPushToken');
    expect(JSON.stringify(list)).not.toContain('apns-me-2');

    // The same phone signing in as someone else moves the token to them.
    await api(actor).post('/devices', { platform: 'ios', provider: 'apns', token: 'apns-me-2' }).expect(200);
    expect((await api(me).get('/devices').expect(200)).body.items).toHaveLength(1);
    // Someone else cannot unregister your device.
    await api(other).del(`/devices/${encodeURIComponent('ExponentPushToken[me-1]')}`).expect(204);
    expect(await prisma.device.count({ where: { userId: me.id } })).toBe(1);
  });

  it('pushes a new notification to the user\'s devices and over the socket', async () => {
    push.adapters.set('EXPO', fake('EXPO'));
    push.adapters.set('APNS', fake('APNS'));
    await t.app.listen(0, '127.0.0.1');
    const url = `http://127.0.0.1:${((t.app.getHttpServer() as unknown as Server).address() as AddressInfo).port}`;
    const socket: Socket = await new Promise((resolve, reject) => {
      const s = io(`${url}/rt`, { auth: { token: me.accessToken }, transports: ['websocket'], forceNew: true, reconnection: false });
      s.once('ready', () => resolve(s));
      s.once('connect_error', reject);
    });
    await api(me).post('/notifications/read-all').expect(200);
    const arrived = new Promise<any>((resolve) => socket.once('notification:new', resolve));
    await notifications.notify({ userId: me.id, type: 'COMMENT', actorId: actor.id, text: 'commented on your post', target: { kind: 'post', id: id(40) } });
    const event = await arrived;
    expect(event.notification).toMatchObject({ type: 'comment', read: false, actor: { id: actor.id }, target: { kind: 'post', postId: id(40) } });
    expect(event.unreadCount).toBe(1);
    socket.disconnect();
    await sleep(150);

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ provider: 'EXPO', tokens: ['ExponentPushToken[me-1]'], message: { title: 'Waylo', body: 'Asha Actor commented on your post', badge: 1 } });
    expect(sent[0]!.message.data).toMatchObject({ type: 'comment', targetKind: 'post', targetId: id(40) });
    expect(JSON.parse(sent[0]!.message.data.target!)).toEqual({ kind: 'post', postId: id(40) });
  });

  it('honours paused push and per-type preferences, but always delivers safety alerts', async () => {
    const message = { title: 'Waylo', body: 'x', data: {} };
    sent.length = 0;
    await prisma.user.update({ where: { id: me.id }, data: { pushPaused: true } });
    expect(await push.sendToUser(me.id, message, { type: 'LIKE' })).toBe(0);
    expect(await push.sendToUser(me.id, message, { type: 'EMERGENCY', force: true })).toBe(1);
    await prisma.user.update({ where: { id: me.id }, data: { pushPaused: false, notificationPrefs: { LIKE: false } } });
    expect(await push.sendToUser(me.id, message, { type: 'LIKE' })).toBe(0);
    expect(await push.sendToUser(me.id, message, { type: 'COMMENT' })).toBe(1);
    expect(sent).toHaveLength(2);
    await prisma.user.update({ where: { id: me.id }, data: { notificationPrefs: {} } });
    expect(await push.sendToUser(id(99), message)).toBe(0); // unknown user
  });

  it('forgets a device once the provider says its token is dead', async () => {
    deadTokens = ['ExponentPushToken[me-1]'];
    expect(await push.sendToUser(me.id, { title: 'Waylo', body: 'x', data: {} })).toBe(0);
    expect(await prisma.device.count({ where: { userId: me.id } })).toBe(0);
    deadTokens = [];
  });

  it('talks to Expo\'s push service in its documented format and reads the tickets', async () => {
    const expo = new adapters.ExpoAdapter();
    const calls: { url: string; body: any }[] = [];
    expo.fetchImpl = (async (url: any, init: any) => {
      calls.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ data: [{ status: 'ok' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }] }), { status: 200 });
    }) as typeof fetch;
    const result = await expo.send(['ExponentPushToken[a]', 'ExponentPushToken[b]'], { title: 'Waylo', body: 'hello', data: { k: 'v' }, badge: 2 });
    expect(result).toEqual({ sent: 1, invalidTokens: ['ExponentPushToken[b]'] });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://exp.host/--/api/v2/push/send');
    expect(calls[0]!.body[0]).toMatchObject({ to: 'ExponentPushToken[a]', title: 'Waylo', body: 'hello', data: { k: 'v' }, badge: 2 });
    // A network failure is reported as nothing sent, not as a crash.
    expo.fetchImpl = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    expect(await expo.send(['ExponentPushToken[a]'], { title: 't', body: 'b', data: {} })).toEqual({ sent: 0, invalidTokens: [] });
  });
});
