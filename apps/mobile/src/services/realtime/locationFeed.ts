/**
 * Sends the phone's real position to a group ride while the rider has chosen
 * to share it. Started only by an explicit opt-in (see groupStore.setSharing).
 *
 *  - one fix every ~4 s (the server refuses more than one per second)
 *  - only readings the device actually reported are sent; nothing is estimated
 *  - over the socket when it is up, otherwise POST /groups/:id/location
 *  - foreground only: this watcher stops delivering when the app is in the
 *    background. While an activity is recording, backgroundShare.ts forwards
 *    the recorder's background fixes instead, so the marker stays live.
 */
import * as Location from 'expo-location';
import { groupsApi, type LocationPayload, type ParticipantLiveDto } from '../http/groups';
import { toPayload } from './locationPayload';
import { isHttpError } from '../http';
import { realtime, RealtimeError } from './index';
import { setBackgroundShareGroup } from './backgroundShare';

const MIN_GAP_MS = 3000;
/** Server codes that mean "you are no longer sharing": stop instead of retrying. */
const FATAL = new Set(['not_sharing', 'group_not_live', 'not_a_member', 'forbidden']);

interface Feed {
  groupId: string;
  sub: Location.LocationSubscription | null;
  lastSentAt: number;
  sending: boolean;
  stopped: boolean;
}

let feed: Feed | null = null;

export interface FeedCallbacks {
  onParticipant(p: ParticipantLiveDto): void;
  /** The server says sharing is over (code), or the device can no longer provide a position. */
  onEnded(code: string): void;
}

export { toPayload } from './locationPayload';

async function send(f: Feed, fix: LocationPayload, cb: FeedCallbacks) {
  if (f.stopped || f.sending) return;
  const now = Date.now();
  if (now - f.lastSentAt < MIN_GAP_MS) return;
  f.sending = true;
  f.lastSentAt = now;
  try {
    let participant: ParticipantLiveDto | undefined;
    try {
      participant = (await realtime.request<{ participant: ParticipantLiveDto }>('location:update', { groupId: f.groupId, ...fix })).participant;
    } catch (e) {
      if (e instanceof RealtimeError && (e.code === 'not_connected' || e.code === 'timeout' || e.code === 'token_expired')) {
        participant = (await groupsApi.sendLocation(f.groupId, fix)).participant;
      } else {
        throw e;
      }
    }
    if (participant && !f.stopped) cb.onParticipant(participant);
  } catch (e) {
    const code = e instanceof RealtimeError ? e.code : isHttpError(e) ? e.code : 'error';
    if (FATAL.has(code)) {
      stopLocationFeed();
      cb.onEnded(code);
    }
    // Anything else (offline, rate limit, stale fix) is dropped: the next fix replaces it.
  } finally {
    f.sending = false;
  }
}

export const activeFeedGroupId = () => feed?.groupId ?? null;

/** Requires foreground location permission to be granted already. Resolves false when the watcher could not start. */
export async function startLocationFeed(groupId: string, cb: FeedCallbacks): Promise<boolean> {
  if (feed?.groupId === groupId && !feed.stopped) return true;
  stopLocationFeed();
  const f: Feed = { groupId, sub: null, lastSentAt: 0, sending: false, stopped: false };
  feed = f;
  try {
    const sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: 4000, distanceInterval: 0 }, (l) => void send(f, toPayload(l), cb));
    if (f.stopped) {
      sub.remove();
      return false;
    }
    f.sub = sub;
    void setBackgroundShareGroup(groupId);
    return true;
  } catch {
    if (feed === f) feed = null;
    return false;
  }
}

export function stopLocationFeed() {
  const f = feed;
  feed = null;
  void setBackgroundShareGroup(null);
  if (!f) return;
  f.stopped = true;
  f.sub?.remove();
}

/** A single current position for an emergency alert, only if permission is already granted. Never prompts. */
/**
 * Where the rider roughly is, for planning (offline maps for a trip). Never
 * prompts. A position up to 10 minutes old is good enough here, and a fresh
 * one gets up to 10 seconds. Says why when there is none.
 */
export async function approximateCoordForPlanning(): Promise<{ coord: { latitude: number; longitude: number } } | { reason: 'denied' | 'no_fix' }> {
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted) return { reason: 'denied' };
    const last = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000, requiredAccuracy: 2_000 });
    if (last) return { coord: { latitude: last.coords.latitude, longitude: last.coords.longitude } };
    const cur = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((r) => setTimeout(() => r(null), 10_000)),
    ]);
    return cur ? { coord: { latitude: cur.coords.latitude, longitude: cur.coords.longitude } } : { reason: 'no_fix' };
  } catch {
    return { reason: 'no_fix' };
  }
}

export async function currentCoordIfPermitted(): Promise<{ latitude: number; longitude: number } | undefined> {
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted) return undefined;
    const last = await Location.getLastKnownPositionAsync({ maxAge: 60_000, requiredAccuracy: 200 });
    if (last) return { latitude: last.coords.latitude, longitude: last.coords.longitude };
    const cur = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((r) => setTimeout(() => r(null), 4000)),
    ]);
    return cur ? { latitude: cur.coords.latitude, longitude: cur.coords.longitude } : undefined;
  } catch {
    return undefined;
  }
}
