/**
 * Keeps a rider's group-ride position fresh while the screen is off.
 *
 * The foreground feed (locationFeed.ts) only delivers while the app is on
 * screen. While an activity is recording, the background location task keeps
 * receiving fixes; this module forwards the latest one to the group the rider
 * is sharing with, so their marker and separation alerts stay live.
 *
 *  - runs only while the rider is sharing AND recording (the task exists only then)
 *  - at most one fix every 10 s, the newest real reading only; nothing is estimated
 *  - the shared group is persisted, because the OS may start a fresh JS runtime
 *    just to deliver a background fix
 *  - stops by itself as soon as the server says sharing is over
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type * as Location from 'expo-location';
import { AppState } from 'react-native';
import { groupsApi } from '../http/groups';
import { isHttpError } from '../http';
import { toPayload } from './locationPayload';

const KEY = 'waylo.backgroundShareGroup';
export const BACKGROUND_SHARE_GAP_MS = 10_000;
/** The server refuses fixes older than 2 minutes; older ones are not worth sending. */
const MAX_FIX_AGE_MS = 90_000;
/** Server codes that mean "you are no longer sharing". */
const ENDED = new Set(['not_sharing', 'group_not_live', 'not_a_member', 'forbidden', 'not_found']);

let cached: string | null | undefined;
let lastSentAt = 0;
let sending = false;
/** Storage writes run in order, so a quick stop-then-start cannot end with the stale value saved. */
let writes: Promise<void> = Promise.resolve();

/** Called when the rider starts (group id) or stops (null) sharing on this device. */
export async function setBackgroundShareGroup(groupId: string | null): Promise<void> {
  cached = groupId;
  writes = writes.then(async () => {
    try {
      if (groupId) await AsyncStorage.setItem(KEY, groupId);
      else await AsyncStorage.removeItem(KEY);
    } catch {
      // Storage failure only means a fresh background runtime will not share; the foreground feed is unaffected.
    }
  });
  return writes;
}

async function sharedGroup(): Promise<string | null> {
  if (cached === undefined) {
    try {
      cached = await AsyncStorage.getItem(KEY);
    } catch {
      cached = null;
    }
  }
  return cached;
}

/** Forwards the newest background fix to the shared group. Never throws. */
export async function shareFromBackground(locations: Location.LocationObject[], now = Date.now()): Promise<void> {
  if (sending || now - lastSentAt < BACKGROUND_SHARE_GAP_MS) return;
  const groupId = await sharedGroup();
  if (!groupId) return;
  // On screen, the foreground feed (which set the group) is already sending.
  if (AppState.currentState === 'active') return;
  const latest = locations.filter((l) => !l.mocked || __DEV__).reduce<Location.LocationObject | null>((a, l) => (!a || l.timestamp > a.timestamp ? l : a), null);
  if (!latest || now - latest.timestamp > MAX_FIX_AGE_MS) return;
  sending = true;
  lastSentAt = now;
  try {
    await groupsApi.sendLocation(groupId, toPayload(latest));
  } catch (e) {
    if (isHttpError(e) && (ENDED.has(e.code) || e.status === 401 || e.status === 403 || e.status === 404)) await setBackgroundShareGroup(null);
    // Offline, rate limited or a stale fix: dropped, the next fix replaces it.
  } finally {
    sending = false;
  }
}

/** Test hook. */
export function resetBackgroundShareForTests() {
  cached = undefined;
  lastSentAt = 0;
  sending = false;
  writes = Promise.resolve();
}
