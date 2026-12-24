import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform, TurboModuleRegistry } from 'react-native';

/**
 * The single place that decides how the app runs.
 *
 *  - DEMO MODE  (EXPO_PUBLIC_API_URL unset): bundled demo data and the GPS /
 *    group simulators, always labelled as simulated. Nothing leaves the device.
 *  - LIVE MODE  (EXPO_PUBLIC_API_URL set): real accounts, real GPS, real API.
 *    Nothing simulated is shown.
 *
 * Nothing else in the app should read these environment variables directly.
 */
const rawUrl = (process.env.EXPO_PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');

/** Base URL of the API, without a trailing slash and without `/api/v1`. Empty in demo mode. */
export const API_URL = rawUrl;
/** Versioned API root, e.g. `https://api.example.com/api/v1`. */
export const API_BASE = rawUrl ? `${rawUrl}/api/v1` : '';

export const isLiveMode = rawUrl.length > 0;
export const isDemoMode = !isLiveMode;

/**
 * Live video streaming ("Go live", watching broadcasts). Switched off for now: no entry points, screens or
 * requests. Group-ride live tracking and the live map are a different feature and are not affected.
 */
export const liveStreamingEnabled = false;

/** True inside the Expo Go sandbox app (no custom native code, no background location). */
export const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

interface RuntimeExtra {
  googleMaps?: { android?: boolean; ios?: boolean };
}
const extra = (Constants.expoConfig?.extra ?? {}) as RuntimeExtra;

/**
 * Whether a Google Maps key was supplied for this platform at build time.
 * Only the presence flag is exposed to JavaScript; the key itself lives in the
 * native project (AndroidManifest / Info.plist) and is never bundled into JS.
 */
export const hasGoogleMapsKey =
  Platform.OS === 'android' ? !!extra.googleMaps?.android : Platform.OS === 'ios' ? !!extra.googleMaps?.ios : false;

/**
 * Google Maps is rendered only in a development / production build that was
 * built with a platform key. Everywhere else the built-in vector canvas is used.
 */
export const canUseGoogleMaps = hasGoogleMapsKey && !isExpoGo;

/**
 * MapLibre (OpenFreeMap tiles, offline downloads) is the preferred map whenever
 * its native module is part of this build: never in Expo Go, and not in an
 * older development build made before it was added.
 */
export const canUseMapLibre = (() => {
  if (isExpoGo || Platform.OS === 'web') return false;
  try {
    return TurboModuleRegistry.get('MLRNOfflineModule') != null;
  } catch {
    return false;
  }
})();

/** Background location needs a development or production build. */
export const canTrackInBackground = !isExpoGo && Platform.OS !== 'web';
