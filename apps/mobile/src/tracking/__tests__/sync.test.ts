import { describe, expect, it } from 'vitest';
import { MemoryTrackingStore } from '../memoryStore';
import { Recorder, type RecorderDeps } from '../recorder';
import { SyncQueue, type ActivitiesRemote, type RemoteError, type SyncStatus } from '../sync';
import type { RawSample, TripDestination } from '../types';
import { T0, last, standing, straight } from './helpers';

/** A stand-in for the API that behaves like the real one: idempotent create, seq de-duplication, ordered lifecycle. */
class FakeServer implements ActivitiesRemote {
  activities = new Map<string, { id: string; clientId: string; status: string; points: Map<number, RawSample>; stops: Map<string, Record<string, unknown>>; finishedAt?: number; title?: string; destination?: TripDestination | null }>();
  calls: string[] = [];
  /** Throw this for every call while set. */
  failWith: RemoteError | null = null;
  /** Fail exactly the next N calls. */
  failNext: RemoteError[] = [];
  /** Process the next upload but lose the response. */
  loseNextUploadResponse = false;
  uploadBatchSizes: number[] = [];
  private n = 0;

  private gate(name: string) {
    this.calls.push(name);
    const once = this.failNext.shift();
    if (once) throw once;
    if (this.failWith) throw this.failWith;
  }
  private byId(id: string) {
    const a = [...this.activities.values()].find((x) => x.id === id);
    if (!a) throw { status: 404, code: 'not_found' } satisfies RemoteError;
    return a;
  }

  async create(input: { clientId: string; type: string; title?: string; destination?: TripDestination }) {
    this.gate('create');
    const existing = this.activities.get(input.clientId);
    if (existing) return { id: existing.id, lastClientSeq: existing.points.size ? Math.max(...existing.points.keys()) : null };
    const a = { id: `srv-${++this.n}`, clientId: input.clientId, status: 'ready', points: new Map<number, RawSample>(), stops: new Map<string, Record<string, unknown>>(), title: input.title, destination: input.destination ?? null };
    this.activities.set(input.clientId, a);
    return { id: a.id, lastClientSeq: null };
  }
  async transition(id: string, kind: 'start' | 'pause' | 'resume') {
    this.gate(kind);
    const a = this.byId(id);
    const next = kind === 'pause' ? 'paused' : 'recording';
    if (a.status === next) throw { status: 409, code: 'conflict' } satisfies RemoteError;
    if (a.status === 'completed') throw { status: 409, code: 'conflict' } satisfies RemoteError;
    a.status = next;
  }
  async finish(id: string, input: { at: number; title?: string }) {
    this.gate('finish');
    const a = this.byId(id);
    a.status = 'completed';
    a.finishedAt = input.at;
    if (input.title) a.title = input.title;
  }
  async discard(id: string) {
    this.gate('discard');
    this.byId(id).status = 'discarded';
  }
  async uploadPoints(id: string, samples: RawSample[]) {
    this.gate('points');
    const a = this.byId(id);
    if (a.status === 'completed') throw { status: 409, code: 'activity_completed' } satisfies RemoteError;
    this.uploadBatchSizes.push(samples.length);
    for (const s of samples) if (!a.points.has(s.seq)) a.points.set(s.seq, s);
    if (this.loseNextUploadResponse) {
      this.loseNextUploadResponse = false;
      throw { status: 0, code: 'timeout' } satisfies RemoteError;
    }
    return { lastSeq: Math.max(...a.points.keys()) };
  }
  async addStop(id: string, stop: object) {
    this.gate('stopAdd');
    const a = this.byId(id);
    const stopId = `stop-${a.stops.size + 1}`;
    a.stops.set(stopId, { ...stop });
    return { id: stopId };
  }
  async updateStop(id: string, stopId: string, stop: object) {
    this.gate('stopUpdate');
    const a = this.byId(id);
    a.stops.set(stopId, { ...a.stops.get(stopId), ...stop });
  }
  async setDestination(id: string, destination: TripDestination | null) {
    this.gate('destination');
    this.byId(id).destination = destination;
  }
  async removeStop(id: string, stopId: string) {
    this.gate('stopRemove');
    this.byId(id).stops.delete(stopId);
  }
}

function setup(store = new MemoryTrackingStore(), server = new FakeServer()) {
  const clock = { now: T0 };
  let n = 0;
  const deps: RecorderDeps = { store, now: () => clock.now, newId: () => `id-${++n}-${Math.random().toString(36).slice(2, 8)}` };
  const timers: { fn: () => void; ms: number }[] = [];
  const finished: [string, string][] = [];
  const discarded: string[] = [];
  const failed: [string, string][] = [];
  const statuses: SyncStatus[] = [];
  const queue = new SyncQueue({
    store,
    remote: server,
    random: () => 0.5,
    setTimer: (fn, ms) => {
      const t = { fn, ms };
      timers.push(t);
      return t;
    },
    clearTimer: (h) => {
      const i = timers.indexOf(h as { fn: () => void; ms: number });
      if (i >= 0) timers.splice(i, 1);
    },
    events: {
      onFinished: (c, s) => finished.push([c, s]),
      onDiscarded: (c) => discarded.push(c),
      onFailed: (c, code) => failed.push([c, code]),
      onStatus: (s) => statuses.push(s),
    },
  });
  /** Fires the scheduled retry, as the timer would. */
  const fireTimer = async () => {
    const t = timers.shift();
    if (!t) throw new Error('no retry scheduled');
    t.fn();
    await queue.kick();
  };
  return { store, server, clock, deps, queue, timers, finished, discarded, failed, statuses, fireTimer };
}

const OFFLINE: RemoteError = { status: 0, code: 'network_error' };
const begin = (deps: RecorderDeps) => Recorder.start(deps, { userId: 'u1', type: 'motorcycle', title: 'Ride', visibility: 'private' });

describe('SyncQueue destinations', () => {
  const NANDI: TripDestination = { name: 'Nandi Hills', latitude: 13.37, longitude: 77.68 };
  const SKANDAGIRI: TripDestination = { name: 'Skandagiri', latitude: 13.42, longitude: 77.68 };

  it('creates the activity with the destination chosen at the start', async () => {
    const s = setup();
    await Recorder.start(s.deps, { userId: 'u1', type: 'motorcycle', title: 'Ride', visibility: 'private', destination: NANDI });
    await s.queue.kick();
    expect([...s.server.activities.values()][0].destination).toEqual(NANDI);
    expect(s.server.calls).not.toContain('destination');
  });

  it('sends a change made while offline once back online, and clearing it too', async () => {
    const s = setup();
    const rec = await begin(s.deps);
    await s.queue.kick();
    s.server.failWith = OFFLINE;
    await rec.setDestination(NANDI);
    await rec.setDestination(SKANDAGIRI);
    await s.queue.kick();
    s.server.failWith = null;
    await s.fireTimer();
    const srv = [...s.server.activities.values()][0];
    expect(srv.destination).toEqual(SKANDAGIRI);
    expect((await s.store.getActivity(rec.activity.clientId))?.destination).toEqual(SKANDAGIRI);
    await rec.setDestination(null);
    await s.queue.kick();
    expect(srv.destination).toBeNull();
    expect(await s.store.listOps(rec.activity.clientId)).toHaveLength(0);
  });

  it('does not let a rejected destination block the recording', async () => {
    const s = setup();
    const rec = await begin(s.deps);
    await s.queue.kick();
    await rec.setDestination(NANDI);
    s.server.failNext = [{ status: 400, code: 'validation_failed' }];
    await rec.ingest(straight(5, 100, { dt: 2 }));
    await s.queue.kick();
    expect(s.failed).toEqual([]);
    expect([...s.server.activities.values()][0].points.size).toBeGreaterThan(0);
  });

  it('ignores a destination change once the recording has ended', async () => {
    const s = setup();
    const rec = await begin(s.deps);
    await rec.finish();
    await rec.setDestination(NANDI);
    expect(rec.activity.destination ?? null).toBeNull();
  });
});

describe('SyncQueue', () => {
  it('uploads a whole recording in order: create → start → points → finish', async () => {
    const s = setup();
    const rec = await begin(s.deps);
    await rec.ingest(straight(15, 100, { dt: 2 }));
    await s.queue.kick();
    s.clock.now = T0 + 100_000;
    await rec.finish();
    await s.queue.kick();

    const srv = [...s.server.activities.values()][0];
    expect(s.server.calls).toEqual(['create', 'start', 'points', 'finish']);
    expect(srv.status).toBe('completed');
    expect(srv.points.size).toBe(51);
    expect(srv.finishedAt).toBe(T0 + 100_000);
    expect(s.finished).toEqual([[rec.activity.clientId, srv.id]]);
    // The device keeps nothing once the server has confirmed the finished activity.
    expect(await s.store.listActivities()).toEqual([]);
    expect(await s.store.maxSeq(rec.activity.clientId)).toBe(-1);
    expect(s.queue.status).toBe('idle');
  });

  it('never sends more than 500 points in one request', async () => {
    const s = setup();
    const rec = await begin(s.deps);
    await rec.ingest(straight(15, 1299, { dt: 1 })); // 1300 fixes
    await rec.finish();
    await s.queue.kick();
    expect(s.server.uploadBatchSizes).toEqual([500, 500, 300]);
    expect([...s.server.activities.values()][0].points.size).toBe(1300);
  });

  it('records offline, retries with growing backoff, then uploads everything exactly once', async () => {
    const s = setup();
    s.server.failWith = OFFLINE;
    const rec = await begin(s.deps);
    await rec.ingest(straight(15, 60, { dt: 2 }));
    await s.queue.kick();
    expect(s.queue.status).toBe('waiting');
    expect(s.timers.map((t) => t.ms)).toEqual([2000]);

    await rec.ingest(straight(15, 60, { dt: 2, startT: T0 + 62_000, startLat: 13.06 }));
    await s.fireTimer();
    await s.fireTimer();
    expect(s.timers.map((t) => t.ms)).toEqual([8000]); // 2 s → 4 s → 8 s
    expect(s.server.activities.size).toBe(0);
    // Nothing was lost while offline.
    expect(await s.store.maxSeq(rec.activity.clientId)).toBe(61);

    s.server.failWith = null;
    await rec.finish();
    await s.queue.kick(); // connectivity returned
    const srv = [...s.server.activities.values()][0];
    expect(srv.status).toBe('completed');
    expect([...srv.points.keys()].sort((a, b) => a - b)).toEqual(Array.from({ length: 62 }, (_, i) => i));
    expect(s.server.calls.filter((c) => c === 'create')).toHaveLength(4); // 3 failed attempts + 1 success
    expect(s.finished).toHaveLength(1);
    expect(s.timers).toHaveLength(0);
  });

  it('caps the backoff', () => {
    const s = setup();
    expect(s.queue.backoffMs(1)).toBe(2000);
    expect(s.queue.backoffMs(5)).toBe(32_000);
    expect(s.queue.backoffMs(30)).toBe(300_000);
  });

  it('is idempotent when an upload succeeds but its response is lost', async () => {
    const s = setup();
    const rec = await begin(s.deps);
    await rec.ingest(straight(15, 80, { dt: 2 }));
    s.server.loseNextUploadResponse = true;
    await s.queue.kick();
    expect(s.queue.status).toBe('waiting');
    expect((await s.store.getSync(rec.activity.clientId)).uploadedSeq).toBe(-1); // the device does not know it arrived

    await s.fireTimer(); // same batch is sent again
    const srv = [...s.server.activities.values()][0];
    expect(srv.points.size).toBe(41); // de-duplicated by seq
    expect((await s.store.getSync(rec.activity.clientId)).uploadedSeq).toBe(40);
    expect(s.server.calls.filter((c) => c === 'create')).toHaveLength(1);
  });

  it('is idempotent when create or a lifecycle call succeeded but the response was lost', async () => {
    const s = setup();
    const rec = await begin(s.deps);
    await rec.ingest(straight(15, 20, { dt: 2 }));
    await s.queue.kick();
    // Simulate a lost "pause" response: the server is paused, the op is still queued.
    await rec.pause();
    const serverId = (await s.store.getSync(rec.activity.clientId)).serverId!;
    await s.server.transition(serverId, 'pause');
    await s.queue.kick(); // server answers 409 → treated as done
    expect(await s.store.listOps(rec.activity.clientId)).toEqual([]);
    expect(s.queue.status).toBe('idle');
    expect(s.failed).toEqual([]);
  });

  it('survives token expiry: parks without losing data, then resumes after sign-in', async () => {
    const s = setup();
    const rec = await begin(s.deps);
    await rec.ingest(straight(15, 40, { dt: 2 }));
    await s.queue.kick();
    expect([...s.server.activities.values()][0].points.size).toBe(21);

    s.server.failWith = { status: 401, code: 'session_expired' };
    await rec.ingest(straight(15, 40, { dt: 2, startT: T0 + 42_000, startLat: 13.06 }));
    await rec.finish();
    await s.queue.kick();
    expect(s.queue.status).toBe('authRequired');
    expect(s.timers).toHaveLength(0); // no pointless retries while signed out
    expect(s.failed).toEqual([]);
    expect(await s.store.maxSeq(rec.activity.clientId)).toBe(41);
    expect((await s.store.listOps(rec.activity.clientId)).map((o) => o.kind)).toEqual(['finish']);

    s.server.failWith = null; // signed in again
    await s.queue.kick();
    const srv = [...s.server.activities.values()][0];
    expect(srv.status).toBe('completed');
    expect(srv.points.size).toBe(42);
    expect(s.finished).toHaveLength(1);
  });

  it('recovers after the app is killed mid-recording, from the persisted buffer alone', async () => {
    const a = setup();
    a.server.failWith = OFFLINE;
    const rec = await begin(a.deps);
    await rec.ingest(straight(15, 200, { dt: 2 }));
    await a.queue.kick();

    // Process dies. A new process starts with the same database and the same server.
    a.server.failWith = null;
    const b = setup(MemoryTrackingStore.fromSnapshot(a.store.snapshot()), a.server);
    const [stored] = await b.store.listActivities();
    const restored = await Recorder.restore(b.deps, stored);
    b.clock.now = T0 + 300_000;
    await restored.finish();
    await b.queue.kick();

    const srv = [...b.server.activities.values()][0];
    expect(srv.status).toBe('completed');
    expect(srv.points.size).toBe(101);
    expect(b.server.calls.slice(-4)).toEqual(['create', 'start', 'points', 'finish']);
    expect(b.finished).toEqual([[stored.clientId, srv.id]]);
  });

  it('recovers after the app is killed with a finish already queued', async () => {
    const a = setup();
    a.server.failWith = OFFLINE;
    const rec = await begin(a.deps);
    await rec.ingest(straight(15, 60, { dt: 2 }));
    await rec.pause();
    await rec.resume();
    await rec.finish();
    await a.queue.kick();

    a.server.failWith = null;
    const b = setup(MemoryTrackingStore.fromSnapshot(a.store.snapshot()), a.server);
    await b.queue.kick();
    expect(b.server.calls.slice(-6)).toEqual(['create', 'start', 'pause', 'resume', 'points', 'finish']);
    expect([...b.server.activities.values()][0].status).toBe('completed');
    expect(await b.store.listActivities()).toEqual([]);
  });

  it('resumes an upload the server already partly has (create returns its last seq)', async () => {
    const a = setup();
    const rec = await begin(a.deps);
    await rec.ingest(straight(15, 60, { dt: 2 }));
    await a.queue.kick();
    // The device loses its sync cursor (e.g. reinstall of the sync row) but keeps samples and re-queues create.
    await a.store.setSync(rec.activity.clientId, { uploadedSeq: -1, stopServerIds: {} });
    await a.store.enqueueOp({ clientId: rec.activity.clientId, kind: 'create', at: T0 });
    await rec.ingest(straight(15, 20, { dt: 2, startT: T0 + 62_000, startLat: 13.06 }));
    a.server.uploadBatchSizes = [];
    await a.queue.kick();
    expect(a.server.uploadBatchSizes).toEqual([11]); // only the new fixes
    expect(a.server.activities.size).toBe(1);
  });

  it('streams points while recording and paused, with pause / resume in order', async () => {
    const s = setup();
    const rec = await begin(s.deps);
    await rec.ingest(straight(15, 20, { dt: 2 }));
    await s.queue.kick();
    await rec.pause();
    await rec.ingest([{ t: T0 + 30_000, lat: 13.2, lng: 80.25, acc: 5 }]);
    await s.queue.kick();
    await rec.resume();
    await s.queue.kick();
    expect(s.server.calls).toEqual(['create', 'start', 'points', 'pause', 'points', 'resume']);
    const srv = [...s.server.activities.values()][0];
    expect(srv.status).toBe('recording');
    expect(srv.points.get(11)?.paused).toBe(true);
  });

  it('discarding before anything reached the server makes no server call', async () => {
    const s = setup();
    s.server.failWith = OFFLINE;
    const rec = await begin(s.deps);
    await rec.ingest(straight(15, 20, { dt: 2 }));
    await rec.discard();
    s.server.calls = [];
    await s.queue.kick();
    expect(s.server.calls).toEqual([]);
    expect(s.discarded).toEqual([rec.activity.clientId]);
    expect(await s.store.listActivities()).toEqual([]);
    expect(await s.store.maxSeq(rec.activity.clientId)).toBe(-1);
  });

  it('discarding a recording the server knows tells the server and skips pending uploads', async () => {
    const s = setup();
    const rec = await begin(s.deps);
    await rec.ingest(straight(15, 20, { dt: 2 }));
    await s.queue.kick();
    await rec.ingest(straight(15, 20, { dt: 2, startT: T0 + 22_000, startLat: 13.06 }));
    await rec.discard();
    s.server.calls = [];
    await s.queue.kick();
    expect(s.server.calls).toEqual(['discard']);
    expect([...s.server.activities.values()][0].status).toBe('discarded');
    expect(await s.store.listActivities()).toEqual([]);
  });

  it('syncs stops and maps local ids to server ids', async () => {
    const s = setup();
    const rec = await begin(s.deps);
    const ride = straight(15, 20, { dt: 2 });
    await rec.ingest(ride);
    s.clock.now = T0 + 21_000;
    const stop = await rec.addManualStop('Fuel', 'fuel');
    await rec.editStop(stop!.id, { name: 'HP pump' });
    await s.queue.kick();
    const srv = [...s.server.activities.values()][0];
    expect([...srv.stops.values()][0]).toMatchObject({ name: 'HP pump', category: 'fuel', latitude: last(ride).lat, arrivedAt: T0 + 21_000 });
    expect((await s.store.getSync(rec.activity.clientId)).stopServerIds[stop!.id]).toBe('stop-1');
    await rec.removeStop(stop!.id);
    await s.queue.kick();
    expect(srv.stops.size).toBe(0);
  });

  it('a stop removed before it was ever uploaded never reaches the server', async () => {
    const s = setup();
    s.server.failWith = OFFLINE;
    const rec = await begin(s.deps);
    await rec.ingest(standing(20, { dt: 2 }));
    const stop = await rec.addManualStop('Oops', 'other');
    await rec.removeStop(stop!.id);
    s.server.failWith = null;
    await s.queue.kick();
    expect(s.server.calls.filter((c) => c.startsWith('stop'))).toEqual([]);
  });

  it('a rejected stop does not block the recording', async () => {
    const s = setup();
    const rec = await begin(s.deps);
    await rec.ingest(straight(15, 20, { dt: 2 }));
    await rec.addManualStop('Fuel', 'fuel');
    await s.queue.kick();
    // create, start succeeded above; make the next stopAdd of a second stop fail validation.
    await rec.addManualStop('Bad', 'other');
    s.server.failNext = [{ status: 422, code: 'validation_failed' }];
    await rec.finish();
    await s.queue.kick();
    expect([...s.server.activities.values()][0].status).toBe('completed');
    expect(s.failed).toEqual([]);
  });

  it('keeps the data and stops retrying when the server permanently rejects the activity', async () => {
    const s = setup();
    s.server.failNext = [{ status: 422, code: 'validation_failed' }];
    const rec = await begin(s.deps);
    await rec.ingest(straight(15, 20, { dt: 2 }));
    await s.queue.kick();
    expect(s.failed).toEqual([[rec.activity.clientId, 'validation_failed']]);
    expect(s.queue.status).toBe('idle');
    expect(await s.store.maxSeq(rec.activity.clientId)).toBe(10); // samples are still on the device
    s.server.calls = [];
    await s.queue.kick();
    expect(s.server.calls).toEqual([]); // not retried
  });

  it('one failing activity does not stop another from syncing', async () => {
    const s = setup();
    s.server.failNext = [{ status: 422, code: 'validation_failed' }];
    const first = await begin(s.deps);
    await first.finish();
    s.clock.now = T0 + 1000;
    const second = await begin(s.deps);
    await second.ingest(straight(15, 20, { dt: 2, startT: T0 + 1000 }));
    await second.finish();
    await s.queue.kick();
    expect(s.finished.map(([c]) => c)).toEqual([second.activity.clientId]);
  });

  it('runs one pass at a time and picks up work that arrives during a pass', async () => {
    const s = setup();
    const rec = await begin(s.deps);
    await rec.ingest(straight(15, 20, { dt: 2 }));
    const p1 = s.queue.kick();
    await rec.finish();
    const p2 = s.queue.kick();
    await Promise.all([p1, p2]);
    expect(s.server.calls.filter((c) => c === 'create')).toHaveLength(1);
    expect([...s.server.activities.values()][0].status).toBe('completed');
  });
});

describe('SyncQueue account isolation', () => {
  it('never uploads a recording made by another account', async () => {
    const store = new MemoryTrackingStore();
    const server = new FakeServer();
    let n = 0;
    const deps: RecorderDeps = { store, now: () => T0, newId: () => `acc-${++n}` };
    const mine = await Recorder.start(deps, { userId: 'me', type: 'running', title: 'Mine', visibility: 'private' });
    await mine.finish();
    const theirs = await Recorder.start(deps, { userId: 'someone-else', type: 'running', title: 'Theirs', visibility: 'private' });
    await theirs.finish();
    const queue = new SyncQueue({ store, remote: server, accept: (a) => a.userId === 'me' });
    await queue.kick();
    expect([...server.activities.keys()]).toEqual([mine.activity.clientId]);
    expect((await store.listActivities()).map((a) => a.clientId)).toEqual([theirs.activity.clientId]);
  });
});
