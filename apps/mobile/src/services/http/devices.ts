/**
 * Push-token registration (docs/api/groups-realtime.md, section 4).
 *
 * A token can only be obtained in a build that ships a push provider
 * (Firebase for Android, APNs for iOS). This build has none configured, so
 * `getPushToken` returns null and nothing is registered: the app does not ask
 * for notification permission it cannot use. In-app notifications still arrive
 * over the realtime connection.
 *
 * When a provider is added, call `setPushTokenProvider` once at start-up.
 */
import { Platform } from 'react-native';
import { http } from './index';

export interface PushToken {
  provider: 'fcm' | 'apns' | 'expo';
  token: string;
}

type Provider = () => Promise<PushToken | null>;

let provider: Provider | null = null;
let registered: string | null = null;

export function setPushTokenProvider(p: Provider | null) {
  provider = p;
}

export const devicesApi = {
  register: (t: PushToken) =>
    http.post<unknown>('/devices', { platform: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web', provider: t.provider, token: t.token }),
  remove: (token: string) => http.delete<void>(`/devices/${encodeURIComponent(token)}`, undefined, { timeoutMs: 5000 }),
};

/** After sign-in. Does nothing (and prompts for nothing) when no push provider is available. */
export async function registerDevice(): Promise<boolean> {
  if (!provider) return false;
  try {
    const t = await provider();
    if (!t) return false;
    await devicesApi.register(t);
    registered = t.token;
    return true;
  } catch {
    return false; // push is optional; never block sign-in on it
  }
}

/** The push provider handed this phone a new token (it rotates them): replace the old one. */
export async function registerPushToken(t: PushToken): Promise<void> {
  if (registered === t.token) return;
  const old = registered;
  try {
    await devicesApi.register(t);
    registered = t.token;
    if (old) await devicesApi.remove(old).catch(() => undefined);
  } catch {
    // push is optional; the next sign-in registers again
  }
}

/** Before sign-out, while the access token is still valid. */
export async function unregisterDevice(): Promise<void> {
  const token = registered;
  registered = null;
  if (!token) return;
  await devicesApi.remove(token).catch(() => undefined);
}
