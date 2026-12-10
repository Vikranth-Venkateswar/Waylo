import type { ActivityType } from '../types/models';

/**
 * Per-activity-type tuning. The filtering thresholds mirror the server's
 * (apps/api/src/modules/activities/engine/profiles.ts) so the live numbers on
 * the phone stay close to the final, server-computed ones.
 */
export interface TrackingProfile {
  /** Sampling: minimum time between fixes requested from the OS. */
  timeIntervalMs: number;
  /** Sampling: minimum distance between fixes requested from the OS. */
  distanceIntervalM: number;
  /** Fixes with a worse horizontal accuracy are not used for live stats. */
  maxAccuracyM: number;
  /** Faster than this between two fixes is a GPS spike. */
  maxSpeedMps: number;
  /** Speed at which a stationary user is considered moving again. */
  movingEnterMps: number;
  /** Speed below which a moving user is considered stationary. */
  movingExitMps: number;
  /** Displacement below this is GPS drift, not movement. */
  minMoveM: number;
  /** Standing still at least this long is offered as a stop (shorter halts are traffic). */
  minStopSec: number;
  /** Leaving this radius ends a stop. */
  stopRadiusM: number;
  /** Running / walking / hiking show pace instead of speed. */
  pace: boolean;
  /** iOS CLActivityType hint: 'automotive' | 'fitness' | 'other'. */
  iosActivity: 'automotive' | 'fitness' | 'other';
}

export const PROFILES: Record<ActivityType, TrackingProfile> = {
  motorcycle: { timeIntervalMs: 2000, distanceIntervalM: 10, maxAccuracyM: 50, maxSpeedMps: 70, movingEnterMps: 2.0, movingExitMps: 1.0, minMoveM: 8, minStopSec: 180, stopRadiusM: 60, pace: false, iosActivity: 'automotive' },
  car: { timeIntervalMs: 2000, distanceIntervalM: 10, maxAccuracyM: 50, maxSpeedMps: 70, movingEnterMps: 2.0, movingExitMps: 1.0, minMoveM: 8, minStopSec: 180, stopRadiusM: 60, pace: false, iosActivity: 'automotive' },
  cycling: { timeIntervalMs: 2000, distanceIntervalM: 5, maxAccuracyM: 40, maxSpeedMps: 28, movingEnterMps: 1.5, movingExitMps: 0.7, minMoveM: 5, minStopSec: 120, stopRadiusM: 40, pace: false, iosActivity: 'fitness' },
  running: { timeIntervalMs: 1000, distanceIntervalM: 3, maxAccuracyM: 30, maxSpeedMps: 12, movingEnterMps: 0.9, movingExitMps: 0.4, minMoveM: 3, minStopSec: 90, stopRadiusM: 25, pace: true, iosActivity: 'fitness' },
  walking: { timeIntervalMs: 3000, distanceIntervalM: 3, maxAccuracyM: 30, maxSpeedMps: 6, movingEnterMps: 0.5, movingExitMps: 0.25, minMoveM: 3, minStopSec: 120, stopRadiusM: 25, pace: true, iosActivity: 'fitness' },
  hiking: { timeIntervalMs: 3000, distanceIntervalM: 3, maxAccuracyM: 35, maxSpeedMps: 6, movingEnterMps: 0.4, movingExitMps: 0.2, minMoveM: 3, minStopSec: 180, stopRadiusM: 30, pace: true, iosActivity: 'fitness' },
};

export const profileFor = (type: ActivityType): TrackingProfile => PROFILES[type];
