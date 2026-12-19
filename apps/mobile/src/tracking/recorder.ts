/**
 * The recorder owns one activity's lifecycle and its live numbers:
 *
 *   DRAFT → READY → RECORDING ⇄ PAUSED → COMPLETED | DISCARDED
 *
 * It is pure TypeScript: fixes are pushed in (`ingest`), storage and the clock
 * are injected. Every raw fix is persisted before anything else happens to it,
 * so a crash never loses more than the batch in flight, and the live state can
 * always be rebuilt by replaying the stored samples (`Recorder.restore`).
 */
import type { ActivityType, LatLng, StopCategory, Visibility } from '../types/models';
import { createFilterState, filterSample, resetAnchor, type FilterState } from './filter';
import { applyFix, createLiveStats, deriveStats, type DerivedStats, type LiveStats } from './liveStats';
import { profileFor, type TrackingProfile } from './profiles';
import { createStopState, feedStop, openManualStop, type StopState } from './stopDetector';
import type { LocalActivity, LocalStop, LocationFix, OpKind, RawSample, TrackingStore, TripDestination } from './types';

export interface RecorderDeps {
  store: TrackingStore;
  now: () => number;
  newId: () => string;
  /** Called after any state change that the UI should reflect. */
  onChange?: () => void;
  /** Called when there is something new to upload: a lifecycle operation, or more samples. */
  onWork?: (kind: 'op' | 'samples') => void;
}

export interface StartInput {
  userId: string;
  type: ActivityType;
  title: string;
  visibility: Visibility;
  groupId?: string;
  destination?: TripDestination | null;
}

export interface PendingStopInfo {
  coord: LatLng;
  arrivedAt: number;
  distanceM: number;
}

export interface RecorderSnapshot {
  activity: LocalActivity;
  stats: DerivedStats;
  hasElevation: boolean;
  elevationGainM: number;
  elevationLossM: number;
  trail: LatLng[];
  position: LatLng | null;
  accuracyM: number | null;
  lastFixAt: number | null;
  pendingStop: (PendingStopInfo & { durationSec: number }) | null;
  activeStopId: string | null;
  sampleCount: number;
}

const REPLAY_CHUNK = 2000;

export class Recorder {
  activity: LocalActivity;
  private profile: TrackingProfile;
  private filter: FilterState = createFilterState();
  private stats: LiveStats = createLiveStats();
  private stop: StopState = createStopState();
  private pending: PendingStopInfo | null = null;
  private activeStopId: string | null = null;
  private nextSeq = 0;
  private lastRaw: { t: number; lat: number; lng: number } | null = null;
  /** Serialises writes so sequence numbers stay monotonic. */
  private chain: Promise<unknown> = Promise.resolve();

  private constructor(
    activity: LocalActivity,
    private deps: RecorderDeps,
  ) {
    this.activity = activity;
    this.profile = profileFor(activity.type);
  }

  /** Creates the activity locally and starts recording. The server calls are queued, not awaited. */
  static async start(deps: RecorderDeps, input: StartInput): Promise<Recorder> {
    const now = deps.now();
    const activity: LocalActivity = {
      clientId: deps.newId(),
      userId: input.userId,
      type: input.type,
      title: input.title,
      visibility: input.visibility,
      groupId: input.groupId,
      status: 'recording',
      createdAt: now,
      startedAt: now,
      pauses: [],
      stops: [],
      dismissedStops: [],
      destination: input.destination ?? null,
    };
    const rec = new Recorder(activity, deps);
    await deps.store.saveActivity(activity);
    await rec.enqueue('create', now, { type: input.type, title: input.title, visibility: input.visibility, groupId: input.groupId });
    // The create call carries the destination; later changes go up as 'destination' operations.
    await rec.enqueue('start', now);
    deps.onChange?.();
    return rec;
  }

  /**
   * Rebuilds a recorder for an activity that was in progress when the app
   * stopped, by replaying its stored samples through the same pipeline.
   */
  static async restore(deps: RecorderDeps, activity: LocalActivity): Promise<Recorder> {
    const rec = new Recorder(activity, deps);
    let after = -1;
    for (;;) {
      const chunk = await deps.store.readSamples(activity.clientId, after, REPLAY_CHUNK);
      if (chunk.length === 0) break;
      for (const s of chunk) rec.process(s, true);
      after = chunk[chunk.length - 1].seq;
    }
    rec.nextSeq = after + 1;
    return rec;
  }

  get isActive() {
    return this.activity.status === 'recording' || this.activity.status === 'paused';
  }

  private enqueue(kind: OpKind, at: number, payload?: Record<string, unknown>) {
    return this.deps.store.enqueueOp({ clientId: this.activity.clientId, kind, at, payload }).then((op) => {
      this.deps.onWork?.('op');
      return op;
    });
  }

  private run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(fn, fn);
    this.chain = next.catch(() => undefined);
    return next;
  }

  private async save() {
    await this.deps.store.saveActivity(this.activity);
    this.deps.onChange?.();
  }

  /** Accepts fixes from the location provider. Safe to call from the foreground watcher and the background task. */
  ingest(fixes: LocationFix[]): Promise<number> {
    return this.run(async () => {
      if (!this.isActive || fixes.length === 0) return 0;
      const paused = this.activity.status === 'paused';
      const batch: RawSample[] = [];
      for (const f of [...fixes].sort((a, b) => a.t - b.t)) {
        // The OS can deliver the same fix twice (foreground + background listeners).
        if (this.lastRaw && this.lastRaw.t === f.t && this.lastRaw.lat === f.lat && this.lastRaw.lng === f.lng) continue;
        this.lastRaw = { t: f.t, lat: f.lat, lng: f.lng };
        const sample: RawSample = { ...f, seq: this.nextSeq++ };
        if (paused) sample.paused = true;
        batch.push(sample);
      }
      if (batch.length === 0) return 0;
      // Persist first: the raw fix is the record of truth.
      await this.deps.store.appendSamples(this.activity.clientId, batch);
      let stopsChanged = false;
      for (const s of batch) stopsChanged = this.process(s, false) || stopsChanged;
      if (stopsChanged) await this.deps.store.saveActivity(this.activity);
      this.deps.onChange?.();
      this.deps.onWork?.('samples');
      return batch.length;
    });
  }

  /** Runs one sample through filter → stats → stop detection. Returns true when `activity.stops` changed. */
  private process(s: RawSample, replay: boolean): boolean {
    this.lastRaw = { t: s.t, lat: s.lat, lng: s.lng };
    if (s.paused) {
      // A pause breaks the track: no distance is credited across it.
      this.filter = resetAnchor(this.filter);
    }
    const { state, result } = filterSample(this.filter, s, this.profile);
    this.filter = state;
    this.stats = applyFix(this.stats, s, result, this.profile);
    if (!result.ok) return false;

    const fed = feedStop(this.stop, { t: s.t, lat: s.lat, lng: s.lng, kind: result.kind, distanceM: this.stats.distanceM }, this.profile);
    this.stop = fed.state;
    const ev = fed.event;
    if (!ev) return false;

    if (ev.type === 'detected') {
      if (this.activeStopId) return false;
      const known = this.activity.stops.find((st) => st.arrivedAt === ev.arrivedAt);
      if (known) {
        if (known.departedAt === undefined) this.activeStopId = known.id;
        return false;
      }
      if (this.activity.dismissedStops.includes(ev.arrivedAt)) return false;
      this.pending = { coord: { latitude: ev.lat, longitude: ev.lng }, arrivedAt: ev.arrivedAt, distanceM: ev.distanceM };
      return false;
    }

    // departed
    if (this.pending && this.pending.arrivedAt === ev.arrivedAt) this.pending = null;
    if (!this.activeStopId) return false;
    const stop = this.activity.stops.find((st) => st.id === this.activeStopId);
    this.activeStopId = null;
    if (!stop || stop.departedAt !== undefined) return false;
    stop.departedAt = ev.departedAt;
    if (!replay) void this.enqueue('stopUpdate', ev.departedAt, { stopId: stop.id });
    return true;
  }

  /**
   * Pauses the recording. `at` back-dates the pause, used when the app finds a
   * recording that was cut off: the pause then starts at the last fix received.
   */
  pause(at?: number): Promise<void> {
    return this.run(async () => {
      if (this.activity.status !== 'recording') return;
      const now = Math.max(this.activity.startedAt ?? 0, at ?? this.deps.now());
      this.activity.status = 'paused';
      this.activity.pauses.push([now]);
      this.filter = resetAnchor(this.filter);
      this.stats = { ...this.stats, currentSpeedMps: 0, recentSpeeds: [] };
      await this.save();
      await this.enqueue('pause', now);
    });
  }

  resume(): Promise<void> {
    return this.run(async () => {
      if (this.activity.status !== 'paused') return;
      const now = this.deps.now();
      const open = this.activity.pauses[this.activity.pauses.length - 1];
      if (open && open[1] === undefined) open[1] = now;
      this.activity.status = 'recording';
      this.filter = resetAnchor(this.filter);
      this.stop = this.activeStopId ? this.stop : createStopState();
      await this.save();
      await this.enqueue('resume', now);
    });
  }

  /** Ends the recording. The upload of remaining points and the finish call are queued. */
  finish(patch?: { title?: string; visibility?: Visibility }): Promise<RecorderSnapshot> {
    return this.run(async () => {
      const now = this.deps.now();
      if (this.isActive) {
        const open = this.activity.pauses[this.activity.pauses.length - 1];
        if (open && open[1] === undefined) open[1] = now;
        const active = this.activity.stops.find((st) => st.id === this.activeStopId);
        if (active && active.departedAt === undefined) {
          active.departedAt = now;
          await this.enqueue('stopUpdate', now, { stopId: active.id });
        }
        this.activeStopId = null;
        this.pending = null;
        this.activity.status = 'completed';
        this.activity.endedAt = now;
        if (patch?.title) this.activity.title = patch.title;
        if (patch?.visibility) this.activity.visibility = patch.visibility;
        this.stats = { ...this.stats, currentSpeedMps: 0 };
        await this.save();
        await this.enqueue('finish', now, { lastSeq: this.nextSeq - 1, title: this.activity.title, visibility: this.activity.visibility });
      }
      return this.snapshot();
    });
  }

  discard(): Promise<void> {
    return this.run(async () => {
      if (!this.isActive) return;
      const now = this.deps.now();
      this.activity.status = 'discarded';
      this.activity.endedAt = now;
      this.pending = null;
      this.activeStopId = null;
      await this.save();
      await this.enqueue('discard', now);
    });
  }

  /** Sets, changes or clears (null) where the rider is heading. Works while recording or paused. */
  setDestination(destination: TripDestination | null): Promise<void> {
    return this.run(async () => {
      if (!this.isActive) return;
      this.activity.destination = destination;
      await this.save();
      await this.enqueue('destination', this.deps.now());
    });
  }

  /** Turns the detected standstill into a named stop. */
  confirmStop(name: string, category: StopCategory, note?: string): Promise<LocalStop | null> {
    return this.run(async () => {
      const p = this.pending;
      if (!p || !this.isActive) return null;
      const stillThere = this.stop.candidate?.since === p.arrivedAt;
      const stop: LocalStop = {
        id: this.deps.newId(),
        name: name.trim() || 'Stop',
        category,
        coord: p.coord,
        arrivedAt: p.arrivedAt,
        departedAt: stillThere ? undefined : (this.stats.lastFixAt ?? this.deps.now()),
        distanceM: p.distanceM,
        source: 'auto',
        note: note?.trim() || undefined,
      };
      this.activity.stops.push(stop);
      this.pending = null;
      this.activeStopId = stillThere ? stop.id : null;
      await this.save();
      await this.enqueue('stopAdd', this.deps.now(), { stopId: stop.id });
      return stop;
    });
  }

  ignoreStop(): Promise<void> {
    return this.run(async () => {
      if (!this.pending) return;
      this.activity.dismissedStops.push(this.pending.arrivedAt);
      this.pending = null;
      await this.save();
    });
  }

  /** Marks a stop at the current position. Needs a position: a stop is never placed at a made-up location. */
  addManualStop(name: string, category: StopCategory, note?: string): Promise<LocalStop | null> {
    return this.run(async () => {
      const pos = this.stats.position;
      if (!pos || !this.isActive) return null;
      const now = this.deps.now();
      // Close a stop that is still open: two stops cannot be in progress at once.
      const open = this.activity.stops.find((st) => st.id === this.activeStopId);
      if (open && open.departedAt === undefined) {
        open.departedAt = now;
        await this.enqueue('stopUpdate', now, { stopId: open.id });
      }
      const stop: LocalStop = {
        id: this.deps.newId(),
        name: name.trim() || 'Stop',
        category,
        coord: pos,
        arrivedAt: now,
        distanceM: this.stats.distanceM,
        source: 'manual',
        note: note?.trim() || undefined,
      };
      this.activity.stops.push(stop);
      this.pending = null;
      this.activeStopId = stop.id;
      this.stop = openManualStop(pos.latitude, pos.longitude, now, this.stats.distanceM);
      await this.save();
      await this.enqueue('stopAdd', now, { stopId: stop.id });
      return stop;
    });
  }

  editStop(stopId: string, patch: Partial<Pick<LocalStop, 'name' | 'category' | 'note'>>): Promise<void> {
    return this.run(async () => {
      const stop = this.activity.stops.find((st) => st.id === stopId);
      if (!stop) return;
      Object.assign(stop, patch);
      await this.save();
      await this.enqueue('stopUpdate', this.deps.now(), { stopId });
    });
  }

  removeStop(stopId: string): Promise<void> {
    return this.run(async () => {
      const before = this.activity.stops.length;
      this.activity.stops = this.activity.stops.filter((st) => st.id !== stopId);
      if (this.activity.stops.length === before) return;
      if (this.activeStopId === stopId) this.activeStopId = null;
      await this.save();
      await this.enqueue('stopRemove', this.deps.now(), { stopId });
    });
  }

  snapshot(now: number = this.deps.now()): RecorderSnapshot {
    const p = this.pending;
    return {
      activity: this.activity,
      stats: deriveStats(this.stats, this.activity, now, this.profile),
      hasElevation: this.stats.hasElevation,
      elevationGainM: this.stats.elevationGainM,
      elevationLossM: this.stats.elevationLossM,
      trail: this.stats.trail,
      position: this.stats.position,
      accuracyM: this.stats.accuracyM,
      lastFixAt: this.stats.lastFixAt,
      pendingStop: p ? { ...p, durationSec: Math.max(0, Math.round(((this.stats.lastFixAt ?? now) - p.arrivedAt) / 1000)) } : null,
      activeStopId: this.activeStopId,
      sampleCount: this.nextSeq,
    };
  }
}
