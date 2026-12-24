import { EventEmitter2 } from '@nestjs/event-emitter';
// Types only: importing app code here would read the environment before the test database exists.
import type { PrismaService } from '../src/common/prisma/prisma.service.js';
import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

const START = { latitude: 13.0, longitude: 80.25 };
const DEST = { latitude: 12.62, longitude: 80.19 };
const MID = { latitude: 12.81, longitude: 80.22 };

describe('Group rides (REST)', () => {
  let t: TestApp;
  let prisma: PrismaService;
  let organiser: TestUser, rider: TestUser, guest: TestUser, outsider: TestUser, extra: TestUser;

  const ride = (over: Record<string, unknown> = {}) => ({
    name: 'Coast ride',
    description: 'Easy pace',
    activityType: 'motorcycle',
    startName: 'Chennai',
    startCoord: START,
    destinationName: 'Mahabalipuram',
    destinationCoord: DEST,
    scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
    ...over,
  });
  const create = async (u: TestUser, over: Record<string, unknown> = {}) => (await t.http.post('/api/v1/groups').set('Authorization', u.bearer).send(ride(over)).expect(201)).body;
  const get = (u: TestUser, id: string) => t.http.get(`/api/v1/groups/${id}`).set('Authorization', u.bearer);
  const post = (u: TestUser, path: string, body: unknown = {}) => t.http.post(`/api/v1/groups/${path}`).set('Authorization', u.bearer).send(body as object);
  const notifications = (u: TestUser, type: string) => prisma.notification.count({ where: { userId: u.id, type: type as never } });

  beforeAll(async () => {
    t = await createTestApp();
    prisma = t.get((await import('../src/common/prisma/prisma.service.js')).PrismaService);
    [organiser, rider, guest, outsider, extra] = await Promise.all([createUser(t), createUser(t), createUser(t), createUser(t), createUser(t)]);
  });
  afterAll(() => t.close());

  it('requires sign-in and validates the body', async () => {
    await t.http.get('/api/v1/groups').expect(401);
    await t.http.post('/api/v1/groups').set('Authorization', organiser.bearer).send({ name: 'x' }).expect(400);
    await t.http.post('/api/v1/groups').set('Authorization', organiser.bearer).send(ride({ startCoord: { latitude: 200, longitude: 0 } })).expect(400);
  });

  it('creates a ride with a route, checkpoints, an invite code and its own chat', async () => {
    const g = await create(organiser, { checkpoints: [{ name: 'Tea stop', coord: MID, plannedStopMin: 15 }], vehicle: 'RE Himalayan' });
    expect(g).toMatchObject({
      name: 'Coast ride',
      activityType: 'motorcycle',
      status: 'upcoming',
      visibility: 'private',
      participantLimit: 20,
      participantCount: 1,
      startCoord: START,
      destinationCoord: DEST,
      joinRequests: [],
      cover: null,
      myMembership: { role: 'organiser', status: 'joined', sharingLocation: false },
    });
    expect(g.organiser.id).toBe(organiser.id);
    expect(g.inviteCode).toMatch(/^[A-Z2-9]{8}$/);
    expect(g.participants).toHaveLength(1);
    expect(g.participants[0]).toMatchObject({ role: 'organiser', status: 'ready', vehicle: 'RE Himalayan' });
    // No Google key in tests: the route is the straight line through the checkpoint (about 42.7 km).
    expect(g.route).toEqual([START, MID, DEST]);
    expect(g.distanceKm).toBeGreaterThan(42);
    expect(g.distanceKm).toBeLessThan(44);
    expect(g.checkpoints).toHaveLength(1);
    expect(g.checkpoints[0]).toMatchObject({ name: 'Tea stop', coord: MID, plannedStopMin: 15, routeIndex: 1 });
    expect(g.checkpoints[0].distanceKm).toBeGreaterThan(20);

    const geo = await prisma.$queryRaw<{ n: number }[]>`SELECT ST_NPoints(route)::int AS n FROM groups WHERE id = ${g.id}::uuid`;
    expect(geo[0]!.n).toBe(3);

    const chat = await t.http.get(`/api/v1/conversations/${g.conversationId}`).set('Authorization', organiser.bearer).expect(200);
    expect(chat.body).toMatchObject({ kind: 'ride', title: 'Coast ride', groupId: g.id });
    expect(chat.body.participants.map((p: any) => p.id)).toEqual([organiser.id]);
  });

  it('keeps a private ride hidden, and shows public rides in discover', async () => {
    const priv = await create(organiser, { name: 'Private one' });
    const pub = await create(organiser, { name: 'Public one', visibility: 'public' });
    await get(outsider, priv.id).expect(404);
    const seen = await get(outsider, pub.id).expect(200);
    expect(seen.body).toMatchObject({ myMembership: null, inviteCode: '', conversationId: '' });

    const discover = await t.http.get('/api/v1/groups?scope=discover').set('Authorization', outsider.bearer).expect(200);
    const names = discover.body.items.map((g: any) => g.name);
    expect(names).toContain('Public one');
    expect(names).not.toContain('Private one');
    // You do not discover rides you are already in.
    const own = await t.http.get('/api/v1/groups?scope=discover').set('Authorization', organiser.bearer).expect(200);
    expect(own.body.items).toEqual([]);

    const mine = await t.http.get('/api/v1/groups?scope=mine&limit=2').set('Authorization', organiser.bearer).expect(200);
    expect(mine.body.items).toHaveLength(2);
    expect(mine.body.nextCursor).toBeTruthy();
    const page2 = await t.http.get(`/api/v1/groups?scope=mine&limit=2&cursor=${encodeURIComponent(mine.body.nextCursor)}`).set('Authorization', organiser.bearer).expect(200);
    expect(page2.body.items).toHaveLength(1);
    expect(new Set([...mine.body.items, ...page2.body.items].map((g: any) => g.id)).size).toBe(3);
    const none = await t.http.get('/api/v1/groups?scope=mine&status=completed').set('Authorization', organiser.bearer).expect(200);
    expect(none.body.items).toEqual([]);
  });

  it('lets someone preview and join with the invite code, and puts them in the ride chat', async () => {
    const g = await create(organiser);
    await post(rider, 'join', { code: 'ZZZZ9999' }).expect(404);
    const preview = await t.http.get(`/api/v1/groups/by-code/${g.inviteCode.toLowerCase()}`).set('Authorization', rider.bearer).expect(200);
    expect(preview.body).toMatchObject({ id: g.id, myMembership: null });

    const joined = await post(rider, 'join', { code: g.inviteCode, vehicle: 'KTM 390' }).expect(200);
    expect(joined.body.participantCount).toBe(2);
    expect(joined.body.myMembership).toMatchObject({ role: 'member', status: 'joined' });
    expect(joined.body.conversationId).toBe(g.conversationId);
    // Joining twice changes nothing.
    expect((await post(rider, 'join', { code: g.inviteCode }).expect(200)).body.participantCount).toBe(2);

    const history = await t.http.get(`/api/v1/conversations/${g.conversationId}/messages`).set('Authorization', rider.bearer).expect(200);
    expect(history.body.items[0]).toMatchObject({ system: true, senderId: '' });
    expect(history.body.items[0].text).toMatch(/joined the ride/);
    expect(await notifications(organiser, 'GROUP_UPDATE')).toBeGreaterThanOrEqual(1);
  });

  it('handles invitations: invite, accept, decline, and no invites across a block', async () => {
    const g = await create(organiser);
    await post(rider, `${g.id}/invites`, { userIds: [guest.id] }).expect(404); // not visible to a stranger
    const invited = await post(organiser, `${g.id}/invites`, { userIds: [rider.id, guest.id] }).expect(200);
    expect(invited.body.invited.map((u: any) => u.id).sort()).toEqual([rider.id, guest.id].sort());
    expect(invited.body.participantCount).toBe(1);
    expect(await notifications(guest, 'GROUP_INVITE')).toBe(1);

    const inbox = await t.http.get('/api/v1/groups?scope=invites').set('Authorization', guest.bearer).expect(200);
    expect(inbox.body.items.map((x: any) => x.id)).toEqual([g.id]);
    expect(inbox.body.items[0].myMembership.status).toBe('invited');
    expect(inbox.body.items[0].inviteCode).toBe('');

    const accepted = await post(guest, `${g.id}/invite/accept`, { vehicle: 'Duke' }).expect(200);
    expect(accepted.body.myMembership.status).toBe('joined');
    await post(guest, `${g.id}/invite/accept`).expect(409);

    await post(rider, `${g.id}/invite/decline`).expect(204);
    await get(rider, g.id).expect(404);
    await post(outsider, `${g.id}/invite/accept`).expect(404);

    await t.http.post(`/api/v1/users/${organiser.id}/block`).set('Authorization', extra.bearer).expect((r) => expect(r.status).toBeLessThan(300));
    await post(organiser, `${g.id}/invites`, { userIds: [extra.id] }).expect(400);
    await t.http.delete(`/api/v1/users/${organiser.id}/block`).set('Authorization', extra.bearer).expect((r) => expect(r.status).toBeLessThan(300));
  });

  it('handles join requests on a public ride', async () => {
    const g = await create(organiser, { visibility: 'public' });
    const asked = await post(rider, `${g.id}/requests`, { message: 'Can I come?', vehicle: 'KTM' }).expect(200);
    expect(asked.body.myMembership.status).toBe('requested');
    expect(asked.body.joinRequests).toEqual([]); // only the organiser sees requests
    expect(await notifications(organiser, 'JOIN_REQUEST')).toBe(1);
    await post(guest, `${g.id}/requests`).expect(200);
    await post(outsider, `${g.id}/requests`).expect(200);

    const view = await get(organiser, g.id).expect(200);
    expect(view.body.joinRequests).toHaveLength(3);
    const reqOf = (u: TestUser) => view.body.joinRequests.find((r: any) => r.user.id === u.id);
    expect(reqOf(rider)).toMatchObject({ message: 'Can I come?' });

    await post(rider, `${g.id}/requests/${reqOf(rider).id}/approve`).expect(403);
    const approved = await post(organiser, `${g.id}/requests/${reqOf(rider).id}/approve`).expect(200);
    expect(approved.body.participants.map((p: any) => p.user.id)).toContain(rider.id);
    const declined = await post(organiser, `${g.id}/requests/${reqOf(guest).id}/decline`).expect(200);
    expect(declined.body.joinRequests).toHaveLength(1);
    await t.http.delete(`/api/v1/groups/${g.id}/requests/mine`).set('Authorization', outsider.bearer).expect(204);
    expect((await get(organiser, g.id)).body.joinRequests).toEqual([]);
    expect((await get(rider, g.id)).body.myMembership.status).toBe('joined');
  });

  it('enforces the participant limit', async () => {
    const g = await create(organiser, { participantLimit: 2 });
    await post(rider, 'join', { code: g.inviteCode }).expect(200);
    const full = await post(guest, 'join', { code: g.inviteCode }).expect(409);
    expect(full.body.code).toBe('group_full');
    await t.http.patch(`/api/v1/groups/${g.id}`).set('Authorization', organiser.bearer).send({ participantLimit: 1 }).expect(400);
    await t.http.patch(`/api/v1/groups/${g.id}`).set('Authorization', organiser.bearer).send({ participantLimit: 3 }).expect(200);
    await post(guest, 'join', { code: g.inviteCode }).expect(200);
  });

  it('lets only the organiser edit, and tells members when the time changes', async () => {
    const g = await create(organiser);
    await post(rider, 'join', { code: g.inviteCode }).expect(200);
    await t.http.patch(`/api/v1/groups/${g.id}`).set('Authorization', rider.bearer).send({ name: 'Hijacked' }).expect(403);
    const before = await notifications(rider, 'GROUP_UPDATE');
    const when = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const updated = await t.http
      .patch(`/api/v1/groups/${g.id}`)
      .set('Authorization', organiser.bearer)
      .send({ name: 'Coast ride v2', scheduledAt: when, destinationName: 'Pondicherry', destinationCoord: { latitude: 11.93, longitude: 79.83 } })
      .expect(200);
    expect(updated.body).toMatchObject({ name: 'Coast ride v2', scheduledAt: when, destinationName: 'Pondicherry' });
    expect(updated.body.distanceKm).toBeGreaterThan(100);
    expect(await notifications(rider, 'GROUP_UPDATE')).toBe(before + 1);
    const chat = await t.http.get(`/api/v1/conversations/${g.conversationId}`).set('Authorization', rider.bearer).expect(200);
    expect(chat.body.title).toBe('Coast ride v2');
    await t.http.patch(`/api/v1/groups/${g.id}/membership`).set('Authorization', rider.bearer).send({ vehicle: 'Interceptor' }).expect(200);
    expect((await get(organiser, g.id)).body.participants.find((p: any) => p.user.id === rider.id).vehicle).toBe('Interceptor');
  });

  it('lets a member leave and the organiser remove someone; removed people cannot rejoin', async () => {
    const g = await create(organiser);
    await post(rider, 'join', { code: g.inviteCode }).expect(200);
    await post(guest, 'join', { code: g.inviteCode }).expect(200);
    expect((await post(organiser, `${g.id}/leave`).expect(409)).body.code).toBe('organiser_cannot_leave');

    await post(rider, `${g.id}/leave`).expect(204);
    await get(rider, g.id).expect(404);
    await t.http.get(`/api/v1/conversations/${g.conversationId}`).set('Authorization', rider.bearer).expect(404);
    // Leaving is not a ban: the code still works.
    await post(rider, 'join', { code: g.inviteCode }).expect(200);
    await t.http.get(`/api/v1/conversations/${g.conversationId}`).set('Authorization', rider.bearer).expect(200);

    await t.http.delete(`/api/v1/groups/${g.id}/members/${guest.id}`).set('Authorization', rider.bearer).expect(403);
    await t.http.delete(`/api/v1/groups/${g.id}/members/${guest.id}`).set('Authorization', organiser.bearer).expect(204);
    expect((await get(organiser, g.id)).body.participantCount).toBe(2);
    expect((await post(guest, 'join', { code: g.inviteCode }).expect(403)).body.code).toBe('removed');
    await t.http.get(`/api/v1/conversations/${g.conversationId}`).set('Authorization', guest.bearer).expect(404);
  });

  it('runs the lifecycle: start, finish with a summary built from recorded activities', async () => {
    const g = await create(organiser);
    await post(rider, 'join', { code: g.inviteCode }).expect(200);
    await post(rider, `${g.id}/start`).expect(403);
    await post(organiser, `${g.id}/finish`).expect(409);
    const started = await post(organiser, `${g.id}/start`).expect(200);
    expect(started.body.status).toBe('live');
    expect(started.body.startedAt).toBeTruthy();
    await post(organiser, `${g.id}/start`).expect(409);
    // Once under way only the destination can change, and it needs a name.
    const patchRide = (u: TestUser, body: Record<string, unknown>) => t.http.patch(`/api/v1/groups/${g.id}`).set('Authorization', u.bearer).send(body);
    await patchRide(organiser, { startCoord: MID, startName: 'Elsewhere' }).expect(409);
    await patchRide(organiser, { destinationCoord: MID, checkpoints: [] }).expect(409);
    await patchRide(organiser, { destinationCoord: MID }).expect(400);
    await patchRide(rider, { destinationCoord: MID, destinationName: 'Kovalam' }).expect(403);
    const before = await notifications(rider, 'GROUP_UPDATE');
    const moved = await patchRide(organiser, { destinationCoord: MID, destinationName: 'Kovalam' }).expect(200);
    expect(moved.body).toMatchObject({ status: 'live', destinationName: 'Kovalam', destinationCoord: MID, startCoord: START });
    expect(moved.body.route).toEqual([START, MID]);
    expect(await notifications(rider, 'GROUP_UPDATE')).toBe(before + 1);
    await t.http.delete(`/api/v1/groups/${g.id}`).set('Authorization', organiser.bearer).expect(409);
    const live = await t.http.get('/api/v1/groups?scope=mine&status=live').set('Authorization', rider.bearer).expect(200);
    expect(live.body.items.map((x: any) => x.id)).toEqual([g.id]);

    // Each participant recorded their own activity during the ride.
    const activity = (u: TestUser, distanceM: number, visibility: 'PUBLIC' | 'PRIVATE') =>
      prisma.activity.create({
        data: { userId: u.id, type: 'MOTORCYCLE', status: 'COMPLETED', visibility, groupId: g.id, title: 'Ride', distanceM, movingSec: 3600, elapsedSec: 4000, avgSpeedKmh: distanceM / 1000, maxSpeedKmh: 88, startedAt: new Date(), endedAt: new Date() },
      });
    const mine = await activity(organiser, 42_000, 'PUBLIC');
    const theirs = await activity(rider, 41_500, 'PRIVATE');
    const events = t.get<EventEmitter2>(EventEmitter2);
    await events.emitAsync('activity.completed', { activityId: mine.id, userId: organiser.id, groupId: g.id });
    await events.emitAsync('activity.completed', { activityId: theirs.id, userId: rider.id, groupId: g.id });
    await events.emitAsync('activity.completed', { activityId: theirs.id, userId: outsider.id, groupId: g.id }); // not a member: ignored

    const finished = await post(organiser, `${g.id}/finish`).expect(200);
    expect(finished.body.status).toBe('completed');
    expect(finished.body.participants.find((p: any) => p.user.id === organiser.id).activityId).toBe(mine.id);
    const done = finished.body.completion;
    expect(done.endedAt).toBeTruthy();
    expect(done.durationSec).toBeGreaterThanOrEqual(0);
    expect(done.timeline.map((e: any) => e.kind)).toEqual(['start', 'finish']);
    // The rider's activity is private: the organiser's summary leaves it out.
    expect(done.participantSummaries).toEqual([{ participantId: finished.body.myMembership.participantId, activityId: mine.id, distanceKm: 42, movingSec: 3600, avgSpeedKmh: 42, maxSpeedKmh: 88 }]);
    expect(done.distanceKm).toBe(42);

    const forRider = (await get(rider, g.id).expect(200)).body.completion.participantSummaries;
    expect(forRider).toHaveLength(2);
    expect(forRider.find((s: any) => s.activityId === theirs.id).distanceKm).toBe(41.5);

    await post(organiser, `${g.id}/finish`).expect(409);
    await post(organiser, `${g.id}/cancel`).expect(409);
    await post(guest, 'join', { code: g.inviteCode }).expect(409);
    const completed = await t.http.get('/api/v1/groups?scope=mine&status=completed').set('Authorization', rider.bearer).expect(200);
    expect(completed.body.items.map((x: any) => x.id)).toEqual([g.id]);
  });

  it('cancels and deletes a ride', async () => {
    const g = await create(organiser, { visibility: 'public' });
    await post(rider, 'join', { code: g.inviteCode }).expect(200);
    await post(rider, `${g.id}/cancel`).expect(403);
    const cancelled = await post(organiser, `${g.id}/cancel`).expect(200);
    expect(cancelled.body.status).toBe('cancelled');
    await post(outsider, `${g.id}/requests`).expect(409);
    await t.http.delete(`/api/v1/groups/${g.id}`).set('Authorization', rider.bearer).expect(403);
    await t.http.delete(`/api/v1/groups/${g.id}`).set('Authorization', organiser.bearer).expect(204);
    await get(organiser, g.id).expect(404);
    await get(rider, g.id).expect(404);
  });

  it('leaves no trace of a deleted ride in notifications or the inbox', async () => {
    const g = await create(organiser);
    await post(rider, 'join', { code: g.inviteCode }).expect(200);
    const inbox = async (u: typeof rider) =>
      (await t.http.get('/api/v1/conversations').set('Authorization', u.bearer).expect(200)).body.items.map((c: any) => c.id);
    const rideNotifications = async (u: typeof rider) =>
      (await t.http.get('/api/v1/notifications').set('Authorization', u.bearer).expect(200)).body.items.filter(
        (n: any) => n.target?.groupId === g.id || n.target?.id === g.id,
      ).length;
    expect(await inbox(rider)).toContain(g.conversationId);
    expect(await rideNotifications(organiser)).toBeGreaterThanOrEqual(1);

    await post(organiser, `${g.id}/cancel`).expect(200);
    await t.http.delete(`/api/v1/groups/${g.id}`).set('Authorization', organiser.bearer).expect(204);

    expect(await inbox(rider)).not.toContain(g.conversationId);
    expect(await inbox(organiser)).not.toContain(g.conversationId);
    expect(await rideNotifications(organiser)).toBe(0);
  });
});
