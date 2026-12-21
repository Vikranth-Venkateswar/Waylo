import type { AddressInfo, Server } from 'node:net';
import { io, type Socket } from 'socket.io-client';
// Types only: importing app code here would read the environment before the test database exists.
import type { PrismaService } from '../src/common/prisma/prisma.service.js';
import type { PushMessage } from '../src/modules/notifications/push/push.adapters.js';
import type { PushService } from '../src/modules/notifications/push/push.service.js';
import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Messaging', () => {
  let t: TestApp;
  let url: string;
  let prisma: PrismaService;
  let alice: TestUser, bob: TestUser, carol: TestUser, dave: TestUser;
  const sockets: Socket[] = [];
  const pushes: { tokens: string[]; message: PushMessage }[] = [];

  const connect = (u: TestUser) =>
    new Promise<Socket>((resolve, reject) => {
      const s = io(`${url}/rt`, { auth: { token: u.accessToken }, transports: ['websocket'], forceNew: true, reconnection: false });
      sockets.push(s);
      s.once('ready', () => resolve(s));
      s.once('connect_error', reject);
    });
  const call = (s: Socket, event: string, payload: unknown): Promise<any> => s.timeout(8000).emitWithAck(event, payload);
  const next = (s: Socket, event: string, match: (p: any) => boolean = () => true) =>
    new Promise<any>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), 5000);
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
  const api = (u: TestUser) => ({
    get: (path: string) => t.http.get(`/api/v1${path}`).set('Authorization', u.bearer),
    post: (path: string, body: unknown = {}) => t.http.post(`/api/v1${path}`).set('Authorization', u.bearer).send(body as object),
    patch: (path: string, body: unknown) => t.http.patch(`/api/v1${path}`).set('Authorization', u.bearer).send(body as object),
    del: (path: string) => t.http.delete(`/api/v1${path}`).set('Authorization', u.bearer),
  });
  const direct = async (from: TestUser, to: TestUser) => (await api(from).post('/conversations/direct', { userId: to.id }).expect(200)).body;
  const send = async (from: TestUser, conversationId: string, body: Record<string, unknown>) => (await api(from).post(`/conversations/${conversationId}/messages`, body).expect(201)).body;
  const messageNotes = (u: TestUser) => prisma.notification.count({ where: { userId: u.id, type: 'MESSAGE' } });

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    url = `http://127.0.0.1:${((t.app.getHttpServer() as unknown as Server).address() as AddressInfo).port}`;
    prisma = t.get((await import('../src/common/prisma/prisma.service.js')).PrismaService);
    const push = t.get<PushService>((await import('../src/modules/notifications/push/push.service.js')).PushService);
    // Stand-in push provider: records what would be sent, never touches the network.
    push.adapters.set('EXPO', {
      provider: 'EXPO',
      configured: true,
      send: async (tokens, message) => {
        pushes.push({ tokens, message });
        return { sent: tokens.length, invalidTokens: [] };
      },
    });
    [alice, bob, carol, dave] = await Promise.all([createUser(t, { name: 'Alice Rider' }), createUser(t, { name: 'Bob Biker' }), createUser(t), createUser(t)]);
    // Start from the most open setting; the request tests tighten it per user.
    await prisma.user.updateMany({ data: { allowMessagesFrom: 'everyone' } });
    await api(bob).post('/devices', { platform: 'ios', provider: 'expo', token: 'ExponentPushToken[bob-phone]' }).expect(200);
  });

  afterAll(async () => {
    for (const s of sockets) s.disconnect();
    await t.close();
  });

  it('opens exactly one direct conversation per pair', async () => {
    await t.http.get('/api/v1/conversations').expect(401);
    await api(alice).post('/conversations/direct', { userId: alice.id }).expect(400);
    await api(alice).post('/conversations/direct', { userId: '01900000-0000-7000-8000-000000000000' }).expect(404);
    const c1 = await direct(alice, bob);
    expect(c1).toMatchObject({ kind: 'direct', lastMessage: null, unreadCount: 0, isRequest: false, muted: false });
    expect(c1.participants.map((p: any) => p.id).sort()).toEqual([alice.id, bob.id].sort());
    expect((await direct(bob, alice)).id).toBe(c1.id);
    expect((await direct(alice, bob)).id).toBe(c1.id);
    // An empty thread someone else opened does not clutter the other person's inbox.
    expect((await api(bob).get('/conversations').expect(200)).body.items).toEqual([]);
    expect((await api(alice).get('/conversations').expect(200)).body.items).toHaveLength(1);
  });

  it('delivers a message in real time, with a notification and a push that carries no message text', async () => {
    const c = await direct(alice, bob);
    const sb = await connect(bob);
    const sa = await connect(alice);
    const incoming = next(sb, 'message:new');
    const echo = next(sa, 'message:new');
    const note = next(sb, 'notification:new');
    const sent = await send(alice, c.id, { text: 'Ride on Sunday?', clientId: 'c-1' });
    expect(sent).toMatchObject({ conversationId: c.id, senderId: alice.id, text: 'Ride on Sunday?', status: 'sent', clientId: 'c-1' });

    const got = await incoming;
    expect(got).toMatchObject({ conversationId: c.id, isRequest: false });
    expect(got.message).toMatchObject({ id: sent.id, text: 'Ride on Sunday?', status: 'delivered' });
    expect(got.message.clientId).toBeUndefined(); // the sender's private retry key is not shared
    expect((await echo).message.id).toBe(sent.id);

    const n = await note;
    expect(n.notification).toMatchObject({ type: 'message', read: false, target: { kind: 'chat', conversationId: c.id } });
    expect(n.unreadCount).toBe(1);
    expect(pushes).toHaveLength(1);
    expect(pushes[0]).toMatchObject({ tokens: ['ExponentPushToken[bob-phone]'], message: { title: 'Alice Rider', body: 'New message', data: { type: 'message', targetKind: 'chat', targetId: c.id } } });
    expect(JSON.parse(pushes[0].message.data.target)).toEqual({ kind: 'chat', conversationId: c.id });
    expect(JSON.stringify(pushes[0])).not.toContain('Sunday');

    const inbox = (await api(bob).get('/conversations').expect(200)).body.items;
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ id: c.id, unreadCount: 1, lastMessage: { id: sent.id } });
    expect((await api(bob).get('/conversations/unread-count').expect(200)).body).toEqual({ count: 1, requests: 0 });
    sa.disconnect();
    sb.disconnect();
  });

  it('never stores a retried message twice', async () => {
    const c = await direct(alice, bob);
    const first = await send(alice, c.id, { text: 'once', clientId: 'retry-1' });
    const second = await send(alice, c.id, { text: 'once', clientId: 'retry-1' });
    expect(second.id).toBe(first.id);
    const parallel = await Promise.all([1, 2, 3].map(() => send(alice, c.id, { text: 'burst', clientId: 'retry-2' })));
    expect(new Set(parallel.map((m) => m.id)).size).toBe(1);
    expect(await prisma.message.count({ where: { conversationId: c.id, clientId: { in: ['retry-1', 'retry-2'] } } })).toBe(2);
    // Bob's unread count was not inflated by the retries: 1 from before + 2 distinct messages.
    expect((await api(bob).get(`/conversations/${c.id}`).expect(200)).body.unreadCount).toBe(3);
    await api(alice).post(`/conversations/${c.id}/messages`, {}).expect(400);
    await api(alice).post(`/conversations/${c.id}/messages`, { text: '   ' }).expect(400);
  });

  it('tracks sent, delivered and read', async () => {
    const c = await direct(alice, bob);
    const sa = await connect(alice);
    const m = await send(alice, c.id, { text: 'status check' });
    const statusFor = async (u: TestUser) => (await api(u).get(`/conversations/${c.id}/messages?limit=1`).expect(200)).body.items[0].status;
    expect(await statusFor(alice)).toBe('sent');

    const delivered = next(sa, 'message:delivered');
    await api(bob).post(`/conversations/${c.id}/delivered`).expect(204);
    expect(await delivered).toMatchObject({ conversationId: c.id, userId: bob.id });
    expect(await statusFor(alice)).toBe('delivered');
    expect(await statusFor(bob)).toBe('delivered');

    const read = next(sa, 'message:read');
    await api(bob).post(`/conversations/${c.id}/read`).expect(204);
    expect(await read).toMatchObject({ conversationId: c.id, userId: bob.id });
    expect(await statusFor(alice)).toBe('read');
    expect(await statusFor(bob)).toBe('read');
    expect((await api(bob).get(`/conversations/${c.id}`).expect(200)).body.unreadCount).toBe(0);
    expect((await api(bob).get('/conversations/unread-count').expect(200)).body.count).toBe(0);
    // Reading the thread also clears its notification.
    expect(await prisma.notification.count({ where: { userId: bob.id, type: 'MESSAGE', readAt: null } })).toBe(0);
    expect(m.id).toBeTruthy();
    sa.disconnect();
  });

  it('pages history newest first and hides it from non-members', async () => {
    const c = await direct(alice, carol);
    for (let i = 1; i <= 5; i++) await send(alice, c.id, { text: `m${i}` });
    const p1 = (await api(carol).get(`/conversations/${c.id}/messages?limit=2`).expect(200)).body;
    expect(p1.items.map((m: any) => m.text)).toEqual(['m5', 'm4']);
    const p2 = (await api(carol).get(`/conversations/${c.id}/messages?limit=2&cursor=${encodeURIComponent(p1.nextCursor)}`).expect(200)).body;
    expect(p2.items.map((m: any) => m.text)).toEqual(['m3', 'm2']);
    const p3 = (await api(carol).get(`/conversations/${c.id}/messages?limit=2&cursor=${encodeURIComponent(p2.nextCursor)}`).expect(200)).body;
    expect(p3.items.map((m: any) => m.text)).toEqual(['m1']);
    expect(p3.nextCursor).toBeNull();
    await api(dave).get(`/conversations/${c.id}/messages`).expect(404);
    await api(dave).get(`/conversations/${c.id}`).expect(404);
    await api(dave).post(`/conversations/${c.id}/messages`, { text: 'intruder' }).expect(404);
    await api(dave).post(`/conversations/${c.id}/read`).expect(404);
  });

  it('routes messages from strangers to requests, per the recipient\'s privacy setting', async () => {
    await prisma.user.update({ where: { id: carol.id }, data: { allowMessagesFrom: 'following' } });
    const c = await direct(dave, carol);
    await send(dave, c.id, { text: 'hello stranger' });
    await send(dave, c.id, { text: 'are you there?' });
    expect((await api(carol).get('/conversations').expect(200)).body.items.map((x: any) => x.id)).not.toContain(c.id);
    const requests = (await api(carol).get('/conversations?box=requests').expect(200)).body.items;
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ id: c.id, isRequest: true, unreadCount: 2 });
    expect((await api(carol).get('/conversations/unread-count').expect(200)).body.requests).toBe(1);
    // One alert for the request, not one per message.
    expect(await prisma.notification.count({ where: { userId: carol.id, type: 'MESSAGE', targetKind: 'messageRequests' } })).toBe(1);

    const accepted = (await api(carol).post(`/conversations/${c.id}/accept`).expect(200)).body;
    expect(accepted.isRequest).toBe(false);
    expect((await api(carol).get('/conversations').expect(200)).body.items.map((x: any) => x.id)).toContain(c.id);

    // Someone Carol follows goes straight to her inbox.
    await prisma.follow.create({ data: { followerId: carol.id, followingId: bob.id, status: 'ACCEPTED' } });
    const c2 = await direct(bob, carol);
    await send(bob, c2.id, { text: 'hi Carol' });
    expect((await api(carol).get(`/conversations/${c2.id}`).expect(200)).body.isRequest).toBe(false);
  });

  it('stops a sender whose request was declined, and refuses messages when the recipient accepts none', async () => {
    await prisma.user.update({ where: { id: dave.id }, data: { allowMessagesFrom: 'following' } });
    const c = await direct(alice, dave);
    await send(alice, c.id, { text: 'request' });
    await api(alice).post(`/conversations/${c.id}/decline`).expect(400); // not a request for the sender
    await api(dave).post(`/conversations/${c.id}/decline`).expect(204);
    expect((await api(dave).get('/conversations?box=requests').expect(200)).body.items).toEqual([]);
    const refused = await api(alice).post(`/conversations/${c.id}/messages`, { text: 'again' }).expect(403);
    expect(refused.body.code).toBe('request_declined');
    // Replying yourself reopens the thread as a normal conversation.
    const reopened = await direct(dave, alice);
    expect(reopened).toMatchObject({ id: c.id, isRequest: false });
    await send(alice, c.id, { text: 'thanks' });

    await prisma.user.update({ where: { id: dave.id }, data: { allowMessagesFrom: 'none' } });
    const blocked = await api(bob).post('/conversations/direct', { userId: dave.id }).expect(403);
    expect(blocked.body.code).toBe('messages_not_allowed');
    await prisma.user.update({ where: { id: dave.id }, data: { allowMessagesFrom: 'everyone' } });
  });

  it('skips the alert for a muted thread and for someone already looking at it', async () => {
    const c = await direct(alice, bob);
    await api(bob).post(`/conversations/${c.id}/read`).expect(204);
    const before = { notes: await prisma.notification.count({ where: { userId: bob.id, type: 'MESSAGE' } }), pushes: pushes.length };

    const muted = (await api(bob).patch(`/conversations/${c.id}`, { muted: true }).expect(200)).body;
    expect(muted.muted).toBe(true);
    await send(alice, c.id, { text: 'muted one' });
    expect(pushes.length).toBe(before.pushes);
    expect((await api(bob).get(`/conversations/${c.id}`).expect(200)).body.unreadCount).toBe(1);
    expect((await api(bob).get('/conversations/unread-count').expect(200)).body.count).toBe(0); // muted threads do not badge
    await api(bob).patch(`/conversations/${c.id}`, { muted: false }).expect(200);

    const sb = await connect(bob);
    expect(await call(sb, 'conversation:focus', { conversationId: c.id })).toEqual({ ok: true });
    const live = next(sb, 'message:new');
    await send(alice, c.id, { text: 'you are looking at this' });
    await live;
    expect(pushes.length).toBe(before.pushes);
    expect(await messageNotes(bob)).toBe(before.notes);
    expect(await call(sb, 'message:read', { conversationId: c.id })).toEqual({ ok: true });
    expect((await api(bob).get(`/conversations/${c.id}`).expect(200)).body.unreadCount).toBe(0);

    expect(await call(sb, 'conversation:blur', { conversationId: c.id })).toEqual({ ok: true });
    await send(alice, c.id, { text: 'now you are not' });
    expect(pushes.length).toBe(before.pushes + 1);
    sb.disconnect();
  });

  it('relays typing to the other members only, and only for members', async () => {
    const c = await direct(alice, bob);
    const [sa, sb, sd] = await Promise.all([connect(alice), connect(bob), connect(dave)]);
    const seen = next(sb, 'typing');
    const own = during(sa, 'typing', async () => expect(await call(sa, 'typing', { conversationId: c.id, typing: true })).toEqual({ ok: true }));
    expect(await seen).toEqual({ conversationId: c.id, userId: alice.id, typing: true });
    expect(await own).toEqual([]);
    expect(await call(sd, 'typing', { conversationId: c.id, typing: true })).toEqual({ ok: false, error: 'not_a_member' });
    expect(await call(sd, 'conversation:focus', { conversationId: c.id })).toEqual({ ok: false, error: 'not_a_member' });
    expect(await call(sd, 'typing', { conversationId: 'x' })).toEqual({ ok: false, error: 'invalid_payload' });
    for (const s of [sa, sb, sd]) s.disconnect();
  });

  it('lets you delete only your own message', async () => {
    const c = await direct(alice, bob);
    const keep = await send(alice, c.id, { text: 'keep me' });
    const gone = await send(alice, c.id, { text: 'delete me' });
    await api(bob).del(`/conversations/${c.id}/messages/${gone.id}`).expect(404);
    const sb = await connect(bob);
    const deleted = next(sb, 'message:deleted');
    await api(alice).del(`/conversations/${c.id}/messages/${gone.id}`).expect(204);
    expect(await deleted).toEqual({ conversationId: c.id, messageId: gone.id });
    await api(alice).del(`/conversations/${c.id}/messages/${gone.id}`).expect(404);
    const history = (await api(bob).get(`/conversations/${c.id}/messages?limit=50`).expect(200)).body.items;
    expect(history.map((m: any) => m.id)).not.toContain(gone.id);
    expect((await api(bob).get(`/conversations/${c.id}`).expect(200)).body.lastMessage.id).toBe(keep.id);
    sb.disconnect();
  });

  it('shares rides and activities as attachments without leaking private ones', async () => {
    const c = await direct(alice, bob);
    const ride = (
      await api(alice)
        .post('/groups', {
          name: 'Shared ride',
          visibility: 'public',
          activityType: 'cycling',
          startName: 'A',
          startCoord: { latitude: 13, longitude: 80.25 },
          destinationName: 'B',
          destinationCoord: { latitude: 12.9, longitude: 80.2 },
          scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
        })
        .expect(201)
    ).body;
    const withRide = await send(alice, c.id, { attachment: { kind: 'group', groupId: ride.id } });
    expect(withRide.attachment).toMatchObject({ kind: 'group', group: { id: ride.id, name: 'Shared ride', participantCount: 1 } });
    expect(withRide.text).toBeUndefined();

    const mine = await prisma.activity.create({ data: { userId: alice.id, type: 'CYCLING', status: 'COMPLETED', visibility: 'PRIVATE', title: 'Morning loop', distanceM: 12_300, routePolyline: 'full-secret', publicRoutePolyline: null } });
    const own = await send(alice, c.id, { text: 'look', attachment: { kind: 'activity', activityId: mine.id } });
    expect(own.attachment).toMatchObject({ kind: 'activity', activity: { id: mine.id, title: 'Morning loop', distanceKm: 12.3 } });
    // Bob never receives the owner's full route.
    const forBob = (await api(bob).get(`/conversations/${c.id}/messages?limit=1`).expect(200)).body.items[0];
    expect(forBob.attachment.activity.routePreview).toEqual([]);
    expect(JSON.stringify(forBob)).not.toContain('full-secret');

    // Bob cannot pass on Alice's private activity, or a ride he cannot see.
    const refused = await api(bob).post(`/conversations/${c.id}/messages`, { attachment: { kind: 'activity', activityId: mine.id } }).expect(403);
    expect(refused.body.code).toBe('not_shareable');
    const hidden = (await api(alice).post('/groups', { name: 'Hidden', activityType: 'cycling', startName: 'A', startCoord: { latitude: 13, longitude: 80.25 }, destinationName: 'B', destinationCoord: { latitude: 12.9, longitude: 80.2 }, scheduledAt: new Date(Date.now() + 86_400_000).toISOString() }).expect(201)).body;
    await api(bob).post(`/conversations/${c.id}/messages`, { attachment: { kind: 'group', groupId: hidden.id } }).expect(400);
    await api(bob).post(`/conversations/${c.id}/messages`, { attachment: { kind: 'image', mediaId: '01900000-0000-7000-8000-000000000001' } }).expect(400);
    await api(bob).post(`/conversations/${c.id}/messages`, { attachment: { kind: 'video' } }).expect(400);
  });

  it('runs group conversations: create, add, rename, remove, leave', async () => {
    await api(alice).post('/conversations/group', { title: 'Sunday crew', memberIds: [alice.id] }).expect(400);
    const g = (await api(alice).post('/conversations/group', { title: 'Sunday crew', memberIds: [bob.id, carol.id] }).expect(201)).body;
    expect(g).toMatchObject({ kind: 'group', title: 'Sunday crew', createdById: alice.id });
    expect(g.participants).toHaveLength(3);
    expect(g.lastMessage).toMatchObject({ system: true, text: 'Group created' });

    const [sb, sc] = await Promise.all([connect(bob), connect(carol)]);
    const forB = next(sb, 'message:new', (p) => p.conversationId === g.id);
    const forC = next(sc, 'message:new', (p) => p.conversationId === g.id);
    const m = await send(alice, g.id, { text: 'hello all' });
    expect((await forB).message.id).toBe(m.id);
    expect((await forC).message.id).toBe(m.id);

    await api(bob).post(`/conversations/${g.id}/members`, { memberIds: [dave.id] }).expect(403);
    await api(bob).patch(`/conversations/${g.id}`, { title: 'Renamed by Bob' }).expect(200);
    const grown = (await api(alice).post(`/conversations/${g.id}/members`, { memberIds: [dave.id] }).expect(200)).body;
    expect(grown.participants).toHaveLength(4);
    expect(grown.title).toBe('Renamed by Bob');

    await api(bob).del(`/conversations/${g.id}/members/${dave.id}`).expect(403);
    await api(alice).del(`/conversations/${g.id}/members/${dave.id}`).expect(204);
    await api(dave).get(`/conversations/${g.id}`).expect(404);

    await api(carol).post(`/conversations/${g.id}/leave`).expect(204);
    await api(carol).get(`/conversations/${g.id}/messages`).expect(404);
    const afterLeave = await during(sc, 'message:new', () => send(alice, g.id, { text: 'carol is gone' }));
    expect(afterLeave.filter((p) => p.conversationId === g.id)).toEqual([]);
    expect((await api(alice).get(`/conversations/${g.id}`).expect(200)).body.participants).toHaveLength(2);

    // Direct and ride chats cannot be left this way.
    const d = await direct(alice, bob);
    await api(alice).post(`/conversations/${d.id}/leave`).expect(400);
    await api(alice).patch(`/conversations/${d.id}`, { title: 'nope' }).expect(400);
    sb.disconnect();
    sc.disconnect();
  });

  it('blocks messages both ways after a block', async () => {
    const c = await direct(alice, bob);
    await api(bob).post(`/users/${alice.id}/block`).expect(200);
    expect((await api(alice).post(`/conversations/${c.id}/messages`, { text: 'still there?' }).expect(403)).body.code).toBe('blocked');
    expect((await api(bob).post(`/conversations/${c.id}/messages`, { text: 'no' }).expect(403)).body.code).toBe('blocked');
    await api(alice).post('/conversations/direct', { userId: bob.id }).expect(404);
    expect((await api(bob).get('/conversations').expect(200)).body.items.map((x: any) => x.id)).not.toContain(c.id);
    expect((await api(alice).get('/conversations').expect(200)).body.items.map((x: any) => x.id)).not.toContain(c.id);
  });
});
