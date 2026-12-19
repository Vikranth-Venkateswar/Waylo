import { createHmac, randomUUID } from 'node:crypto';
import { createTestApp, createUser, type TestApp, type TestUser } from './utils/app.js';

/**
 * Activities / GPS engine, end to end against the real database.
 * Every track here is synthetic and deterministic (no randomness), so the
 * expected distance and times are known exactly.
 */

const M_PER_DEG_LAT = 111_194.93; // matches haversine with R = 6 371 008.8 m closely enough for 1 % checks
const BASE = { lat: 12.9, lng: 80.1 };

interface P {
  seq: number;
  t: number;
  lat: number;
  lng: number;
  acc: number;
  speed?: number;
  alt?: number;
  altAcc?: number;
  paused?: boolean;
}

/** Builds a track heading due north from BASE. */
class Track {
  points: P[] = [];
  private seq = 0;
  private northM = 0;
  constructor(
    private t: number,
    private readonly opts: { alt?: (northM: number) => number } = {},
  ) {}

  private push(speed: number, extra: Partial<P> = {}) {
    const p: P = { seq: this.seq++, t: this.t, lat: BASE.lat + this.northM / M_PER_DEG_LAT, lng: BASE.lng, acc: 5, speed, ...extra };
    if (this.opts.alt) {
      p.alt = this.opts.alt(this.northM);
      p.altAcc = 4;
    }
    this.points.push(p);
    return this;
  }

  /** Move north at `mps` for `sec` seconds, one fix per `step` seconds. */
  move(sec: number, mps: number, step = 1) {
    if (this.points.length === 0) this.push(mps);
    for (let s = 0; s < sec; s += step) {
      this.t += step * 1000;
      this.northM += mps * step;
      this.push(mps);
    }
    return this;
  }

  /** Stand still, one fix every 5 s. */
  stay(sec: number) {
    for (let s = 0; s < sec; s += 5) {
      this.t += 5000;
      this.push(0);
    }
    return this;
  }

  /** The user pressed pause, waited, and resumed: two flagged markers at the same place. */
  pause(sec: number) {
    this.t += 1000;
    this.push(0, { paused: true });
    this.t += sec * 1000;
    this.push(0, { paused: true });
    return this;
  }

  get endT() {
    return this.t;
  }
  get distanceM() {
    return this.northM;
  }
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const northOfBaseM = (p: { latitude: number }) => (p.latitude - BASE.lat) * M_PER_DEG_LAT;

describe('Activities and GPS engine (e2e)', () => {
  let t: TestApp;
  let owner: TestUser;
  let follower: TestUser;
  let stranger: TestUser;
  let prisma: InstanceType<typeof import('../src/common/prisma/prisma.service.js').PrismaService>;
  let processing: InstanceType<typeof import('../src/modules/activities/processing.service.js').ActivityProcessingService>;
  let maps: InstanceType<typeof import('../src/modules/maps/maps.service.js').MapsService>;
  const completedEvents: Record<string, unknown>[] = [];

  const api = (user: TestUser) => ({
    post: (path: string, body?: unknown) => t.http.post(`/api/v1${path}`).set('Authorization', user.bearer).send(body as object),
    patch: (path: string, body?: unknown) => t.http.patch(`/api/v1${path}`).set('Authorization', user.bearer).send(body as object),
    get: (path: string) => t.http.get(`/api/v1${path}`).set('Authorization', user.bearer),
    del: (path: string) => t.http.delete(`/api/v1${path}`).set('Authorization', user.bearer),
  });

  async function upload(user: TestUser, id: string, points: P[], size = 500) {
    let inserted = 0;
    for (let i = 0; i < points.length; i += size) {
      const res = await api(user).post(`/activities/${id}/points`, { points: points.slice(i, i + size) }).expect(200);
      inserted += res.body.inserted;
    }
    return inserted;
  }

  /** create → start → upload → finish, the way a device that was offline the whole time does it. */
  async function record(user: TestUser, type: string, track: Track, extra: Record<string, unknown> = {}) {
    const created = await api(user).post('/activities', { clientId: randomUUID(), type, ...extra }).expect(201);
    const id: string = created.body.id;
    await api(user).post(`/activities/${id}/start`, { at: track.points[0]!.t }).expect(200);
    await upload(user, id, track.points);
    const done = await api(user).post(`/activities/${id}/finish`, { at: track.endT }).expect(200);
    return done.body;
  }

  beforeAll(async () => {
    t = await createTestApp();
    const { PrismaService } = await import('../src/common/prisma/prisma.service.js');
    const { ActivityProcessingService } = await import('../src/modules/activities/processing.service.js');
    const { MapsService } = await import('../src/modules/maps/maps.service.js');
    const { EventEmitter2 } = await import('@nestjs/event-emitter');
    prisma = t.get(PrismaService);
    processing = t.get(ActivityProcessingService);
    maps = t.get(MapsService);
    t.get<InstanceType<typeof EventEmitter2>>(EventEmitter2).on('activity.completed', (e: Record<string, unknown>) => completedEvents.push(e));
    owner = await createUser(t);
    follower = await createUser(t);
    stranger = await createUser(t);
    await prisma.follow.create({ data: { followerId: follower.id, followingId: owner.id, status: 'ACCEPTED' } });
  });
  afterAll(async () => {
    await t.close();
  });

  /* ───────────── lifecycle ───────────── */

  describe('lifecycle', () => {
    it('requires sign-in', async () => {
      await t.http.post('/api/v1/activities').send({ type: 'running' }).expect(401);
      await t.http.get('/api/v1/activities/feed').expect(401);
    });

    it('validates the body', async () => {
      await api(owner).post('/activities', { type: 'skateboarding' }).expect(400);
      await api(owner).post('/activities', {}).expect(400);
    });

    it('creates idempotently on clientId', async () => {
      const clientId = randomUUID();
      const a = await api(owner).post('/activities', { clientId, type: 'running', title: 'Idempotent' }).expect(201);
      expect(a.body.status).toBe('ready');
      expect(a.body.isOwner).toBe(true);
      expect(a.body.visibility).toBe('followers'); // the user's default
      const b = await api(owner).post('/activities', { clientId, type: 'running', title: 'Idempotent' }).expect(200);
      expect(b.body.id).toBe(a.body.id);
      // The same clientId from another user is a different activity.
      const c = await api(stranger).post('/activities', { clientId, type: 'running' }).expect(201);
      expect(c.body.id).not.toBe(a.body.id);
      expect(await prisma.activity.count({ where: { clientId } })).toBe(2);
      await api(owner).post(`/activities/${a.body.id}/discard`).expect(200);
      await api(stranger).post(`/activities/${c.body.id}/discard`).expect(200);
    });

    it('survives two identical create calls racing', async () => {
      const clientId = randomUUID();
      const [a, b] = await Promise.all([api(owner).post('/activities', { clientId, type: 'walking' }), api(owner).post('/activities', { clientId, type: 'walking' })]);
      expect([200, 201]).toContain(a.status);
      expect([200, 201]).toContain(b.status);
      expect(a.body.id).toBe(b.body.id);
      expect(await prisma.activity.count({ where: { userId: owner.id, clientId } })).toBe(1);
      await api(owner).post(`/activities/${a.body.id}/discard`).expect(200);
    });

    it('walks draft → ready → recording ⇄ paused → completed, and repeated calls are harmless', async () => {
      const a = await api(owner).post('/activities', { type: 'walking', draft: true }).expect(201);
      const id = a.body.id;
      expect(a.body.status).toBe('draft');
      const step = async (action: string, expected: string) => {
        const res = await api(owner).post(`/activities/${id}/${action}`).expect(200);
        expect(res.body.status).toBe(expected);
      };
      await step('ready', 'ready');
      await step('start', 'recording');
      await step('start', 'recording'); // retry
      expect((await api(owner).get('/activities/active').expect(200)).body.activity.id).toBe(id);
      await step('pause', 'paused');
      await step('pause', 'paused');
      await step('resume', 'recording');
      await step('pause', 'paused');
      await step('finish', 'completed'); // finishing while paused is allowed
      await step('finish', 'completed');
      expect((await api(owner).get('/activities/active').expect(200)).body.activity).toBeNull();
    });

    it('lets the rider set, change and clear the destination while recording', async () => {
      const nandi = { name: 'Nandi Hills', latitude: 13.37, longitude: 77.68 };
      const created = await api(owner).post('/activities', { type: 'motorcycle', destination: nandi }).expect(201);
      const id = created.body.id;
      expect(created.body.destination).toEqual(nandi);
      await api(owner).post(`/activities/${id}/start`).expect(200);
      const skandagiri = { name: 'Skandagiri', latitude: 13.42, longitude: 77.68 };
      expect((await api(owner).patch(`/activities/${id}`, { destination: skandagiri }).expect(200)).body.destination).toEqual(skandagiri);
      expect((await api(owner).patch(`/activities/${id}`, { destination: null }).expect(200)).body.destination).toBeUndefined();
      await api(owner).patch(`/activities/${id}`, { destination: { name: '', latitude: 99, longitude: 0 } }).expect(400);
      // Only the owner can change it.
      await api(stranger).patch(`/activities/${id}`, { destination: nandi }).expect(404);
      await api(owner).post(`/activities/${id}/discard`).expect(200);
    });

    it('rejects invalid transitions with 409', async () => {
      const draft = (await api(owner).post('/activities', { type: 'cycling', draft: true }).expect(201)).body.id;
      const expect409 = async (id: string, action: string) => {
        const res = await api(owner).post(`/activities/${id}/${action}`).expect(409);
        expect(res.body.code).toBe('invalid_transition');
      };
      await expect409(draft, 'start'); // a draft must be made ready first
      await expect409(draft, 'pause');
      await expect409(draft, 'finish');
      await api(owner).post(`/activities/${draft}/ready`).expect(200);
      await expect409(draft, 'pause');
      await expect409(draft, 'resume');
      await expect409(draft, 'finish');
      await api(owner).post(`/activities/${draft}/start`).expect(200);
      await api(owner).post(`/activities/${draft}/resume`).expect(200); // already recording: a harmless repeat
      await expect409(draft, 'ready');
      await api(owner).post(`/activities/${draft}/finish`).expect(200);
      for (const action of ['start', 'pause', 'resume', 'discard', 'ready']) await expect409(draft, action);

      const gone = (await api(owner).post('/activities', { type: 'cycling' }).expect(201)).body.id;
      await api(owner).post(`/activities/${gone}/discard`).expect(200);
      await api(owner).post(`/activities/${gone}/discard`).expect(200); // retry
      for (const action of ['start', 'pause', 'resume', 'finish', 'ready']) await expect409(gone, action);
      const pts = await api(owner).post(`/activities/${gone}/points`, { points: [{ seq: 0, t: Date.now(), lat: 12.9, lng: 80.1 }] }).expect(409);
      expect(pts.body.code).toBe('not_recording');
    });

    it('allows only one recording at a time per user', async () => {
      const one = (await api(owner).post('/activities', { type: 'running' }).expect(201)).body.id;
      const two = (await api(owner).post('/activities', { type: 'running' }).expect(201)).body.id;
      await api(owner).post(`/activities/${one}/start`).expect(200);
      const res = await api(owner).post(`/activities/${two}/start`).expect(409);
      expect(res.body.code).toBe('activity_in_progress');
      expect(res.body.activityId).toBe(one);
      await api(owner).post(`/activities/${one}/discard`).expect(200);
      await api(owner).post(`/activities/${two}/start`).expect(200);
      await api(owner).post(`/activities/${two}/discard`).expect(200);
    });

    it("hides other people's activities from every write route", async () => {
      const id = (await api(owner).post('/activities', { type: 'running' }).expect(201)).body.id;
      await api(stranger).post(`/activities/${id}/start`).expect(404);
      await api(stranger).post(`/activities/${id}/points`, { points: [{ seq: 0, t: Date.now(), lat: 12.9, lng: 80.1 }] }).expect(404);
      await api(stranger).patch(`/activities/${id}`, { title: 'mine now' }).expect(404);
      await api(stranger).del(`/activities/${id}`).expect(404);
      await api(stranger).get(`/activities/${id}`).expect(404); // not completed: invisible to others
      await api(owner).post(`/activities/${id}/discard`).expect(200);
    });
  });

  /* ───────────── upload protocol ───────────── */

  describe('sample upload', () => {
    it('is idempotent: retried and overlapping batches never duplicate a sample', async () => {
      const track = new Track(Date.now() - 2 * HOUR).move(600, 3);
      const id = (await api(owner).post('/activities', { type: 'running' }).expect(201)).body.id;
      await api(owner).post(`/activities/${id}/start`, { at: track.points[0]!.t }).expect(200);
      const first = track.points.slice(0, 300);
      const r1 = await api(owner).post(`/activities/${id}/points`, { points: first }).expect(200);
      expect(r1.body).toMatchObject({ received: 300, inserted: 300, duplicates: 0, lastSeq: 299, status: 'recording', reprocessed: false });
      // The response was lost and the device sends the batch again.
      const r2 = await api(owner).post(`/activities/${id}/points`, { points: first }).expect(200);
      expect(r2.body).toMatchObject({ received: 300, inserted: 0, duplicates: 300, lastSeq: 299 });
      // A batch that overlaps what the server already has.
      const r3 = await api(owner).post(`/activities/${id}/points`, { points: track.points.slice(250, 601) }).expect(200);
      expect(r3.body).toMatchObject({ received: 351, inserted: 301, duplicates: 50, lastSeq: 600 });
      // The same sequence number twice inside one batch is stored once.
      const dup = { ...track.points[600]!, seq: 601, t: track.endT + 1000 };
      const r4 = await api(owner).post(`/activities/${id}/points`, { points: [dup, dup] }).expect(200);
      expect(r4.body).toMatchObject({ received: 2, inserted: 1, duplicates: 1, lastSeq: 601 });
      expect(await prisma.activityPoint.count({ where: { activityId: id } })).toBe(602);
      const mine = await api(owner).get(`/activities/${id}`).expect(200);
      expect(mine.body.pointCount).toBe(602);
      expect(mine.body.lastClientSeq).toBe(601);
      await api(owner).post(`/activities/${id}/discard`).expect(200);
    });

    it('accepts 1000 samples in a batch and refuses 1001', async () => {
      const id = (await api(owner).post('/activities', { type: 'cycling' }).expect(201)).body.id;
      await api(owner).post(`/activities/${id}/start`).expect(200);
      const t0 = Date.now() - HOUR;
      const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ seq: i, t: t0 + i * 1000, lat: 12.9 + i * 0.00004, lng: 80.1 }));
      await api(owner).post(`/activities/${id}/points`, { points: mk(1001) }).expect(400);
      expect(await prisma.activityPoint.count({ where: { activityId: id } })).toBe(0);
      const ok = await api(owner).post(`/activities/${id}/points`, { points: mk(1000) }).expect(200);
      expect(ok.body.inserted).toBe(1000);
      await api(owner).post(`/activities/${id}/points`, { points: [] }).expect(400);
      await api(owner).post(`/activities/${id}/points`, { points: [{ seq: 5000, t: t0, lat: 95, lng: 80 }] }).expect(400);
      await api(owner).post(`/activities/${id}/discard`).expect(200);
    });

    it('gives the same result when batches arrive out of order and shuffled', async () => {
      const mkTrack = () => new Track(Date.now() - 5 * HOUR).move(1500, 3);
      const inOrder = await record(owner, 'running', mkTrack(), { title: 'in order' });

      const track = mkTrack();
      const id = (await api(owner).post('/activities', { type: 'running', title: 'shuffled' }).expect(201)).body.id;
      await api(owner).post(`/activities/${id}/start`, { at: track.points[0]!.t }).expect(200);
      const batches = [track.points.slice(1000), track.points.slice(0, 500), track.points.slice(500, 1000)];
      for (const b of batches) {
        // Deterministic shuffle inside the batch.
        const shuffled = b.map((p, i) => ({ p, k: (i * 7919) % b.length })).sort((x, y) => x.k - y.k).map((x) => x.p);
        await api(owner).post(`/activities/${id}/points`, { points: shuffled }).expect(200);
      }
      const done = (await api(owner).post(`/activities/${id}/finish`, { at: track.endT }).expect(200)).body;
      expect(done.stats).toEqual(inOrder.stats);
      expect(done.route).toEqual(inOrder.route);
      expect(done.lastClientSeq).toBe(1500);
      await api(owner).del(`/activities/${id}`).expect(204);
      await api(owner).del(`/activities/${inOrder.id}`).expect(204);
    });

    it('accepts late samples after finish and rebuilds the results (offline sync)', async () => {
      const track = new Track(Date.now() - 4 * HOUR).move(1200, 3);
      const id = (await api(owner).post('/activities', { type: 'running', title: 'late' }).expect(201)).body.id;
      await api(owner).post(`/activities/${id}/start`, { at: track.points[0]!.t }).expect(200);
      // Only the first half reached the server before the user pressed finish.
      await upload(owner, id, track.points.slice(0, 600));
      const early = (await api(owner).post(`/activities/${id}/finish`, { at: track.endT }).expect(200)).body;
      expect(early.status).toBe('completed');
      expect(early.stats.distanceKm).toBeCloseTo(1.8, 1);
      const eventsBefore = completedEvents.filter((e) => e.activityId === id).length;
      expect(eventsBefore).toBe(1);

      const late = await api(owner).post(`/activities/${id}/points`, { points: track.points.slice(600) }).expect(200);
      expect(late.body).toMatchObject({ inserted: 601, duplicates: 0, status: 'completed', reprocessed: true, lastSeq: 1200 });
      const full = (await api(owner).get(`/activities/${id}`).expect(200)).body;
      expect(full.stats.distanceKm).toBeCloseTo(3.6, 1);
      expect(full.stats.movingSec).toBeGreaterThan(1180);
      expect(new Date(full.endedAt).getTime()).toBe(track.endT);
      // Retrying the late batch changes nothing and does not reprocess.
      const again = await api(owner).post(`/activities/${id}/points`, { points: track.points.slice(600) }).expect(200);
      expect(again.body).toMatchObject({ inserted: 0, duplicates: 601, reprocessed: false });
      // Completion is announced once, not again on reprocessing.
      expect(completedEvents.filter((e) => e.activityId === id).length).toBe(1);
      await api(owner).del(`/activities/${id}`).expect(204);
    });

    it('closes the late-upload window after 7 days', async () => {
      const track = new Track(Date.now() - 3 * HOUR).move(300, 3);
      const a = await record(owner, 'running', track, { title: 'old' });
      await prisma.activity.update({ where: { id: a.id }, data: { endedAt: new Date(Date.now() - 8 * DAY), createdAt: new Date(Date.now() - 8 * DAY) } });
      const res = await api(owner).post(`/activities/${a.id}/points`, { points: [{ ...track.points[300]!, seq: 9999 }] }).expect(409);
      expect(res.body.code).toBe('upload_window_closed');
      await api(owner).del(`/activities/${a.id}`).expect(204);
    });

    it('recovers when the access token expires in the middle of an upload', async () => {
      const user = await createUser(t);
      const track = new Track(Date.now() - 2 * HOUR).move(400, 3);
      const id = (await api(user).post('/activities', { type: 'running' }).expect(201)).body.id;
      await api(user).post(`/activities/${id}/start`, { at: track.points[0]!.t }).expect(200);
      await api(user).post(`/activities/${id}/points`, { points: track.points.slice(0, 200) }).expect(200);

      // The same token, but expired: re-signed with the test secret and an `exp` in the past.
      const [h, p] = user.accessToken.split('.') as [string, string];
      expect(JSON.parse(Buffer.from(h, 'base64url').toString()).alg).toBe('HS256');
      const claims = JSON.parse(Buffer.from(p, 'base64url').toString());
      const now = Math.floor(Date.now() / 1000);
      const body = Buffer.from(JSON.stringify({ ...claims, iat: now - 3600, exp: now - 60 })).toString('base64url');
      const sig = createHmac('sha256', 'test-only-secret-0123456789abcdef0123456789abcdef').update(`${h}.${body}`).digest('base64url');
      const expired = `Bearer ${h}.${body}.${sig}`;
      // Proof that the forged signature is valid: the same construction with a future expiry is accepted.
      const liveBody = Buffer.from(JSON.stringify({ ...claims, iat: now, exp: now + 600 })).toString('base64url');
      const liveSig = createHmac('sha256', 'test-only-secret-0123456789abcdef0123456789abcdef').update(`${h}.${liveBody}`).digest('base64url');
      await t.http.get('/api/v1/activities/active').set('Authorization', `Bearer ${h}.${liveBody}.${liveSig}`).expect(200);

      const second = track.points.slice(200);
      await t.http.post(`/api/v1/activities/${id}/points`).set('Authorization', expired).send({ points: second }).expect(401);
      expect(await prisma.activityPoint.count({ where: { activityId: id } })).toBe(200); // nothing half-stored

      // The device refreshes its session and sends the very same batch again.
      const refreshed = await t.http.post('/api/v1/auth/refresh').send({ refreshToken: user.refreshToken }).expect(200);
      const bearer = `Bearer ${refreshed.body.tokens?.accessToken ?? refreshed.body.accessToken}`;
      const retry = await t.http.post(`/api/v1/activities/${id}/points`).set('Authorization', bearer).send({ points: second }).expect(200);
      expect(retry.body).toMatchObject({ inserted: 201, duplicates: 0, lastSeq: 400 });
      const done = await t.http.post(`/api/v1/activities/${id}/finish`).set('Authorization', bearer).send({ at: track.endT }).expect(200);
      expect(done.body.stats.distanceKm).toBeCloseTo(1.2, 1);
      expect(done.body.pointCount).toBe(401);
    });
  });

  /* ───────────── engine results ───────────── */

  describe('statistics on a known track', () => {
    // 20 min at 15 m/s, 5 min halt, 20 min at 15 m/s, a 10 min pause, 10 min at 15 m/s.
    // Distance 45 000 m. Moving 3000 s. Stopped 300 s. Paused ~600 s (excluded from elapsed).
    let a: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    let track: Track;

    beforeAll(async () => {
      track = new Track(Date.now() - 6 * HOUR, { alt: (m) => 100 + (m < 18_000 ? m / 100 : 180 - (m - 18_000) / 300) })
        .move(1200, 15)
        .stay(300)
        .move(1200, 15)
        .pause(600)
        .move(600, 15);
      a = await record(owner, 'motorcycle', track, { title: 'Known ride', visibility: 'public' });
    });

    it('computes distance, times and speeds', () => {
      expect(a.status).toBe('completed');
      expect(a.detailed).toBe(true);
      expect(a.simulated).toBe(false);
      expect(Math.abs(a.stats.distanceKm - 45) / 45).toBeLessThan(0.01);
      expect(Math.abs(a.stats.movingSec - 3000)).toBeLessThanOrEqual(30);
      expect(Math.abs(a.stats.stoppedSec - 300)).toBeLessThanOrEqual(30);
      // Paused time is not part of elapsed time.
      expect(Math.abs(a.stats.elapsedSec - 3300)).toBeLessThanOrEqual(15);
      expect(a.stats.elapsedSec).toBe(a.stats.movingSec + a.stats.stoppedSec);
      expect(a.stats.movingAvgSpeedKmh).toBeCloseTo(54, 0);
      expect(a.stats.maxSpeedKmh).toBeGreaterThan(52);
      expect(a.stats.maxSpeedKmh).toBeLessThan(56);
      expect(new Date(a.startedAt).getTime()).toBe(track.points[0]!.t);
      expect(new Date(a.endedAt).getTime()).toBe(track.endT);
    });

    it('computes elevation from device altitude only', () => {
      expect(a.stats.hasElevation).toBe(true);
      expect(Math.abs(a.stats.elevationGainM - 180)).toBeLessThanOrEqual(8);
      expect(Math.abs(a.stats.elevationLossM - 90)).toBeLessThanOrEqual(8);
      expect(a.elevation.length).toBe(a.route.length);
    });

    it('never invents elevation or sensor values when the device sent none', async () => {
      const flat = await record(owner, 'cycling', new Track(Date.now() - 30 * HOUR).move(600, 6), { title: 'no altitude' });
      expect(flat.stats.hasElevation).toBe(false);
      expect(flat.stats.elevationGainM).toBe(0);
      expect(flat.elevation).toEqual([]);
      expect(flat.stats.avgHeartRateBpm).toBeUndefined();
      expect(flat.stats.avgCadenceRpm).toBeUndefined();
      expect(flat.stats.avgPowerW).toBeUndefined();
      const row = await prisma.activity.findUniqueOrThrow({ where: { id: flat.id } });
      expect(row.elevationGainM).toBeNull();
      expect(row.avgHeartRateBpm).toBeNull();
      // Without a Google Maps key no place name is made up either.
      expect(flat.startName).toBe('');
      expect(flat.endName).toBe('');
      await api(owner).del(`/activities/${flat.id}`).expect(204);
    });

    it('stores the replay track, route geometry and both polylines', async () => {
      expect(a.route.length).toBeGreaterThan(10);
      expect(a.route.length).toBeLessThanOrEqual(660);
      for (const key of ['speed', 'timeOffsetsSec', 'distancesM']) expect(a[key].length).toBe(a.route.length);
      expect(a.timeOffsetsSec[0]).toBe(0);
      const row = await prisma.activity.findUniqueOrThrow({ where: { id: a.id } });
      expect(row.routePolyline).toBeTruthy();
      expect(row.publicRoutePolyline).toBeTruthy();
      expect(row.publicRoutePolyline).not.toBe(row.routePolyline);
      expect(row.processedAt).not.toBeNull();
      const [geo] = await prisma.$queryRaw<{ len: number; n: number }[]>`SELECT ST_Length("route"::geography) AS len, ST_NPoints("route") AS n FROM "activities" WHERE "id" = ${a.id}::uuid`;
      expect(Math.abs(geo!.len - 45_000) / 45_000).toBeLessThan(0.01);
      expect(Number(geo!.n)).toBeGreaterThanOrEqual(2);
    });

    it('detects the halt as one suggested stop and splits the journey into two segments', () => {
      expect(a.stops).toHaveLength(1);
      const stop = a.stops[0];
      expect(stop).toMatchObject({ source: 'auto', status: 'suggested', category: 'other' });
      expect(Math.abs(stop.durationSec - 300)).toBeLessThanOrEqual(20);
      expect(stop.distanceFromStartKm).toBeCloseTo(18, 0);
      expect(a.stats.stopCount).toBe(1);
      expect(a.segments).toHaveLength(2);
      expect(a.segments[0].distanceKm).toBeCloseTo(18, 0);
      expect(a.segments[1].distanceKm).toBeCloseTo(27, 0);
      expect(a.segments[0].endRouteIndex).toBeGreaterThan(0);
      expect(a.splits).toEqual([]); // no per-km splits for motor vehicles
    });

    it('records filter verdicts next to the raw samples instead of deleting them', async () => {
      // A second ride with one teleport spike and one fix with hopeless accuracy.
      const tr = new Track(Date.now() - 50 * HOUR).move(600, 15);
      tr.points[200]!.lat += 0.5; // ~55 km away for one second
      tr.points[300]!.acc = 900;
      const ride = await record(owner, 'car', tr, { title: 'spiky' });
      expect(Math.abs(ride.stats.distanceKm - 9) / 9).toBeLessThan(0.01);
      expect(ride.stats.maxSpeedKmh).toBeLessThan(60);
      const rejected = await prisma.activityPoint.findMany({ where: { activityId: ride.id, accepted: false }, orderBy: { seq: 'asc' } });
      expect(rejected.map((r) => [r.seq, r.rejectReason])).toEqual([
        [200, 'speed_spike'],
        [300, 'poor_accuracy'],
      ]);
      expect(await prisma.activityPoint.count({ where: { activityId: ride.id } })).toBe(601);
      expect(ride.pointCount).toBe(599);
      await api(owner).del(`/activities/${ride.id}`).expect(204);
    });

    it('produces per-kilometre splits for a run', async () => {
      const run = await record(owner, 'running', new Track(Date.now() - 80 * HOUR).move(1100, 3), { title: 'splits' });
      expect(run.splits.length).toBe(4); // 3.3 km: three full kilometres and a remainder
      expect(run.splits[0].distanceKm).toBe(1);
      expect(Math.abs(run.splits[0].paceSecPerKm - 333)).toBeLessThanOrEqual(6);
      await api(owner).del(`/activities/${run.id}`).expect(204);
    });

    it('emits activity.completed once with the agreed payload and notifies the owner', async () => {
      const events = completedEvents.filter((e) => e.activityId === a.id);
      expect(events).toHaveLength(1);
      const e = events[0]!;
      expect(Object.keys(e).sort()).toEqual(['activityId', 'distanceM', 'elevationGainM', 'endedAt', 'groupId', 'movingSec', 'startedAt', 'type', 'userId']);
      expect(e).toMatchObject({ userId: owner.id, type: 'MOTORCYCLE', groupId: null });
      expect(Math.abs((e.distanceM as number) - 45_000)).toBeLessThan(450);
      const notes = await prisma.notification.findMany({ where: { userId: owner.id, type: 'ACTIVITY_COMPLETE', targetId: a.id } });
      expect(notes).toHaveLength(1);
    });

    it('reprocess is repeatable and gives identical results', async () => {
      const again = (await api(owner).post(`/activities/${a.id}/reprocess`).expect(200)).body;
      expect(again.stats).toEqual(a.stats);
      expect(again.route).toEqual(a.route);
      expect(again.stops).toHaveLength(1);
      expect(again.segments).toHaveLength(2);
      expect(completedEvents.filter((e) => e.activityId === a.id)).toHaveLength(1);
      await api(stranger).post(`/activities/${a.id}/reprocess`).expect(404);
      a = again;
    });

    /* ───────────── privacy ───────────── */

    describe('privacy', () => {
      it('gives the owner the full route including the true start and end', async () => {
        const mine = (await api(owner).get(`/activities/${a.id}`).expect(200)).body;
        expect(Math.abs(northOfBaseM(mine.route[0]))).toBeLessThan(5);
        expect(Math.abs(northOfBaseM(mine.route.at(-1)) - 45_000)).toBeLessThan(150);
        expect(mine.isOwner).toBe(true);
        expect(mine.pointCount).toBeGreaterThan(0);
      });

      it('never shows a stranger the first or last 500 m (detail, replay, lists and feed)', async () => {
        const check = (route: { latitude: number }[]) => {
          expect(route.length).toBeGreaterThanOrEqual(2); // previews of a dead-straight line simplify to its two ends
          for (const p of route) {
            expect(northOfBaseM(p)).toBeGreaterThanOrEqual(499);
            expect(northOfBaseM(p)).toBeLessThanOrEqual(45_000 - 499);
          }
        };
        const detail = (await api(stranger).get(`/activities/${a.id}`).expect(200)).body;
        check(detail.route);
        expect(detail.isOwner).toBe(false);
        for (const key of ['speed', 'timeOffsetsSec', 'distancesM', 'elevation']) expect(detail[key].length).toBe(detail.route.length);
        expect(detail.distancesM[0]).toBeGreaterThanOrEqual(499);
        // Owner-only fields are absent.
        for (const key of ['pointCount', 'lastClientSeq', 'clientId', 'destination']) expect(detail[key]).toBeUndefined();
        // Aggregate stats are still the real ones.
        expect(detail.stats.distanceKm).toBe(a.stats.distanceKm);

        const replay = (await api(stranger).get(`/activities/${a.id}/replay`).expect(200)).body;
        check(replay.route);
        expect(replay.bounds.minLat).toBeGreaterThan(BASE.lat + 499 / M_PER_DEG_LAT - 1e-6);

        const list = (await api(stranger).get(`/users/${owner.id}/activities`).expect(200)).body;
        const item = list.items.find((i: { id: string }) => i.id === a.id);
        expect(item.detailed).toBe(false);
        check(item.route);
        const feed = (await api(stranger).get('/activities/feed').expect(200)).body;
        check(feed.items.find((i: { id: string }) => i.id === a.id).route);

        // The raw response never carries the start coordinates anywhere.
        const startLat = track.points[0]!.lat.toFixed(4);
        expect(JSON.stringify(detail)).not.toContain(startLat);
        expect(JSON.stringify(replay)).not.toContain(startLat);
        expect(JSON.stringify(item)).not.toContain(startLat);
      });

      it('hides everything inside a privacy zone, including stops there, once the zone exists', async () => {
        // A zone around the halt at 18 km.
        const zoneLat = BASE.lat + 18_000 / M_PER_DEG_LAT;
        // Created through the real endpoint: the users module must announce the change itself.
        const zone = (await api(owner).post('/users/me/privacy-zones', { label: 'Cafe', latitude: zoneLat, longitude: BASE.lng, radiusM: 400 }).expect(201)).body as { id: string };
        const inZone = (p: { latitude: number }) => Math.abs(northOfBaseM(p) - 18_000) <= 399;

        const detail = (await api(stranger).get(`/activities/${a.id}`).expect(200)).body;
        expect(detail.route.some(inZone)).toBe(false);
        expect(detail.stops).toHaveLength(0); // the stop is inside the zone
        const mine = (await api(owner).get(`/activities/${a.id}`).expect(200)).body;
        expect(mine.route.some(inZone)).toBe(true);
        expect(mine.stops).toHaveLength(1);

        // Stored previews were rebuilt before the zone request returned.
        const list = (await api(stranger).get(`/users/${owner.id}/activities`).expect(200)).body;
        const item = list.items.find((i: { id: string }) => i.id === a.id);
        expect(item.route.length).toBeGreaterThanOrEqual(2);
        expect(item.route.some(inZone)).toBe(false);
        const stored = await prisma.activity.findUniqueOrThrow({ where: { id: a.id }, select: { publicRoutePolyline: true } });
        const { decodePolyline } = await import('../src/common/geo/geo.js');
        const storedPath = decodePolyline(stored.publicRoutePolyline!);
        expect(storedPath.length).toBeGreaterThan(10);
        expect(storedPath.some(inZone)).toBe(false);

        await api(owner).del(`/users/me/privacy-zones/${zone.id}`).expect(204);
        const back = (await api(stranger).get(`/activities/${a.id}`).expect(200)).body;
        expect(back.stops).toHaveLength(1);
      });

      it('hides a route entirely when it is shorter than the two hidden ends', async () => {
        const short = await record(owner, 'walking', new Track(Date.now() - 100 * HOUR).move(500, 1.4), { title: 'short', visibility: 'public' });
        expect(short.route.length).toBeGreaterThan(2); // the owner sees it
        const seen = (await api(stranger).get(`/activities/${short.id}`).expect(200)).body;
        expect(seen.route).toEqual([]);
        expect(seen.stats.distanceKm).toBeCloseTo(0.7, 1);
        expect((await prisma.activity.findUniqueOrThrow({ where: { id: short.id } })).publicRoutePolyline).toBeNull();
        await api(owner).del(`/activities/${short.id}`).expect(204);
      });

      it('applies visibility: followers-only and private activities, blocks and private accounts', async () => {
        const id = a.id;
        await api(owner).patch(`/activities/${id}`, { visibility: 'followers' }).expect(200);
        await api(stranger).get(`/activities/${id}`).expect(404);
        await api(stranger).get(`/activities/${id}/replay`).expect(404);
        await api(stranger).post(`/activities/${id}/like`).expect(404);
        const asFollower = (await api(follower).get(`/activities/${id}`).expect(200)).body;
        expect(northOfBaseM(asFollower.route[0])).toBeGreaterThanOrEqual(499); // followers get the trimmed route too
        let list = (await api(stranger).get(`/users/${owner.id}/activities`).expect(200)).body;
        expect(list.items.some((i: { id: string }) => i.id === id)).toBe(false);
        list = (await api(follower).get(`/users/${owner.id}/activities`).expect(200)).body;
        expect(list.items.some((i: { id: string }) => i.id === id)).toBe(true);
        let feed = (await api(stranger).get('/activities/feed').expect(200)).body;
        expect(feed.items.some((i: { id: string }) => i.id === id)).toBe(false);
        feed = (await api(follower).get('/activities/feed?scope=following').expect(200)).body;
        expect(feed.items.some((i: { id: string }) => i.id === id)).toBe(true);

        await api(owner).patch(`/activities/${id}`, { visibility: 'private' }).expect(200);
        await api(follower).get(`/activities/${id}`).expect(404);
        await api(owner).get(`/activities/${id}`).expect(200);

        await api(owner).patch(`/activities/${id}`, { visibility: 'public' }).expect(200);
        await api(stranger).get(`/activities/${id}`).expect(200);
        // A block in either direction hides it.
        await prisma.block.create({ data: { blockerId: owner.id, blockedId: stranger.id } });
        await api(stranger).get(`/activities/${id}`).expect(404);
        await api(stranger).get(`/users/${owner.id}/activities`).expect(404);
        await api(stranger).get(`/users/${owner.id}/records`).expect(404);
        await prisma.block.deleteMany({ where: { blockerId: owner.id } });
        // A private account shows public activities to followers only.
        await prisma.user.update({ where: { id: owner.id }, data: { isPrivate: true } });
        await api(stranger).get(`/activities/${id}`).expect(404);
        await api(follower).get(`/activities/${id}`).expect(200);
        await prisma.user.update({ where: { id: owner.id }, data: { isPrivate: false } });
        await api(stranger).get(`/activities/${id}`).expect(200);
      });

      it('lets the owner filter their list by status and type, and pages with a cursor', async () => {
        const all = (await api(owner).get('/users/me/activities?limit=50').expect(200)).body;
        expect(all.items.every((i: { status: string }) => i.status === 'completed')).toBe(true);
        const discarded = (await api(owner).get('/users/me/activities?status=discarded&limit=50').expect(200)).body;
        expect(discarded.items.length).toBeGreaterThan(0);
        expect(discarded.items.every((i: { status: string }) => i.status === 'discarded')).toBe(true);
        const moto = (await api(owner).get('/users/me/activities?type=motorcycle').expect(200)).body;
        expect(moto.items.map((i: { id: string }) => i.id)).toEqual([a.id]);
        // Strangers cannot use the status filter to see unfinished activities.
        const peek = (await api(stranger).get(`/users/${owner.id}/activities?status=discarded`).expect(200)).body;
        expect(peek.items.every((i: { status: string }) => i.status === 'completed')).toBe(true);

        const ids: string[] = [];
        let cursor: string | null = null;
        do {
          const page: { items: { id: string }[]; nextCursor: string | null } = (await api(owner).get(`/users/me/activities?status=discarded&limit=2${cursor ? `&cursor=${cursor}` : ''}`).expect(200)).body;
          expect(page.items.length).toBeLessThanOrEqual(2);
          ids.push(...page.items.map((i) => i.id));
          cursor = page.nextCursor;
        } while (cursor);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids.length).toBe(discarded.items.length);
        await api(owner).get('/users/me/activities?cursor=garbage').expect(400);
      });
    });

    /* ───────────── stops ───────────── */

    describe('stop editing', () => {
      it('confirm, categorise and rename a suggested stop', async () => {
        const stopId = a.stops[0].id;
        let res = (await api(owner).post(`/activities/${a.id}/stops/${stopId}/confirm`).expect(200)).body;
        expect(res.stops[0].status).toBe('confirmed');
        res = (await api(owner).patch(`/activities/${a.id}/stops/${stopId}`, { name: 'Tea stall', category: 'food', note: 'good chai' }).expect(200)).body;
        expect(res.stops[0]).toMatchObject({ name: 'Tea stall', category: 'food', note: 'good chai', status: 'confirmed' });
        expect(res.segments.map((s: { fromName: string; toName: string }) => [s.fromName, s.toName])).toEqual([
          ['Start', 'Tea stall'],
          ['Tea stall', 'Finish'],
        ]);
        // Notes are private; the name and category are public.
        const seen = (await api(stranger).get(`/activities/${a.id}`).expect(200)).body;
        expect(seen.stops[0].name).toBe('Tea stall');
        expect(seen.stops[0].note).toBeUndefined();
        await api(stranger).patch(`/activities/${a.id}/stops/${stopId}`, { name: 'hacked' }).expect(404);
        await api(owner).patch(`/activities/${a.id}/stops/${stopId}`, { category: 'spaceship' }).expect(400);
      });

      it('ignoring a stop removes it from the count, the segments and what others see', async () => {
        const stopId = a.stops[0].id;
        const res = (await api(owner).post(`/activities/${a.id}/stops/${stopId}/ignore`).expect(200)).body;
        expect(res.stops[0].status).toBe('ignored'); // the owner can still restore it
        expect(res.stats.stopCount).toBe(0);
        expect(res.segments).toHaveLength(1);
        expect((await api(stranger).get(`/activities/${a.id}`).expect(200)).body.stops).toHaveLength(0);
        const back = (await api(owner).post(`/activities/${a.id}/stops/${stopId}/confirm`).expect(200)).body;
        expect(back.stats.stopCount).toBe(1);
        expect(back.segments).toHaveLength(2);
      });

      it('adds a manual stop, merges stops, and keeps every edit when the activity is reprocessed', async () => {
        const t0 = track.points[0]!.t;
        // A fuel stop the detector did not see (too short), 10 minutes into the ride at 9 km.
        const added = (
          await api(owner)
            .post(`/activities/${a.id}/stops`, { name: 'Fuel', category: 'fuel', latitude: BASE.lat + 9000 / M_PER_DEG_LAT, longitude: BASE.lng, arrivedAt: t0 + 600_000, departedAt: t0 + 660_000 })
            .expect(201)
        ).body;
        expect(added.stops).toHaveLength(2);
        const fuel = added.stops[0];
        expect(fuel).toMatchObject({ name: 'Fuel', category: 'fuel', source: 'manual', status: 'confirmed', durationSec: 60 });
        expect(fuel.distanceFromStartKm).toBeCloseTo(9, 0);
        expect(added.stats.stopCount).toBe(2);
        expect(added.segments).toHaveLength(3);
        expect(added.segments.map((s: { toName: string }) => s.toName)).toEqual(['Fuel', 'Tea stall', 'Finish']);
        expect(added.segments[0].distanceKm).toBeCloseTo(9, 0);

        await api(owner).post(`/activities/${a.id}/stops`, { latitude: 12.9, longitude: 80.1, arrivedAt: t0 - 3_600_000 }).expect(400);
        await api(owner).post(`/activities/${a.id}/stops/merge`, { stopIds: [fuel.id] }).expect(400);
        await api(owner).post(`/activities/${a.id}/stops/merge`, { stopIds: [fuel.id, randomUUID()] }).expect(404);

        // Reprocessing keeps the manual stop and the edited automatic one, and does not re-suggest it.
        const re = (await api(owner).post(`/activities/${a.id}/reprocess`).expect(200)).body;
        expect(re.stops.map((s: { name: string; status: string; source: string }) => [s.name, s.status, s.source])).toEqual([
          ['Fuel', 'confirmed', 'manual'],
          ['Tea stall', 'confirmed', 'auto'],
        ]);
        expect(re.segments).toHaveLength(3);

        const merged = (await api(owner).post(`/activities/${a.id}/stops/merge`, { stopIds: [re.stops[1].id, re.stops[0].id] }).expect(200)).body;
        expect(merged.stops).toHaveLength(1);
        const m = merged.stops[0];
        expect(m.id).toBe(fuel.id); // the earliest stop survives
        expect(m).toMatchObject({ name: 'Fuel', category: 'fuel', status: 'confirmed' });
        expect(new Date(m.arrivedAt).getTime()).toBe(t0 + 600_000);
        expect(Math.abs(new Date(m.departedAt).getTime() - (t0 + 1_500_000))).toBeLessThanOrEqual(20_000);
        expect(m.coord.latitude).toBeCloseTo(BASE.lat + 18_000 / M_PER_DEG_LAT, 3); // where the longer stay was
        expect(m.note).toBe('good chai');
        expect(merged.stats.stopCount).toBe(1);
        expect(merged.segments).toHaveLength(2);

        // The merged stop covers the detected halt, so reprocessing does not suggest it again.
        const re2 = (await api(owner).post(`/activities/${a.id}/reprocess`).expect(200)).body;
        expect(re2.stops).toHaveLength(1);
        expect(re2.stops[0].id).toBe(fuel.id);
      });

      it('deleting a manual stop removes it; deleting a detected stop marks it ignored for good', async () => {
        const cur = (await api(owner).get(`/activities/${a.id}`).expect(200)).body;
        await api(owner).del(`/activities/${a.id}/stops/${cur.stops[0].id}`).expect(204);
        // With the manual stop gone the detector's halt comes back as a suggestion.
        const re = (await api(owner).post(`/activities/${a.id}/reprocess`).expect(200)).body;
        expect(re.stops).toHaveLength(1);
        expect(re.stops[0]).toMatchObject({ source: 'auto', status: 'suggested' });
        await api(owner).del(`/activities/${a.id}/stops/${re.stops[0].id}`).expect(204);
        const after = (await api(owner).post(`/activities/${a.id}/reprocess`).expect(200)).body;
        expect(after.stops).toHaveLength(1);
        expect(after.stops[0].status).toBe('ignored');
        expect(after.stats.stopCount).toBe(0);
        expect(after.segments).toHaveLength(1);
        await api(owner).del(`/activities/${a.id}/stops/${randomUUID()}`).expect(404);
      });
    });

    /* ───────────── likes and media ───────────── */

    describe('likes and media', () => {
      it('likes are idempotent and counted once', async () => {
        const one = (await api(follower).post(`/activities/${a.id}/like`).expect(200)).body;
        expect(one).toEqual({ liked: true, likeCount: 1 });
        expect((await api(follower).post(`/activities/${a.id}/like`).expect(200)).body.likeCount).toBe(1);
        expect((await api(stranger).post(`/activities/${a.id}/like`).expect(200)).body.likeCount).toBe(2);
        expect((await api(follower).get(`/activities/${a.id}`).expect(200)).body).toMatchObject({ liked: true, likeCount: 2 });
        expect((await api(owner).get(`/activities/${a.id}`).expect(200)).body.liked).toBe(false);
        const feed = (await api(follower).get('/activities/feed').expect(200)).body;
        expect(feed.items.find((i: { id: string }) => i.id === a.id).liked).toBe(true);
        expect(await prisma.notification.count({ where: { userId: owner.id, type: 'LIKE', targetId: a.id } })).toBe(2);
        expect((await api(follower).del(`/activities/${a.id}/like`).expect(200)).body).toEqual({ liked: false, likeCount: 1 });
        expect((await api(follower).del(`/activities/${a.id}/like`).expect(200)).body.likeCount).toBe(1);
      });

      it('attaches only media the caller owns', async () => {
        const mk = (ownerId: string) => prisma.media.create({ data: { ownerId, type: 'IMAGE', status: 'READY', purpose: 'activity', storageKey: `test/${randomUUID()}.jpg`, contentType: 'image/jpeg' } });
        const mine = await mk(owner.id);
        const theirs = await mk(stranger.id);
        const res = (await api(owner).post(`/activities/${a.id}/media`, { mediaId: mine.id }).expect(200)).body;
        expect(res.media.map((m: { id: string }) => m.id)).toEqual([mine.id]);
        await api(owner).post(`/activities/${a.id}/media`, { mediaId: mine.id }).expect(200); // retry
        expect(await prisma.activityMedia.count({ where: { activityId: a.id } })).toBe(1);
        await api(owner).post(`/activities/${a.id}/media`, { mediaId: theirs.id }).expect(404);
        await api(owner).post(`/activities/${a.id}/media`, { mediaId: randomUUID() }).expect(404);
        await api(stranger).post(`/activities/${a.id}/media`, { mediaId: theirs.id }).expect(404);
        expect((await api(stranger).get(`/activities/${a.id}`).expect(200)).body.media).toHaveLength(1);
        await api(owner).del(`/activities/${a.id}/media/${mine.id}`).expect(204);
        expect((await api(owner).get(`/activities/${a.id}`).expect(200)).body.media).toHaveLength(0);
      });
    });

    /* ───────────── optional Google Maps enrichment ───────────── */

    it('enrichment does nothing without a Google Maps key and uses MapsService when enabled (mocked, no live call)', async () => {
      expect(maps.enabled).toBe(false);
      const rg = vi.spyOn(maps, 'reverseGeocode');
      await processing.enhance(a.id);
      expect(rg).not.toHaveBeenCalled();

      // Pretend a key exists and stub the three MapsService calls: this checks the wiring, not Google.
      const enabled = vi.spyOn(maps, 'enabled', 'get').mockReturnValue(true);
      rg.mockImplementation(async (p) => ({ name: northOfBaseM(p) < 1000 ? 'Tambaram' : 'Mahabalipuram', address: '' }));
      const snap = vi.spyOn(maps, 'snapToRoads').mockImplementation(async (path) => path.map((p) => ({ latitude: p.latitude, longitude: p.longitude + 0.0001 })));
      const elev = vi.spyOn(maps, 'elevations');
      try {
        await processing.enhance(a.id);
        const mine = (await api(owner).get(`/activities/${a.id}`).expect(200)).body;
        expect(mine.startName).toBe('Tambaram');
        expect(mine.endName).toBe('Mahabalipuram');
        expect(mine.roadSnapped).toBe(true);
        expect(mine.segments[0].fromName).toBe('Tambaram');
        expect(mine.stats.distanceKm).toBe(a.stats.distanceKm); // measured distance is untouched
        expect(elev).not.toHaveBeenCalled(); // the device recorded altitude, so no terrain lookup
        expect(rg.mock.calls.length).toBeLessThanOrEqual(3); // a handful per activity, never per sample
        expect(snap).toHaveBeenCalledTimes(1);
        // The snapped line is trimmed for other people as well.
        const item = (await api(stranger).get(`/users/${owner.id}/activities`).expect(200)).body.items.find((i: { id: string }) => i.id === a.id);
        for (const p of item.route) expect(northOfBaseM(p)).toBeGreaterThanOrEqual(499);
      } finally {
        enabled.mockRestore();
        rg.mockRestore();
        snap.mockRestore();
        elev.mockRestore();
      }
    });
  });

  /* ───────────── analytics and records ───────────── */

  describe('analytics and records', () => {
    let runner: TestUser;
    let today: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    let longRun: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

    beforeAll(async () => {
      runner = await createUser(t);
      const now = Date.now();
      today = await record(runner, 'running', new Track(now - 2 * HOUR).move(1000, 3), { title: '3 km', visibility: 'public' }); // 3.0 km
      longRun = await record(runner, 'running', new Track(now - 3 * DAY).move(2000, 3.5), { title: '7 km', visibility: 'followers' }); // 7.0 km
      await record(runner, 'cycling', new Track(now - 10 * DAY).move(1800, 6), { title: 'bike', visibility: 'public' }); // 10.8 km
      await record(runner, 'running', new Track(now - 40 * DAY).move(700, 3), { title: 'old run', visibility: 'public' }); // 2.1 km
      // Demo recordings never count.
      await record(runner, 'running', new Track(now - 1 * DAY).move(3000, 4), { title: 'demo', source: 'simulated' });
    });

    const bucketOf = (summary: { buckets: { from: string; to: string }[] }, at: string) =>
      summary.buckets.findIndex((b) => new Date(at) >= new Date(b.from) && new Date(at) < new Date(b.to));

    it('daily buckets: last 7 days', async () => {
      const s = (await api(runner).get('/analytics/summary?period=day').expect(200)).body;
      expect(s.rangeLabel).toBe('Last 7 days');
      expect(s.buckets).toHaveLength(7);
      const i = bucketOf(s, today.startedAt);
      const j = bucketOf(s, longRun.startedAt);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(j).toBeGreaterThanOrEqual(0);
      expect(s.buckets[i]).toMatchObject({ distanceKm: 3, activityCount: 1 });
      expect(s.buckets[j]).toMatchObject({ distanceKm: 7, activityCount: 1 });
      expect(s.buckets.reduce((n: number, b: { activityCount: number }) => n + b.activityCount, 0)).toBe(2);
      expect(s.totals).toMatchObject({ distanceKm: 10, activityCount: 2, activeDays: 2 });
      expect(s.totals.movingSec).toBeGreaterThan(2950);
      expect(s.totals.avgSpeedKmh).toBeCloseTo(12, 0);
      expect(s.byType).toEqual([{ type: 'running', distanceKm: 10, count: 2 }]);
      expect(s.distanceDelta).toBeCloseTo((10 - 10.8) / 10.8, 3); // the 10.8 km bike ride falls in the 7 days before
    });

    it('weekly buckets, type filter, by-type breakdown and change vs the previous span', async () => {
      const s = (await api(runner).get('/analytics/summary?period=week').expect(200)).body;
      expect(s.buckets).toHaveLength(8);
      expect(s.totals).toMatchObject({ activityCount: 4, activeDays: 4 });
      expect(s.totals.distanceKm).toBeCloseTo(22.9, 1);
      expect(s.byType).toEqual([
        { type: 'running', distanceKm: 12.1, count: 3 },
        { type: 'cycling', distanceKm: 10.8, count: 1 },
      ]);
      const runs = (await api(runner).get('/analytics/summary?period=week&type=running').expect(200)).body;
      expect(runs.totals).toMatchObject({ distanceKm: 12.1, activityCount: 3 });
      const cars = (await api(runner).get('/analytics/summary?period=week&type=car').expect(200)).body;
      expect(cars.totals).toMatchObject({ distanceKm: 0, activityCount: 0, activeDays: 0, avgSpeedKmh: 0 });
      expect(cars.byType).toEqual([]);
    });

    it('monthly and yearly buckets, and a previous-span comparison', async () => {
      const m = (await api(runner).get('/analytics/summary?period=month').expect(200)).body;
      expect(m.buckets).toHaveLength(6);
      expect(m.totals.activityCount).toBe(4);
      const y = (await api(runner).get('/analytics/summary?period=year&tzOffsetMin=330').expect(200)).body;
      expect(y.buckets).toHaveLength(12);
      expect(y.rangeLabel).toBe('Last 12 months');
      expect(y.totals.activityCount).toBe(4);
      expect(y.buckets.reduce((n: number, b: { distanceKm: number }) => n + b.distanceKm, 0)).toBeCloseTo(22.9, 1);

      // Fixed clock: two weeks, 10 km then 15 km => +50 %.
      const { ActivityAnalyticsService } = await import('../src/modules/activities/analytics.service.js');
      const analytics = t.get<InstanceType<typeof ActivityAnalyticsService>>(ActivityAnalyticsService);
      const u = await createUser(t);
      const now = Date.UTC(2026, 5, 15, 12);
      const mk = (daysAgo: number, km: number) =>
        prisma.activity.create({ data: { userId: u.id, type: 'CYCLING', status: 'COMPLETED', startedAt: new Date(now - daysAgo * DAY), distanceM: km * 1000, movingSec: 1800, stoppedSec: 60, elevationGainM: 100 } });
      await mk(1, 15);
      await mk(9, 10);
      const d = await analytics.summary(u.id, { period: 'day', type: 'all', tzOffsetMin: 0 }, now);
      expect(d.totals).toMatchObject({ distanceKm: 15, activityCount: 1, elevationGainM: 100, stoppedSec: 60 });
      expect(d.distanceDelta).toBe(0.5);
      expect(d.buckets.map((b) => b.label)).toEqual(['Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon']);
      expect(d.buckets[5]!.distanceKm).toBe(15);
      // Local days: at UTC+5:30 an activity at 20:00 UTC belongs to the next local day.
      await prisma.activity.create({ data: { userId: u.id, type: 'CYCLING', status: 'COMPLETED', startedAt: new Date(Date.UTC(2026, 5, 12, 20)), distanceM: 5000, movingSec: 600 } });
      const utc = await analytics.summary(u.id, { period: 'day', type: 'all', tzOffsetMin: 0 }, now);
      const ist = await analytics.summary(u.id, { period: 'day', type: 'all', tzOffsetMin: 330 }, now);
      expect(utc.buckets.map((b) => b.distanceKm)).toEqual([0, 0, 0, 5, 0, 15, 0]);
      expect(ist.buckets.map((b) => b.distanceKm)).toEqual([0, 0, 0, 0, 5, 15, 0]);
    });

    it('validates analytics queries and never shows another user their totals', async () => {
      await api(runner).get('/analytics/summary?period=decade').expect(400);
      await api(runner).get('/analytics/summary?type=flying').expect(400);
      const other = (await api(stranger).get('/analytics/summary?period=year&type=cycling').expect(200)).body;
      expect(other.totals.distanceKm).toBe(0);
    });

    it('keeps personal records per activity type', async () => {
      const mine = (await api(runner).get('/users/me/records').expect(200)).body.items;
      const get = (type: string, key: string) => mine.find((r: { type: string; key: string }) => r.type === type && r.key === key);
      expect(get('running', 'longest_distance')).toMatchObject({ value: '7.0', unit: 'km', label: 'Longest run', activityId: longRun.id });
      expect(get('running', 'longest_duration').activityId).toBe(longRun.id);
      expect(get('running', 'fastest_avg_speed')).toMatchObject({ unit: 'km/h', activityId: longRun.id });
      expect(get('running', 'fastest_1k')).toMatchObject({ unit: '', activityId: longRun.id });
      expect(get('running', 'fastest_1k').value).toMatch(/^4:4\d$/); // 1 km at 3.5 m/s = 4:46
      expect(get('running', 'fastest_5k').activityId).toBe(longRun.id);
      expect(get('running', 'fastest_10k')).toBeUndefined(); // nobody ran 10 km
      expect(get('running', 'max_elevation_gain')).toBeUndefined(); // no altitude was recorded
      expect(get('cycling', 'longest_distance')).toMatchObject({ value: '10.8', label: 'Longest ride' });
      expect(get('cycling', 'fastest_10k')).toBeDefined();
      // The simulated 12 km run holds nothing.
      expect(mine.every((r: { value: string; key: string }) => !(r.key === 'longest_distance' && r.value === '12.0'))).toBe(true);
    });

    it('shows others only records from activities they may see', async () => {
      const seen = (await api(stranger).get(`/users/${runner.id}/records`).expect(200)).body.items;
      // The 7 km run is followers-only, so its records are withheld from a stranger.
      expect(seen.some((r: { activityId: string }) => r.activityId === longRun.id)).toBe(false);
      expect(seen.some((r: { type: string }) => r.type === 'cycling')).toBe(true);
      await api(stranger).get(`/users/${randomUUID()}/records`).expect(404);
      await api(stranger).get('/users/not-a-uuid/records').expect(400);
    });

    it('hands records to the next best activity when the holder is deleted', async () => {
      await api(runner).del(`/activities/${longRun.id}`).expect(204);
      await api(runner).get(`/activities/${longRun.id}`).expect(404);
      const mine = (await api(runner).get('/users/me/records').expect(200)).body.items;
      const longest = mine.find((r: { type: string; key: string }) => r.type === 'running' && r.key === 'longest_distance');
      expect(longest).toMatchObject({ value: '3.0', activityId: today.id });
      expect(mine.some((r: { activityId: string }) => r.activityId === longRun.id)).toBe(false);
      expect(mine.some((r: { key: string; type: string }) => r.type === 'running' && r.key === 'fastest_5k')).toBe(false);
      // Deleted activities leave analytics too.
      const s = (await api(runner).get('/analytics/summary?period=day').expect(200)).body;
      expect(s.totals).toMatchObject({ distanceKm: 3, activityCount: 1 });
      const list = (await api(runner).get('/users/me/activities?type=running').expect(200)).body;
      expect(list.items.some((i: { id: string }) => i.id === longRun.id)).toBe(false);
    });

    it('re-derives with the new thresholds and moves records when the type changes', async () => {
      const before = (await api(runner).get(`/activities/${today.id}`).expect(200)).body;
      expect(before.splits.length).toBe(3);
      const changed = (await api(runner).patch(`/activities/${today.id}`, { type: 'motorcycle', title: 'Actually a ride' }).expect(200)).body;
      expect(changed).toMatchObject({ type: 'motorcycle', title: 'Actually a ride' });
      expect(changed.splits).toEqual([]);
      const mine = (await api(runner).get('/users/me/records').expect(200)).body.items;
      expect(mine.find((r: { type: string; key: string }) => r.type === 'motorcycle' && r.key === 'longest_distance').activityId).toBe(today.id);
      // The remaining running record now belongs to the 2.1 km run.
      expect(mine.find((r: { type: string; key: string }) => r.type === 'running' && r.key === 'longest_distance').value).toBe('2.1');
    });
  });

  /* ───────────── group rides ───────────── */

  describe('group membership', () => {
    it('links an activity to a group only for a joined member', async () => {
      const group = await prisma.group.create({
        data: { organiserId: owner.id, name: 'Sunday ride', activityType: 'MOTORCYCLE', startName: 'A', startLat: 12.9, startLng: 80.1, destinationName: 'B', destinationLat: 12.6, destinationLng: 80.2, scheduledAt: new Date(), inviteCode: randomUUID().slice(0, 8) },
      });
      const outsider = await api(stranger).post('/activities', { type: 'motorcycle', groupId: group.id }).expect(403);
      expect(outsider.body.code).toBe('not_group_member');
      // A pending request or an invitation is not membership.
      const member = await prisma.groupMember.create({ data: { groupId: group.id, userId: follower.id, status: 'REQUESTED' } });
      await api(follower).post('/activities', { type: 'motorcycle', groupId: group.id }).expect(403);
      await api(follower).post('/activities', { type: 'motorcycle', groupId: randomUUID() }).expect(403);
      expect(await prisma.activity.count({ where: { groupId: group.id } })).toBe(0);

      await prisma.groupMember.update({ where: { id: member.id }, data: { status: 'JOINED', joinedAt: new Date() } });
      const ok = (await api(follower).post('/activities', { type: 'motorcycle', groupId: group.id }).expect(201)).body;
      expect(ok.groupId).toBe(group.id);
      expect((await prisma.groupMember.findUniqueOrThrow({ where: { id: member.id } })).activityId).toBe(ok.id);

      const track = new Track(Date.now() - HOUR).move(300, 15);
      await api(follower).post(`/activities/${ok.id}/start`, { at: track.points[0]!.t }).expect(200);
      await upload(follower, ok.id, track.points);
      await api(follower).post(`/activities/${ok.id}/finish`, { at: track.endT }).expect(200);
      const event = completedEvents.find((e) => e.activityId === ok.id);
      expect(event).toMatchObject({ groupId: group.id, userId: follower.id });
    });
  });
});
