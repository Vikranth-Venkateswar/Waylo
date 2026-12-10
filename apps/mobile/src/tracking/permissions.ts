/**
 * Location permission flow. Nothing here runs until the user starts tracking
 * or live sharing: ordinary browsing never asks for location.
 *
 * Order: foreground ("While using") first, then background ("Always") with an
 * explanation shown by the screen in between. Background is optional: without
 * it recording works while the app is open and pauses when it is not.
 */
import * as Location from 'expo-location';
import { Linking, Platform } from 'react-native';
import { canTrackInBackground } from '../config/runtime';

export type PermissionState = 'granted' | 'denied' | 'undetermined';

export interface TrackingReadiness {
  /** Device-wide location switch. */
  servicesEnabled: boolean;
  foreground: PermissionState;
  /** False when the OS will not show the prompt again: send the user to Settings. */
  canAskForeground: boolean;
  /** 'unavailable' in Expo Go, which cannot record in the background. */
  background: PermissionState | 'unavailable';
  canAskBackground: boolean;
  /** False when the user granted only approximate location. */
  precise: boolean;
}

const stateOf = (r: Location.LocationPermissionResponse): PermissionState => (r.granted ? 'granted' : r.status === 'undetermined' ? 'undetermined' : 'denied');

const isPrecise = (r: Location.LocationPermissionResponse): boolean => {
  if (!r.granted) return true; // not known yet; do not warn before asking
  if (Platform.OS === 'ios') return r.ios?.accuracy !== 'reduced';
  if (Platform.OS === 'android') return r.android?.accuracy !== 'coarse';
  return true;
};

/** Reads the current state without showing any prompt. */
export async function getReadiness(): Promise<TrackingReadiness> {
  const [servicesEnabled, fg] = await Promise.all([Location.hasServicesEnabledAsync().catch(() => false), Location.getForegroundPermissionsAsync()]);
  let background: TrackingReadiness['background'] = 'unavailable';
  let canAskBackground = false;
  if (canTrackInBackground) {
    try {
      const bg = await Location.getBackgroundPermissionsAsync();
      background = stateOf(bg);
      canAskBackground = bg.canAskAgain;
    } catch {
      background = 'unavailable';
    }
  }
  return { servicesEnabled, foreground: stateOf(fg), canAskForeground: fg.canAskAgain, background, canAskBackground, precise: isPrecise(fg) };
}

/** Shows the system "While using the app" prompt if it can still be shown. */
export async function requestForeground(): Promise<TrackingReadiness> {
  const current = await Location.getForegroundPermissionsAsync();
  if (!current.granted && current.canAskAgain) await Location.requestForegroundPermissionsAsync();
  return getReadiness();
}

/**
 * Shows the system "Always" prompt. Call only after foreground access was
 * granted and after explaining why (see the rationale on the setup screen).
 * On iOS, if the user chose "Allow Once" the system silently refuses: the
 * result is then `denied` and the only route is Settings.
 */
export async function requestBackground(): Promise<TrackingReadiness> {
  if (canTrackInBackground) {
    try {
      const fg = await Location.getForegroundPermissionsAsync();
      if (fg.granted) await Location.requestBackgroundPermissionsAsync();
    } catch {
      // Background location is not configured in this binary (e.g. Expo Go).
    }
  }
  return getReadiness();
}

export function openAppSettings() {
  return Linking.openSettings().catch(() => undefined);
}

export type StartBlocker = 'servicesOff' | 'denied' | 'blocked';

/** Why recording cannot start, or null when it can. */
export function startBlocker(r: TrackingReadiness): StartBlocker | null {
  if (r.foreground !== 'granted') return r.canAskForeground ? 'denied' : 'blocked';
  if (!r.servicesEnabled) return 'servicesOff';
  return null;
}
