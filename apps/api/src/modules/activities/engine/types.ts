/**
 * Waylo tracking engine: pure functions that turn raw GPS samples into
 * statistics, stops, segments, splits, a replay track and a privacy-trimmed
 * route. No framework, database or network imports: everything here can be
 * unit-tested with synthetic tracks and reused by other runtimes.
 *
 * Units: metres, seconds, m/s unless a name says otherwise (…Kmh, …Ms).
 */

export type EngineActivityType = 'MOTORCYCLE' | 'CAR' | 'CYCLING' | 'RUNNING' | 'WALKING' | 'HIKING';

/** One sample exactly as the device recorded it. */
export interface RawSample {
  /** Monotonic sequence number assigned by the device. */
  seq: number;
  /** Epoch milliseconds. */
  t: number;
  lat: number;
  lng: number;
  /** Altitude in metres, when the device reported one. */
  alt?: number | null;
  /** Speed from the GPS chip in m/s, when reported (negative = invalid). */
  speed?: number | null;
  heading?: number | null;
  /** Horizontal accuracy radius in metres (negative = invalid fix). */
  acc?: number | null;
  /** Vertical accuracy in metres. */
  altAcc?: number | null;
  cadence?: number | null;
  power?: number | null;
  hr?: number | null;
  /** Recorded while the user had paused the activity. */
  paused?: boolean;
}

export type RejectReason =
  | 'invalid_coordinates'
  | 'invalid_timestamp'
  | 'duplicate_seq'
  | 'duplicate_timestamp'
  | 'out_of_order'
  | 'invalid_accuracy'
  | 'missing_accuracy'
  | 'poor_accuracy'
  | 'speed_spike';

export interface SampleVerdict {
  seq: number;
  accepted: boolean;
  reason?: RejectReason;
}

/** Per-activity-type thresholds. See `profiles.ts` (documented in docs/api/activities.md). */
export interface TypeProfile {
  /** Samples with a worse accuracy radius are rejected. */
  maxAccuracyM: number;
  /** Implied speed between two fixes above this is physically implausible for the activity. */
  maxSpeedMps: number;
  /** Speed at which a stopped user is considered moving again. */
  movingEnterMps: number;
  /** Speed below which a moving user is considered stopped (hysteresis: lower than enter). */
  movingExitMps: number;
  /** Displacement below this never adds distance (stationary jitter floor). */
  minMoveM: number;
  /** A halt shorter than this is ordinary traffic / a breather, not a stop. */
  minStopSec: number;
  /** Radius inside which the user is considered to be at the same place. */
  stopRadiusM: number;
  /** Whether per-kilometre splits are produced. */
  splits: boolean;
}

/** One accepted, non-paused sample with everything derived for it. */
export interface SeriesPoint {
  seq: number;
  t: number;
  lat: number;
  lng: number;
  /** Cumulative distance from the start in metres. */
  distM: number;
  /** Speed in km/h for this sample (0 while stopped). */
  speedKmh: number;
  /** Whether the user was moving in the interval that ends at this sample. */
  moving: boolean;
  /** Cumulative moving seconds. */
  movingSec: number;
  /** Cumulative active (non-paused) seconds: moving + stopped. */
  activeSec: number;
  /** Smoothed altitude, or null when the activity has no reliable altitude. */
  altM: number | null;
  /** Cumulative elevation gain up to this sample (0 when altitude is unreliable). */
  gainM: number;
  /** True when this sample starts a new run after a pause. */
  resumed: boolean;
}

export interface EngineStats {
  distanceM: number;
  /** Active time: moving + stopped. Paused time is excluded. */
  elapsedSec: number;
  movingSec: number;
  stoppedSec: number;
  pausedSec: number;
  avgSpeedKmh: number;
  movingAvgSpeedKmh: number;
  /** Highest sustained speed after spike rejection. */
  maxSpeedKmh: number;
  /** Null when the device recorded no reliable altitude. Never estimated. */
  elevationGainM: number | null;
  elevationLossM: number | null;
  /** Null unless real sensor samples exist. */
  avgCadenceRpm: number | null;
  avgPowerW: number | null;
  avgHeartRateBpm: number | null;
}

export interface DetectedStop {
  lat: number;
  lng: number;
  /** Epoch ms. */
  arrivedAt: number;
  departedAt: number;
  durationSec: number;
  distanceFromStartM: number;
  /** Sequence number of the sample where the stop began. */
  pointSeq: number;
}

/** A place that splits the journey into segments (start, a stop, the finish). */
export interface SegmentPlace {
  name: string;
  /** Epoch ms the user arrived at / left the place. For start: both = start time. */
  arrivedAt: number;
  departedAt: number;
}

export interface EngineSegment {
  index: number;
  fromName: string;
  toName: string;
  distanceM: number;
  durationSec: number;
  movingSec: number;
  avgSpeedKmh: number;
  startAt: number;
  endAt: number;
  startSeq: number;
  endSeq: number;
}

export interface EngineSplit {
  index: number;
  distanceM: number;
  durationSec: number;
  movingSec: number;
  paceSecPerKm: number;
  elevationGainM: number | null;
}

/** Down-sampled parallel arrays for charts and journey replay. */
export interface EngineTrack {
  path: { latitude: number; longitude: number }[];
  seqs: number[];
  timeOffsetsSec: number[];
  speedsKmh: number[];
  /** Empty when no reliable altitude exists. */
  elevationsM: number[];
  distancesM: number[];
}

export interface PrivacyZoneInput {
  lat: number;
  lng: number;
  radiusM: number;
}
