/**
 * Tracking engine types. Everything under src/tracking that does not end in
 * `.native.ts` / import expo-* is pure TypeScript and unit-tested in Node.
 */
import type { ActivityType, LatLng, StopCategory, Visibility } from '../types/models';

/** One GPS fix exactly as the device reported it. Stored and uploaded unmodified. */
export interface RawSample {
  /** Monotonic per-activity sequence number, starting at 0. */
  seq: number;
  /** Epoch milliseconds of the fix. */
  t: number;
  lat: number;
  lng: number;
  /** Metres. Absent when the device has none. */
  alt?: number;
  /** m/s from the location API. Absent when unavailable (never estimated here). */
  speed?: number;
  heading?: number;
  /** Horizontal accuracy radius in metres. */
  acc?: number;
  altAcc?: number;
  /** Recorded while the activity was paused. */
  paused?: boolean;
}

/** A fix from the location provider before it is given a sequence number. */
export type LocationFix = Omit<RawSample, 'seq' | 'paused'>;

/** DRAFT → READY → RECORDING ⇄ PAUSED → COMPLETED | DISCARDED */
export type RecordingStatus = 'draft' | 'ready' | 'recording' | 'paused' | 'completed' | 'discarded';

export interface LocalStop {
  id: string;
  name: string;
  category: StopCategory;
  coord: LatLng;
  arrivedAt: number;
  /** Undefined while the stop is still in progress. */
  departedAt?: number;
  distanceM: number;
  source: 'auto' | 'manual';
  note?: string;
}

/** A recording as stored on the device. Written only by the recorder. */
/** Where the rider is heading. Entered by the rider (never a preset route) and changeable while recording. */
export interface TripDestination {
  name: string;
  latitude: number;
  longitude: number;
}

export interface LocalActivity {
  clientId: string;
  userId: string;
  type: ActivityType;
  title: string;
  visibility: Visibility;
  groupId?: string;
  status: RecordingStatus;
  createdAt: number;
  startedAt?: number;
  endedAt?: number;
  /** [pausedAt, resumedAt?] pairs. An open pair means the activity is paused now. */
  pauses: [number, number?][];
  stops: LocalStop[];
  /** Arrival times of detected stops the rider chose to ignore (so they are not offered again). */
  dismissedStops: number[];
  /** Optional destination; null or absent when the rider is just recording. */
  destination?: TripDestination | null;
}

/** Upload progress for one activity. Written only by the sync queue. */
export interface SyncState {
  /** The activity's id on the server, once created there. */
  serverId?: string;
  /** Highest sequence number the server has acknowledged (-1 = none). */
  uploadedSeq: number;
  /** Local stop id → server stop id. */
  stopServerIds: Record<string, string>;
  /** Set when the server permanently rejected this activity; it is kept locally and not retried. */
  error?: string;
}

export const initialSyncState = (): SyncState => ({ uploadedSeq: -1, stopServerIds: {} });

export type OpKind = 'create' | 'start' | 'pause' | 'resume' | 'finish' | 'discard' | 'stopAdd' | 'stopUpdate' | 'stopRemove' | 'destination';

/** A server call that must eventually happen, in order, for one activity. */
export interface PendingOp {
  id: number;
  clientId: string;
  kind: OpKind;
  /** Client timestamp of the event (epoch ms). */
  at: number;
  payload?: Record<string, unknown>;
}

/** Durable storage used by the engine. Implemented with SQLite on device and in memory for tests. */
export interface TrackingStore {
  saveActivity(a: LocalActivity): Promise<void>;
  getActivity(clientId: string): Promise<LocalActivity | null>;
  /** Every activity still on the device, oldest first. */
  listActivities(): Promise<LocalActivity[]>;
  /** Removes the activity with its samples, operations and sync state. */
  deleteActivity(clientId: string): Promise<void>;
  getSync(clientId: string): Promise<SyncState>;
  setSync(clientId: string, state: SyncState): Promise<void>;
  appendSamples(clientId: string, samples: RawSample[]): Promise<void>;
  /** Samples with seq > afterSeq, ascending, at most `limit`. */
  readSamples(clientId: string, afterSeq: number, limit: number): Promise<RawSample[]>;
  /** Highest stored sequence number, or -1 when there are no samples. */
  maxSeq(clientId: string): Promise<number>;
  deleteSamples(clientId: string): Promise<void>;
  enqueueOp(op: Omit<PendingOp, 'id'>): Promise<PendingOp>;
  /** Pending operations for one activity in insertion order. */
  listOps(clientId: string): Promise<PendingOp[]>;
  removeOp(id: number): Promise<void>;
}
