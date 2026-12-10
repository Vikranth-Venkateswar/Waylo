import type { EngineActivityType, TypeProfile } from './types.js';

/**
 * Thresholds per activity type. Chosen conservatively from typical consumer
 * GPS behaviour; every value is a plain number so it can be tuned from field
 * data without touching the algorithms.
 */
export const PROFILES: Record<EngineActivityType, TypeProfile> = {
  MOTORCYCLE: { maxAccuracyM: 50, maxSpeedMps: 70, movingEnterMps: 2.0, movingExitMps: 1.0, minMoveM: 8, minStopSec: 180, stopRadiusM: 60, splits: false },
  CAR: { maxAccuracyM: 50, maxSpeedMps: 70, movingEnterMps: 2.0, movingExitMps: 1.0, minMoveM: 8, minStopSec: 180, stopRadiusM: 60, splits: false },
  CYCLING: { maxAccuracyM: 40, maxSpeedMps: 28, movingEnterMps: 1.5, movingExitMps: 0.7, minMoveM: 5, minStopSec: 120, stopRadiusM: 40, splits: true },
  RUNNING: { maxAccuracyM: 30, maxSpeedMps: 12, movingEnterMps: 0.9, movingExitMps: 0.4, minMoveM: 3, minStopSec: 90, stopRadiusM: 25, splits: true },
  WALKING: { maxAccuracyM: 30, maxSpeedMps: 6, movingEnterMps: 0.5, movingExitMps: 0.25, minMoveM: 3, minStopSec: 120, stopRadiusM: 25, splits: true },
  HIKING: { maxAccuracyM: 35, maxSpeedMps: 6, movingEnterMps: 0.4, movingExitMps: 0.2, minMoveM: 3, minStopSec: 180, stopRadiusM: 30, splits: true },
};

export const profileFor = (type: EngineActivityType): TypeProfile => PROFILES[type];
