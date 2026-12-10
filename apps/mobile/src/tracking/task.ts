/**
 * Background location task. Imported from the app entry file so it is defined
 * at module scope: when the OS starts the JS runtime in the background no
 * component is mounted, and the task must already exist.
 */
import type * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { LOCATION_TASK, tracker } from './engine';

try {
  TaskManager.defineTask<{ locations?: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
    if (error || !data?.locations?.length) return;
    try {
      await tracker.ingestFromTask(data.locations);
    } catch {
      // Never throw out of a background task; the next delivery tries again.
    }
  });
} catch {
  // Expo Go on Android has no TaskManager: recording falls back to foreground-only.
}
