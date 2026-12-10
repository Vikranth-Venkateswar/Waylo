import { describe, expect, it } from 'vitest';
import { MemoryTrackingStore } from '../memoryStore';
import { Recorder, type RecorderDeps } from '../recorder';
import { T0, last, north, standing, straight } from './helpers';

function setup(store = new MemoryTrackingStore()) {
  const clock = { now: T0 };
  let n = 0;
  const work: string[] = [];
  const deps: RecorderDeps = { store, now: () => clock.now, newId: () => `id-${++n}`, onWork: (k) => work.push(k) };
  return { store, clock, deps, work };
}

const start = (deps: RecorderDeps, type: 'motorcycle' | 'running' = 'motorcycle') =>
  Recorder.start(deps, { userId: 'user-1', type, title: 'Morning ride', visibility: 'followers' });

describe('Recorder lifecycle', () => {
  it('starts recording and queues create then start', async () => {
    const { deps, store } = setup();
    const rec = await start(deps);
    expect(rec.activity.status).toBe('recording');
    const ops = await store.listOps(rec.activity.clientId);
    expect(ops.map((o) => o.kind)).toEqual(['create', 'start']);
    expect(ops[0].payload).toMatchObject({ type: 'motorcycle', title: 'Morning ride', visibility: 'followers' });
  });

  it('stores every raw fix unfiltered with a monotonic seq, including ones the live filter rejects', async () => {
    const { deps, store } = setup();
    const rec = await start(deps);
    const fixes = straight(15, 20, { dt: 2 });
    fixes.push({ t: T0 + 22_000, lat: 13.2, lng: 80.25, acc: 900 }); // useless accuracy
    fixes.push({ t: T0 + 24_000, lat: north(13.05, 90_000), lng: 80.25, acc: 5 }); // spike
    await rec.ingest(fixes.slice(0, 5));
    await rec.ingest(fixes.slice(5));
    const stored = await store.readSamples(rec.activity.clientId, -1, 1000);
    expect(stored).toHaveLength(fixes.length);
    expect(stored.map((s) => s.seq)).toEqual(fixes.map((_, i) => i));
    expect(last(stored).lat).toBe(last(fixes).lat);
    expect(stored[stored.length - 2].acc).toBe(900);
    // ...while the live distance ignores both bad fixes.
    expect(rec.snapshot().stats.distanceKm).toBeCloseTo(0.3, 1);
  });

  it('drops a fix delivered twice by the OS', async () => {
    const { deps, store } = setup();
    const rec = await start(deps);
    const fixes = straight(15, 10, { dt: 2 });
    await rec.ingest(fixes);
    await rec.ingest([last(fixes)]);
    expect(await store.maxSeq(rec.activity.clientId)).toBe(fixes.length - 1);
  });

  it('keeps sequence numbers monotonic when batches arrive concurrently', async () => {
    const { deps, store } = setup();
    const rec = await start(deps);
    const fixes = straight(15, 40, { dt: 2 });
    await Promise.all([rec.ingest(fixes.slice(0, 7)), rec.ingest(fixes.slice(7, 14)), rec.ingest(fixes.slice(14))]);
    const stored = await store.readSamples(rec.activity.clientId, -1, 1000);
    expect(stored.map((s) => s.seq)).toEqual(fixes.map((_, i) => i));
    expect(stored.map((s) => s.t)).toEqual(fixes.map((f) => f.t));
  });

  it('pause / resume: no distance or time is credited across the pause, and paused fixes are flagged', async () => {
    const { deps, store, clock } = setup();
    const rec = await start(deps);
    const first = straight(15, 60, { dt: 2 });
    await rec.ingest(first);
    clock.now = T0 + 60_000;
    await rec.pause();
    expect(rec.activity.status).toBe('paused');

    // The rider is carried 3 km on a ferry while paused.
    const ferryLat = north(last(first).lat, 3000);
    await rec.ingest([{ t: T0 + 300_000, lat: ferryLat, lng: 80.25, acc: 5, speed: 5 }]);
    clock.now = T0 + 600_000;
    await rec.resume();
    await rec.ingest(straight(15, 60, { dt: 2, startLat: ferryLat, startT: T0 + 600_000 }));
    clock.now = T0 + 660_000;

    const snap = rec.snapshot();
    expect(snap.stats.distanceKm).toBeCloseTo(1.8, 1); // 2 × 900 m, not 4.8 km
    expect(snap.stats.elapsedSec).toBe(120);
    expect(snap.stats.movingSec).toBeGreaterThan(110);
    const stored = await store.readSamples(rec.activity.clientId, -1, 1000);
    expect(stored.filter((s) => s.paused)).toHaveLength(1);
    const ops = await store.listOps(rec.activity.clientId);
    expect(ops.map((o) => o.kind)).toEqual(['create', 'start', 'pause', 'resume']);
    expect(ops[2].at).toBe(T0 + 60_000);
    expect(ops[3].at).toBe(T0 + 600_000);
  });

  it('finish closes an open pause, records the last seq and queues finish', async () => {
    const { deps, store, clock } = setup();
    const rec = await start(deps);
    await rec.ingest(straight(15, 60, { dt: 2 }));
    clock.now = T0 + 60_000;
    await rec.pause();
    clock.now = T0 + 90_000;
    const snap = await rec.finish({ title: 'ECR loop' });
    expect(snap.activity.status).toBe('completed');
    expect(snap.activity.endedAt).toBe(T0 + 90_000);
    expect(snap.stats.elapsedSec).toBe(60);
    const ops = await store.listOps(rec.activity.clientId);
    expect(last(ops)).toMatchObject({ kind: 'finish', at: T0 + 90_000, payload: { lastSeq: 30, title: 'ECR loop' } });
    // Further fixes are ignored once finished.
    expect(await rec.ingest(straight(15, 4, { startT: T0 + 100_000 }))).toBe(0);
  });

  it('discard queues a discard and stops accepting fixes', async () => {
    const { deps, store } = setup();
    const rec = await start(deps);
    await rec.ingest(straight(15, 10, { dt: 2 }));
    await rec.discard();
    expect(rec.activity.status).toBe('discarded');
    expect(last(await store.listOps(rec.activity.clientId)).kind).toBe('discard');
    expect(await rec.ingest(straight(15, 4, { startT: T0 + 100_000 }))).toBe(0);
  });

  it('never fabricates data when no fixes arrive (permission revoked / no signal)', async () => {
    const { deps, store, clock } = setup();
    const rec = await start(deps);
    await rec.ingest(straight(15, 20, { dt: 2 }));
    const before = rec.snapshot(T0 + 20_000);
    clock.now = T0 + 600_000; // ten minutes with no location at all
    const after = rec.snapshot();
    expect(after.stats.distanceKm).toBe(before.stats.distanceKm);
    expect(after.stats.movingSec).toBe(before.stats.movingSec);
    expect(after.trail.length).toBe(before.trail.length);
    expect(after.lastFixAt).toBe(T0 + 20_000);
    expect(after.stats.elapsedSec).toBe(600); // the clock is real time, not GPS
    expect(await store.maxSeq(rec.activity.clientId)).toBe(10);
  });

  it('has no position and no stop placement before the first fix', async () => {
    const { deps } = setup();
    const rec = await start(deps);
    expect(rec.snapshot().position).toBeNull();
    expect(rec.snapshot().accuracyM).toBeNull();
    expect(await rec.addManualStop('Tea', 'food')).toBeNull();
  });
});

describe('Recorder stops', () => {
  it('offers a detected stop, confirms it and closes it on departure', async () => {
    const { deps, store, clock } = setup();
    const rec = await start(deps);
    const ride = straight(15, 60, { dt: 2 });
    const haltLat = last(ride).lat;
    await rec.ingest(ride);
    await rec.ingest(standing(240, { startLat: haltLat, startT: T0 + 62_000, dt: 4 }));
    clock.now = T0 + 302_000;
    const pending = rec.snapshot().pendingStop;
    expect(pending).not.toBeNull();
    expect(pending!.arrivedAt).toBe(T0 + 62_000);
    expect(pending!.durationSec).toBe(240);

    const stop = await rec.confirmStop('Chai break', 'food', 'good tea');
    expect(stop).toMatchObject({ name: 'Chai break', category: 'food', source: 'auto', arrivedAt: T0 + 62_000 });
    expect(stop!.departedAt).toBeUndefined();
    expect(rec.snapshot().activeStopId).toBe(stop!.id);

    await rec.ingest(straight(15, 30, { dt: 2, startLat: haltLat, startT: T0 + 304_000 }));
    const saved = (await store.getActivity(rec.activity.clientId))!.stops[0];
    expect(saved.departedAt).toBeGreaterThan(T0 + 304_000);
    expect(rec.snapshot().activeStopId).toBeNull();
    expect((await store.listOps(rec.activity.clientId)).map((o) => o.kind)).toEqual(['create', 'start', 'stopAdd', 'stopUpdate']);
  });

  it('does not offer an ignored stop again, and ignores short traffic halts', async () => {
    const { deps, clock } = setup();
    const rec = await start(deps);
    await rec.ingest(standing(60, { dt: 4 })); // traffic light
    expect(rec.snapshot().pendingStop).toBeNull();
    await rec.ingest(standing(300, { dt: 4, startT: T0 + 64_000 }));
    clock.now = T0 + 364_000;
    expect(rec.snapshot().pendingStop).not.toBeNull();
    await rec.ignoreStop();
    await rec.ingest(standing(120, { dt: 4, startT: T0 + 368_000 }));
    expect(rec.snapshot().pendingStop).toBeNull();
    expect(rec.activity.stops).toHaveLength(0);
  });

  it('adds, edits and removes a manual stop at the real position', async () => {
    const { deps, store, clock } = setup();
    const rec = await start(deps);
    const ride = straight(15, 20, { dt: 2 });
    await rec.ingest(ride);
    clock.now = T0 + 21_000;
    const stop = await rec.addManualStop('Fuel', 'fuel');
    expect(stop!.coord.latitude).toBe(last(ride).lat);
    expect(stop!.source).toBe('manual');
    await rec.editStop(stop!.id, { name: 'HP pump', note: '95 octane' });
    expect((await store.getActivity(rec.activity.clientId))!.stops[0]).toMatchObject({ name: 'HP pump', note: '95 octane' });
    await rec.removeStop(stop!.id);
    expect(rec.activity.stops).toHaveLength(0);
    expect((await store.listOps(rec.activity.clientId)).map((o) => o.kind)).toEqual(['create', 'start', 'stopAdd', 'stopUpdate', 'stopRemove']);
  });
});

describe('Recorder restart recovery', () => {
  it('rebuilds identical live state from the persisted buffer after the app is killed', async () => {
    const a = setup();
    const rec = await start(a.deps);
    const ride = straight(15, 120, { dt: 2 });
    await rec.ingest(ride);
    await rec.ingest(standing(240, { startLat: last(ride).lat, startT: T0 + 122_000, dt: 4 }));
    a.clock.now = T0 + 362_000;
    await rec.confirmStop('Viewpoint', 'photo');
    const before = rec.snapshot();

    // App killed: only what was written to the store survives.
    const b = setup(MemoryTrackingStore.fromSnapshot(a.store.snapshot()));
    b.clock.now = T0 + 362_000;
    const [stored] = await b.store.listActivities();
    expect(stored.status).toBe('recording');
    const restored = await Recorder.restore(b.deps, stored);
    const after = restored.snapshot();

    expect(after.stats).toEqual(before.stats);
    expect(after.trail).toEqual(before.trail);
    expect(after.activity.stops).toEqual(before.activity.stops);
    expect(after.activeStopId).toBe(before.activeStopId);
    expect(after.pendingStop).toBeNull();
    expect(after.sampleCount).toBe(before.sampleCount);

    // Recording continues with the next sequence number and no duplicate ops.
    await restored.ingest(straight(15, 10, { dt: 2, startLat: last(ride).lat, startT: T0 + 364_000 }));
    const all = await b.store.readSamples(stored.clientId, -1, 10_000);
    expect(all.map((s) => s.seq)).toEqual(all.map((_, i) => i));
    expect((await b.store.listOps(stored.clientId)).filter((o) => o.kind === 'create')).toHaveLength(1);
  });

  it('can back-date a pause to the last fix when a recording was cut off', async () => {
    const a = setup();
    const rec = await start(a.deps);
    await rec.ingest(straight(15, 60, { dt: 2 }));

    const b = setup(MemoryTrackingStore.fromSnapshot(a.store.snapshot()));
    b.clock.now = T0 + 3 * 3600_000; // reopened three hours later
    const restored = await Recorder.restore(b.deps, (await b.store.listActivities())[0]);
    await restored.pause(restored.snapshot().lastFixAt ?? undefined);
    expect(restored.activity.status).toBe('paused');
    expect(restored.snapshot().stats.elapsedSec).toBe(60); // not three hours
    const snap = await restored.finish();
    expect(snap.stats.elapsedSec).toBe(60);
    expect(snap.stats.distanceKm).toBeCloseTo(0.9, 1);
  });

  it('restores a paused recording as paused', async () => {
    const a = setup();
    const rec = await start(a.deps);
    await rec.ingest(straight(15, 30, { dt: 2 }));
    a.clock.now = T0 + 30_000;
    await rec.pause();
    const b = setup(MemoryTrackingStore.fromSnapshot(a.store.snapshot()));
    b.clock.now = T0 + 500_000;
    const restored = await Recorder.restore(b.deps, (await b.store.listActivities())[0]);
    expect(restored.activity.status).toBe('paused');
    expect(restored.snapshot().stats.elapsedSec).toBe(30);
  });
});
