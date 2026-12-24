/**
 * Device side of the tracking engine: connects expo-location, SQLite, the
 * network and the app lifecycle to the pure recorder and sync queue.
 *
 * GPS recording does not depend on any map provider or map key.
 */
import * as Crypto from 'expo-crypto';
import * as Location from 'expo-location';
import * as Network from 'expo-network';
import { AppState } from 'react-native';
import { canTrackInBackground, isLiveMode } from '../config/runtime';
import { BRAND } from '../constants/brand';
import { activitiesRemote } from '../services/http/activities';
import { shareFromBackground } from '../services/realtime/backgroundShare';
import type { StopCategory, Visibility } from '../types/models';
import { MemoryTrackingStore } from './memoryStore';
import { getReadiness } from './permissions';
import { profileFor } from './profiles';
import { Recorder, type RecorderSnapshot, type StartInput } from './recorder';
import { SyncQueue, type SyncStatus } from './sync';
import type { LocalStop, LocationFix, TrackingStore, TripDestination } from './types';

export const LOCATION_TASK = 'waylo-activity-location';

/** A condition the rider should know about while recording. Null when all is well. */
export type TrackingIssue =
  | 'permissionRevoked'
  | 'servicesOff'
  | 'reducedAccuracy'
  | 'noSignal'
  /** Recording will stop when the app leaves the screen (no "Always" permission, or Expo Go). */
  | 'foregroundOnly';

export interface EngineState {
  snapshot: RecorderSnapshot | null;
  issue: TrackingIssue | null;
  /** True while location updates are delivered by the background-capable task. */
  background: boolean;
  sync: SyncStatus;
  /** Set when recordings survive only until the app closes (SQLite unavailable). */
  volatile: boolean;
}

type Listener = (state: EngineState) => void;

export interface EngineEvents {
  onFinished?: (clientId: string, serverId: string) => void;
  onDiscarded?: (clientId: string) => void;
  onFailed?: (clientId: string, code: string) => void;
}

const NO_SIGNAL_AFTER_MS = 30_000;
const HEALTH_CHECK_EVERY_MS = 15_000;
/** While recording, points are uploaded at most this often (lifecycle changes go immediately). */
const UPLOAD_EVERY_MS = 20_000;

const toFix = (l: Location.LocationObject): LocationFix => {
  const c = l.coords;
  const fix: LocationFix = { t: Math.round(l.timestamp), lat: c.latitude, lng: c.longitude };
  // Only real readings are kept. Android reports 0 / iOS reports -1 when a value is unknown.
  if (c.altitude !== null && c.altitude !== undefined && Number.isFinite(c.altitude) && c.altitudeAccuracy !== null && (c.altitudeAccuracy ?? -1) > 0) {
    fix.alt = c.altitude;
    fix.altAcc = c.altitudeAccuracy as number;
  }
  if (c.speed !== null && c.speed !== undefined && c.speed >= 0) fix.speed = c.speed;
  if (c.heading !== null && c.heading !== undefined && c.heading >= 0) fix.heading = c.heading;
  if (c.accuracy !== null && c.accuracy !== undefined && c.accuracy >= 0) fix.acc = c.accuracy;
  return fix;
};

class TrackingEngine {
  private store: TrackingStore | null = null;
  private opening: Promise<TrackingStore> | null = null;
  private recorder: Recorder | null = null;
  private restoring: Promise<void> | null = null;
  private sync: SyncQueue | null = null;
  private listeners = new Set<Listener>();
  private events: EngineEvents = {};
  private watcher: Location.LocationSubscription | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private lastHealthCheck = 0;
  private lastUploadKick = 0;
  private recordingSince = 0;
  private wired = false;
  private userId: string | null = null;
  private state: EngineState = { snapshot: null, issue: null, background: false, sync: 'idle', volatile: false };

  /* ───────── wiring ───────── */

  setEvents(events: EngineEvents) {
    this.events = events;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => {
      this.listeners.delete(fn);
    };
  }

  getState() {
    return this.state;
  }

  private emit(patch: Partial<EngineState> = {}) {
    this.state = { ...this.state, ...patch, snapshot: this.recorder?.isActive ? this.recorder.snapshot() : null };
    this.listeners.forEach((fn) => fn(this.state));
  }

  private async getStore(): Promise<TrackingStore> {
    if (this.store) return this.store;
    if (!this.opening) {
      this.opening = (async () => {
        try {
          const { SqliteTrackingStore } = await import('./sqliteStore');
          this.store = await SqliteTrackingStore.open();
        } catch {
          // Should not happen on a device; keep recording in memory rather than refusing to record.
          this.store = new MemoryTrackingStore();
          this.state = { ...this.state, volatile: true };
        }
        return this.store;
      })();
    }
    return this.opening;
  }

  private async getSync(): Promise<SyncQueue> {
    if (this.sync) return this.sync;
    const store = await this.getStore();
    this.sync = new SyncQueue({
      store,
      remote: activitiesRemote,
      // A recording is only ever uploaded by the account that made it.
      accept: (a) => !!this.userId && a.userId === this.userId,
      events: {
        onFinished: (c, s) => this.events.onFinished?.(c, s),
        onDiscarded: (c) => this.events.onDiscarded?.(c),
        onFailed: (c, code) => this.events.onFailed?.(c, code),
        onStatus: (status) => this.emit({ sync: status }),
      },
    });
    return this.sync;
  }

  private recorderDeps() {
    return {
      store: this.store!,
      now: () => Date.now(),
      newId: () => Crypto.randomUUID(),
      onChange: () => this.emit(),
      onWork: (kind: 'op' | 'samples') => {
        if (kind === 'samples' && Date.now() - this.lastUploadKick < UPLOAD_EVERY_MS) return;
        this.kickSync();
      },
    };
  }

  /** Uploads whatever is waiting. Safe to call at any time; does nothing in demo mode. */
  kickSync() {
    if (!isLiveMode) return;
    this.lastUploadKick = Date.now();
    void this.getSync()
      .then((s) => s.kick())
      .catch(() => undefined);
  }

  /** Listens for connectivity and app-state changes. Idempotent. */
  private wire() {
    if (this.wired) return;
    this.wired = true;
    AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      this.kickSync();
      if (this.recorder?.isActive) {
        void this.checkHealth(true);
        void this.ensureSource();
      }
    });
    try {
      Network.addNetworkStateListener((s) => {
        if (s.isConnected && s.isInternetReachable !== false) this.kickSync();
      });
    } catch {
      // Connectivity events are an optimisation; the backoff timer still retries.
    }
  }

  /* ───────── launch / recovery ───────── */

  /**
   * Call once at launch (signed in, live mode). Uploads anything left from a
   * previous run and, if a recording was in progress, brings it back:
   *  - still receiving background updates → carries on recording;
   *  - cut off (app killed, phone restarted) → restored as PAUSED from the last
   *    fix, so the rider can resume, finish or discard it. No time or distance
   *    is invented for the gap.
   */
  async init(userId: string): Promise<void> {
    if (!isLiveMode) return;
    this.userId = userId;
    this.wire();
    await this.restore(userId, 'launch');
    this.kickSync();
  }

  private restore(userId: string | null, reason: 'launch' | 'task'): Promise<void> {
    if (this.recorder?.isActive) return Promise.resolve();
    if (!this.restoring) {
      this.restoring = (async () => {
        const store = await this.getStore();
        const all = await store.listActivities();
        const active = all.filter((a) => (a.status === 'recording' || a.status === 'paused') && (!userId || a.userId === userId)).pop();
        if (!active) return;
        const rec = await Recorder.restore(this.recorderDeps(), active);
        this.recorder = rec;
        const updating = await this.isTaskRunning();
        if (reason === 'launch' && rec.activity.status === 'recording' && !updating) {
          await rec.pause(rec.snapshot().lastFixAt ?? rec.activity.startedAt);
        }
        if (rec.activity.status === 'recording') {
          this.recordingSince = Date.now();
          if (reason === 'launch') await this.ensureSource();
        }
        this.startTicker();
        this.emit({ background: updating });
      })().finally(() => {
        this.restoring = null;
      });
    }
    return this.restoring;
  }

  private async isTaskRunning(): Promise<boolean> {
    if (!canTrackInBackground) return false;
    try {
      return await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK);
    } catch {
      return false;
    }
  }

  /* ───────── location source ───────── */

  /**
   * Starts location updates for the current activity. With "Always" permission
   * in a development / production build the background-capable task is used
   * (Android foreground service with a persistent notification, iOS background
   * location mode). Otherwise a foreground watcher is used and recording only
   * continues while the app is on screen.
   */
  private async ensureSource() {
    const rec = this.recorder;
    if (!rec || rec.activity.status !== 'recording') return;
    const profile = profileFor(rec.activity.type);
    const readiness = await getReadiness();
    if (readiness.foreground !== 'granted' || !readiness.servicesEnabled) {
      await this.stopSource();
      this.emit({ issue: readiness.foreground !== 'granted' ? 'permissionRevoked' : 'servicesOff', background: false });
      return;
    }
    const accuracy = profile.iosActivity === 'automotive' ? Location.Accuracy.BestForNavigation : Location.Accuracy.Highest;
    const useTask = canTrackInBackground && readiness.background === 'granted';

    if (useTask) {
      try {
        if (!(await this.isTaskRunning())) {
          await Location.startLocationUpdatesAsync(LOCATION_TASK, {
            accuracy,
            timeInterval: profile.timeIntervalMs,
            distanceInterval: profile.distanceIntervalM,
            // Let the OS hand fixes over in small batches to save battery; nothing is dropped.
            deferredUpdatesInterval: profile.timeIntervalMs,
            pausesUpdatesAutomatically: false,
            showsBackgroundLocationIndicator: true,
            activityType:
              profile.iosActivity === 'automotive' ? Location.ActivityType.AutomotiveNavigation : profile.iosActivity === 'fitness' ? Location.ActivityType.Fitness : Location.ActivityType.Other,
            foregroundService: {
              notificationTitle: `${BRAND.name} is recording your activity`,
              notificationBody: 'Tap to return to the recording. Location is used until you finish or pause.',
              notificationColor: '#2F7BFF',
              killServiceOnDestroy: false,
            },
          });
        }
        this.watcher?.remove();
        this.watcher = null;
        this.emit({ background: true, issue: readiness.precise ? null : 'reducedAccuracy' });
        return;
      } catch {
        // Fall through to the foreground watcher (e.g. the service could not start from the background).
      }
    }

    if (!this.watcher) {
      this.watcher = await Location.watchPositionAsync(
        { accuracy, timeInterval: profile.timeIntervalMs, distanceInterval: profile.distanceIntervalM, mayShowUserSettingsDialog: true },
        (location) => void this.ingest([location]),
        () => void this.checkHealth(true),
      );
    }
    this.emit({ background: false, issue: readiness.precise ? 'foregroundOnly' : 'reducedAccuracy' });
  }

  private async stopSource() {
    this.watcher?.remove();
    this.watcher = null;
    if (await this.isTaskRunning()) await Location.stopLocationUpdatesAsync(LOCATION_TASK).catch(() => undefined);
  }

  /** Entry point for fixes from the foreground watcher. */
  private async ingest(locations: Location.LocationObject[]) {
    const rec = this.recorder;
    if (!rec?.isActive) return;
    // Mocked locations (developer option) are not real GPS: never record them as a real track.
    const real = locations.filter((l) => !l.mocked || __DEV__);
    await rec.ingest(real.map(toFix));
    if (this.state.issue === 'noSignal') this.emit({ issue: this.state.background ? null : 'foregroundOnly' });
  }

  /**
   * Entry point for the background task. The JS runtime may have been started
   * just for this delivery, so the recorder is restored from disk when needed.
   */
  async ingestFromTask(locations: Location.LocationObject[]) {
    if (!isLiveMode) return;
    if (!this.recorder?.isActive) await this.restore(this.userId, 'task');
    const rec = this.recorder;
    if (!rec?.isActive) {
      // Updates are arriving for a recording that no longer exists: stop them.
      await this.stopSource();
      return;
    }
    await this.ingest(locations);
    // Screen off: keep the rider's marker on the group map fresh (only if they are sharing).
    if (rec.activity.status === 'recording') await shareFromBackground(locations);
  }

  /* ───────── health ───────── */

  private startTicker() {
    if (this.ticker) return;
    this.ticker = setInterval(() => {
      const rec = this.recorder;
      if (!rec?.isActive) {
        this.stopTicker();
        return;
      }
      const now = Date.now();
      if (now - this.lastHealthCheck > HEALTH_CHECK_EVERY_MS) void this.checkHealth(false);
      this.emit();
    }, 1000);
  }

  private stopTicker() {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
  }

  /** Detects permission revoked mid-activity, location switched off, reduced accuracy and loss of signal. */
  private async checkHealth(restartSource: boolean) {
    const rec = this.recorder;
    if (!rec || rec.activity.status !== 'recording') return;
    this.lastHealthCheck = Date.now();
    let readiness;
    try {
      readiness = await getReadiness();
    } catch {
      return;
    }
    if (readiness.foreground !== 'granted') {
      await this.stopSource();
      this.emit({ issue: 'permissionRevoked', background: false });
      return;
    }
    if (!readiness.servicesEnabled) {
      this.emit({ issue: 'servicesOff' });
      return;
    }
    const wasBlocked = this.state.issue === 'permissionRevoked' || this.state.issue === 'servicesOff';
    if (wasBlocked || restartSource) await this.ensureSource();
    const lastFix = rec.snapshot().lastFixAt ?? this.recordingSince;
    if (Date.now() - Math.max(lastFix, this.recordingSince) > NO_SIGNAL_AFTER_MS) {
      this.emit({ issue: 'noSignal' });
    } else if (this.state.issue === 'noSignal' || wasBlocked) {
      this.emit({ issue: !readiness.precise ? 'reducedAccuracy' : this.state.background ? null : 'foregroundOnly' });
    }
  }

  /* ───────── lifecycle ───────── */

  get hasActiveRecording() {
    return !!this.recorder?.isActive;
  }

  /** Starts a recording. The caller must have obtained foreground location permission first. */
  async start(input: StartInput): Promise<void> {
    if (this.recorder?.isActive) throw new Error('A recording is already in progress');
    this.userId = input.userId;
    await this.getStore();
    this.wire();
    this.recorder = await Recorder.start(this.recorderDeps(), input);
    this.recordingSince = Date.now();
    this.startTicker();
    this.emit({ issue: null });
    await this.ensureSource();
    this.kickSync();
  }

  async pause() {
    await this.recorder?.pause();
    // Location stays off while paused: nothing is collected that the rider did not ask for.
    await this.stopSource();
    this.emit({ background: false, issue: null });
  }

  async resume() {
    const rec = this.recorder;
    if (!rec) return;
    await rec.resume();
    this.recordingSince = Date.now();
    this.startTicker();
    this.emit({ issue: null });
    await this.ensureSource();
  }

  /** Ends the recording and returns its final live snapshot. The upload continues in the background. */
  async finish(patch?: { title?: string; visibility?: Visibility }): Promise<RecorderSnapshot | null> {
    const rec = this.recorder;
    if (!rec) return null;
    await this.stopSource();
    const snap = await rec.finish(patch);
    this.recorder = null;
    this.stopTicker();
    this.emit({ issue: null, background: false });
    this.kickSync();
    return snap;
  }

  async discard() {
    const rec = this.recorder;
    if (!rec) return;
    await this.stopSource();
    await rec.discard();
    this.recorder = null;
    this.stopTicker();
    this.emit({ issue: null, background: false });
    if (isLiveMode) this.kickSync();
  }

  confirmStop(name: string, category: StopCategory, note?: string) {
    return this.recorder?.confirmStop(name, category, note) ?? Promise.resolve(null);
  }
  ignoreStop() {
    return this.recorder?.ignoreStop() ?? Promise.resolve();
  }
  addManualStop(name: string, category: StopCategory, note?: string) {
    return this.recorder?.addManualStop(name, category, note) ?? Promise.resolve(null);
  }
  editStop(stopId: string, patch: Partial<Pick<LocalStop, 'name' | 'category' | 'note'>>) {
    return this.recorder?.editStop(stopId, patch) ?? Promise.resolve();
  }
  removeStop(stopId: string) {
    return this.recorder?.removeStop(stopId) ?? Promise.resolve();
  }
  /** Sets, changes or clears where the rider is heading; synced in the background. */
  async setDestination(destination: TripDestination | null) {
    await this.recorder?.setDestination(destination);
    this.kickSync();
  }

  /**
   * Sign-out: stop collecting location immediately. An unfinished recording
   * stays on the device (paused) and is offered again when the same account
   * signs back in; it is never uploaded under another account.
   */
  async handleSignOut() {
    if (this.recorder?.isActive) {
      await this.recorder.pause();
      await this.stopSource();
    }
    this.recorder = null;
    this.userId = null;
    this.stopTicker();
    this.sync?.stop();
    this.emit({ issue: null, background: false });
  }

  /** Account deletion: remove every recording stored on this device. */
  async wipe() {
    await this.stopSource();
    this.recorder = null;
    this.stopTicker();
    this.sync?.stop();
    const store = await this.getStore();
    for (const a of await store.listActivities()) await store.deleteActivity(a.clientId);
    this.emit({ issue: null, background: false });
  }
}

export const tracker = new TrackingEngine();
