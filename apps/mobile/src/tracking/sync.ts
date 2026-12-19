/**
 * Upload queue for recordings. Pure TypeScript: the store, the API and the
 * timer are injected.
 *
 * Guarantees
 *  - Operations for one activity reach the server in the order they happened:
 *    create → start → (pause / resume / stops) → finish | discard.
 *  - Points go up in batches with their monotonic `seq`; the server ignores
 *    sequence numbers it already has, so a batch that is re-sent after a lost
 *    response is harmless.
 *  - `finish` is only sent after every point up to the end of the recording
 *    has been acknowledged.
 *  - Nothing is deleted from the device until the server has confirmed it.
 *  - Failures that may heal (offline, timeout, 5xx, 429) are retried with
 *    exponential backoff. An expired session parks the queue until `kick()` is
 *    called again after sign-in. A permanent rejection marks the activity and
 *    keeps its data on the device.
 */
import type { LocalActivity, LocalStop, PendingOp, RawSample, SyncState, TrackingStore, TripDestination } from './types';

export interface RemoteError {
  status: number;
  code: string;
  message?: string;
}

export interface StopPayload {
  name: string;
  category: string;
  note?: string;
  latitude: number;
  longitude: number;
  arrivedAt: number;
  departedAt?: number;
}

/** The server calls the queue needs. Implemented by services/http/activities.ts. */
export interface ActivitiesRemote {
  create(input: { clientId: string; type: string; title?: string; visibility?: string; groupId?: string; destination?: TripDestination }): Promise<{ id: string; lastClientSeq?: number | null }>;
  /** Sets or clears (null) the destination of an activity, also while it is recording. */
  setDestination(id: string, destination: TripDestination | null): Promise<void>;
  transition(id: string, kind: 'start' | 'pause' | 'resume', at: number): Promise<void>;
  finish(id: string, input: { at: number; title?: string; visibility?: string }): Promise<void>;
  discard(id: string, at: number): Promise<void>;
  uploadPoints(id: string, samples: RawSample[]): Promise<{ lastSeq?: number | null }>;
  addStop(id: string, stop: StopPayload): Promise<{ id: string }>;
  updateStop(id: string, stopId: string, stop: Partial<StopPayload>): Promise<void>;
  removeStop(id: string, stopId: string): Promise<void>;
}

export type SyncStatus = 'idle' | 'syncing' | 'waiting' | 'authRequired';

export interface SyncEvents {
  /** The server has the complete, finished activity. Local samples are already removed. */
  onFinished?: (clientId: string, serverId: string) => void;
  onDiscarded?: (clientId: string) => void;
  /** The server permanently refused the activity. Its data stays on the device. */
  onFailed?: (clientId: string, code: string) => void;
  onStatus?: (status: SyncStatus) => void;
}

export interface SyncDeps {
  store: TrackingStore;
  remote: ActivitiesRemote;
  events?: SyncEvents;
  /** Only activities this returns true for are uploaded (e.g. those of the signed-in account). */
  accept?: (activity: LocalActivity) => boolean;
  /** Points per upload request. */
  batchSize?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  random?: () => number;
  baseDelayMs?: number;
  maxDelayMs?: number;
}

export const DEFAULT_BATCH_SIZE = 500;

const asRemoteError = (e: unknown): RemoteError => {
  const x = e as Partial<RemoteError> | undefined;
  if (x && typeof x.status === 'number') return { status: x.status, code: typeof x.code === 'string' ? x.code : 'request_failed', message: x.message };
  return { status: 0, code: 'network_error' };
};

const isAuthError = (e: RemoteError) => e.status === 401 || e.code === 'session_expired';
const isRetryable = (e: RemoteError) => e.status === 0 || e.status === 408 || e.status === 429 || e.status >= 500;

class ParkedError extends Error {
  constructor(readonly reason: 'retry' | 'auth') {
    super(reason);
  }
}

const stopPayload = (s: LocalStop): StopPayload => ({
  name: s.name,
  category: s.category,
  note: s.note,
  latitude: s.coord.latitude,
  longitude: s.coord.longitude,
  arrivedAt: s.arrivedAt,
  departedAt: s.departedAt,
});

export class SyncQueue {
  status: SyncStatus = 'idle';
  private running: Promise<void> | null = null;
  private again = false;
  private failures = 0;
  private timer: unknown = null;
  private readonly batchSize: number;

  constructor(private deps: SyncDeps) {
    this.batchSize = Math.min(deps.batchSize ?? DEFAULT_BATCH_SIZE, DEFAULT_BATCH_SIZE);
  }

  /** Delay before retry number `n` (1-based): exponential with jitter, capped. */
  backoffMs(n: number): number {
    const base = this.deps.baseDelayMs ?? 2000;
    const max = this.deps.maxDelayMs ?? 5 * 60_000;
    const exp = Math.min(max, base * 2 ** Math.max(0, n - 1));
    const jitter = 0.75 + (this.deps.random ?? Math.random)() * 0.5;
    return Math.round(Math.min(max, exp * jitter));
  }

  private setStatus(s: SyncStatus) {
    if (this.status === s) return;
    this.status = s;
    this.deps.events?.onStatus?.(s);
  }

  private cancelTimer() {
    if (this.timer !== null) (this.deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>)))(this.timer);
    this.timer = null;
  }

  /**
   * Starts a sync pass now (or marks one to follow the pass in flight).
   * Call it when there is new work, when connectivity returns, when the app
   * comes to the foreground and after sign-in.
   */
  kick(): Promise<void> {
    this.cancelTimer();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.loop().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /** Cancels a scheduled retry (e.g. on sign-out). Stored work is untouched. */
  stop() {
    this.cancelTimer();
    this.again = false;
  }

  private async loop() {
    do {
      this.again = false;
      this.setStatus('syncing');
      try {
        await this.pass();
        this.failures = 0;
        this.setStatus('idle');
      } catch (e) {
        if (e instanceof ParkedError && e.reason === 'auth') {
          this.setStatus('authRequired');
          return;
        }
        this.failures += 1;
        this.setStatus('waiting');
        const delay = this.backoffMs(this.failures);
        this.timer = (this.deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms)))(() => {
          this.timer = null;
          void this.kick();
        }, delay);
        return;
      }
    } while (this.again);
  }

  /** One pass over every activity on the device. Throws ParkedError to stop and wait. */
  private async pass() {
    const { store } = this.deps;
    for (const activity of await store.listActivities()) {
      if (this.deps.accept && !this.deps.accept(activity)) continue;
      const sync = await store.getSync(activity.clientId);
      if (sync.error) continue;
      try {
        await this.syncActivity(activity, sync);
      } catch (e) {
        if (e instanceof ParkedError) throw e;
        const err = asRemoteError(e);
        if (isAuthError(err)) throw new ParkedError('auth');
        if (isRetryable(err)) throw new ParkedError('retry');
        // Permanent rejection: keep everything, stop retrying this activity.
        const latest = await store.getSync(activity.clientId);
        await store.setSync(activity.clientId, { ...latest, error: err.code });
        this.deps.events?.onFailed?.(activity.clientId, err.code);
      }
    }
  }

  private async syncActivity(activity: LocalActivity, initial: SyncState) {
    const { store, remote, events } = this.deps;
    const clientId = activity.clientId;
    let sync = initial;
    const save = async (patch: Partial<SyncState>) => {
      sync = { ...sync, ...patch };
      await store.setSync(clientId, sync);
    };
    /** Stops are a convenience on top of the track: a rejected stop call never blocks the recording. */
    const tolerant = async (fn: () => Promise<void>) => {
      try {
        await fn();
      } catch (e) {
        const err = asRemoteError(e);
        if (isAuthError(err) || isRetryable(err)) throw e;
      }
    };
    const uploadUpTo = async (lastSeq: number) => {
      while (sync.uploadedSeq < lastSeq) {
        const batch = (await store.readSamples(clientId, sync.uploadedSeq, this.batchSize)).filter((s) => s.seq <= lastSeq);
        if (batch.length === 0) break;
        const res = await remote.uploadPoints(sync.serverId!, batch);
        const sent = batch[batch.length - 1].seq;
        // Trust what the server says it has, but never move backwards.
        await save({ uploadedSeq: Math.max(sync.uploadedSeq, sent, typeof res?.lastSeq === 'number' ? Math.min(res.lastSeq, lastSeq) : -1) });
      }
    };

    const ops = await store.listOps(clientId);

    // A discarded recording needs no history on the server.
    const discard = ops.find((o) => o.kind === 'discard');
    if (discard) {
      if (sync.serverId) {
        try {
          await remote.discard(sync.serverId, discard.at);
        } catch (e) {
          const err = asRemoteError(e);
          if (isAuthError(err) || isRetryable(err)) throw e;
          // Already gone / already discarded: nothing left to do.
        }
      }
      await store.deleteActivity(clientId);
      events?.onDiscarded?.(clientId);
      return;
    }

    for (const op of ops) {
      await this.runOp(op, activity, () => sync, save, tolerant, uploadUpTo);
      await store.removeOp(op.id);
      if (op.kind === 'finish') {
        const serverId = sync.serverId!;
        await store.deleteActivity(clientId);
        events?.onFinished?.(clientId, serverId);
        return;
      }
    }

    // Still recording: stream whatever has been collected so far.
    if (sync.serverId && (activity.status === 'recording' || activity.status === 'paused')) {
      await uploadUpTo(await store.maxSeq(clientId));
    }
  }

  private async runOp(
    op: PendingOp,
    activity: LocalActivity,
    getSync: () => SyncState,
    save: (patch: Partial<SyncState>) => Promise<void>,
    tolerant: (fn: () => Promise<void>) => Promise<void>,
    uploadUpTo: (lastSeq: number) => Promise<void>,
  ) {
    const { remote, store } = this.deps;
    const p = op.payload ?? {};
    if (op.kind === 'create') {
      if (getSync().serverId) return;
      const res = await remote.create({
        clientId: activity.clientId,
        type: String(p.type ?? activity.type),
        title: (p.title as string | undefined) ?? activity.title,
        visibility: (p.visibility as string | undefined) ?? activity.visibility,
        groupId: (p.groupId as string | undefined) ?? activity.groupId,
        // The latest destination on the device; a later 'destination' op re-sends it harmlessly.
        destination: activity.destination ?? undefined,
      });
      // The server may already hold points from an earlier, interrupted attempt.
      await save({ serverId: res.id, uploadedSeq: Math.max(getSync().uploadedSeq, typeof res.lastClientSeq === 'number' ? res.lastClientSeq : -1) });
      return;
    }

    const serverId = getSync().serverId;
    if (!serverId) throw { status: 409, code: 'not_created' } satisfies RemoteError;

    switch (op.kind) {
      case 'start':
      case 'pause':
      case 'resume':
        try {
          await remote.transition(serverId, op.kind, op.at);
        } catch (e) {
          // 409: the server is already in that state (the earlier response was lost). Treat as done.
          if (asRemoteError(e).status !== 409) throw e;
        }
        return;
      case 'finish': {
        const lastSeq = typeof p.lastSeq === 'number' ? p.lastSeq : await store.maxSeq(activity.clientId);
        await uploadUpTo(lastSeq);
        try {
          await remote.finish(serverId, { at: op.at, title: p.title as string | undefined, visibility: p.visibility as string | undefined });
        } catch (e) {
          if (asRemoteError(e).status !== 409) throw e;
        }
        return;
      }
      case 'stopAdd': {
        const stopId = String(p.stopId);
        const stop = activity.stops.find((s) => s.id === stopId);
        if (!stop || getSync().stopServerIds[stopId]) return;
        await tolerant(async () => {
          const res = await remote.addStop(serverId, stopPayload(stop));
          await save({ stopServerIds: { ...getSync().stopServerIds, [stopId]: res.id } });
        });
        return;
      }
      case 'stopUpdate': {
        const stopId = String(p.stopId);
        const stop = activity.stops.find((s) => s.id === stopId);
        const remoteId = getSync().stopServerIds[stopId];
        if (!stop || !remoteId) return;
        await tolerant(() => remote.updateStop(serverId, remoteId, stopPayload(stop)));
        return;
      }
      case 'destination':
        // Like stops, a destination is a convenience: a rejection never blocks the recording.
        // The op carries no value: the device's current destination is what the server should have.
        await tolerant(() => remote.setDestination(serverId, activity.destination ?? null));
        return;
      case 'stopRemove': {
        const remoteId = getSync().stopServerIds[String(p.stopId)];
        if (!remoteId) return;
        await tolerant(() => remote.removeStop(serverId, remoteId));
        return;
      }
      default:
        return;
    }
  }
}
