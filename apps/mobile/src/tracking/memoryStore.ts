import { initialSyncState, type LocalActivity, type PendingOp, type RawSample, type SyncState, type TrackingStore } from './types';

/**
 * In-memory TrackingStore. Used by the unit tests, and as the fallback when
 * SQLite cannot be opened (the recording then does not survive an app kill).
 * `snapshot()` / `fromSnapshot()` let tests simulate the app being killed.
 */
export interface MemorySnapshot {
  activities: LocalActivity[];
  sync: Record<string, SyncState>;
  samples: Record<string, RawSample[]>;
  ops: PendingOp[];
  nextOpId: number;
}

export class MemoryTrackingStore implements TrackingStore {
  private activities = new Map<string, LocalActivity>();
  private sync = new Map<string, SyncState>();
  private samples = new Map<string, RawSample[]>();
  private ops: PendingOp[] = [];
  private nextOpId = 1;

  static fromSnapshot(s: MemorySnapshot): MemoryTrackingStore {
    const copy = JSON.parse(JSON.stringify(s)) as MemorySnapshot;
    const store = new MemoryTrackingStore();
    copy.activities.forEach((a) => store.activities.set(a.clientId, a));
    Object.entries(copy.sync).forEach(([k, v]) => store.sync.set(k, v));
    Object.entries(copy.samples).forEach(([k, v]) => store.samples.set(k, v));
    store.ops = copy.ops;
    store.nextOpId = copy.nextOpId;
    return store;
  }

  snapshot(): MemorySnapshot {
    return JSON.parse(
      JSON.stringify({
        activities: [...this.activities.values()],
        sync: Object.fromEntries(this.sync),
        samples: Object.fromEntries(this.samples),
        ops: this.ops,
        nextOpId: this.nextOpId,
      }),
    );
  }

  async saveActivity(a: LocalActivity) {
    this.activities.set(a.clientId, JSON.parse(JSON.stringify(a)));
  }
  async getActivity(clientId: string) {
    const a = this.activities.get(clientId);
    return a ? (JSON.parse(JSON.stringify(a)) as LocalActivity) : null;
  }
  async listActivities() {
    return [...this.activities.values()].sort((a, b) => a.createdAt - b.createdAt).map((a) => JSON.parse(JSON.stringify(a)) as LocalActivity);
  }
  async deleteActivity(clientId: string) {
    this.activities.delete(clientId);
    this.sync.delete(clientId);
    this.samples.delete(clientId);
    this.ops = this.ops.filter((o) => o.clientId !== clientId);
  }
  async getSync(clientId: string) {
    const s = this.sync.get(clientId);
    return s ? { ...s, stopServerIds: { ...s.stopServerIds } } : initialSyncState();
  }
  async setSync(clientId: string, state: SyncState) {
    this.sync.set(clientId, { ...state, stopServerIds: { ...state.stopServerIds } });
  }
  async appendSamples(clientId: string, samples: RawSample[]) {
    const list = this.samples.get(clientId) ?? [];
    const seen = new Set(list.map((s) => s.seq));
    for (const s of samples) if (!seen.has(s.seq)) list.push({ ...s });
    this.samples.set(clientId, list);
  }
  async readSamples(clientId: string, afterSeq: number, limit: number) {
    return (this.samples.get(clientId) ?? [])
      .filter((s) => s.seq > afterSeq)
      .sort((a, b) => a.seq - b.seq)
      .slice(0, limit)
      .map((s) => ({ ...s }));
  }
  async maxSeq(clientId: string) {
    return (this.samples.get(clientId) ?? []).reduce((m, s) => Math.max(m, s.seq), -1);
  }
  async deleteSamples(clientId: string) {
    this.samples.delete(clientId);
  }
  async enqueueOp(op: Omit<PendingOp, 'id'>) {
    const full: PendingOp = { ...op, id: this.nextOpId++ };
    this.ops.push(full);
    return full;
  }
  async listOps(clientId: string) {
    return this.ops.filter((o) => o.clientId === clientId).map((o) => ({ ...o }));
  }
  async removeOp(id: number) {
    this.ops = this.ops.filter((o) => o.id !== id);
  }
}
