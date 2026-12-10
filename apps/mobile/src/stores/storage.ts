import AsyncStorage from '@react-native-async-storage/async-storage';
import { createJSONStorage } from 'zustand/middleware';
import { isLiveMode } from '../config/runtime';

/** Shared AsyncStorage adapter for persisted zustand stores. */
export const persistStorage = createJSONStorage(() => AsyncStorage);

/**
 * Demo mode and live mode keep separate local state, so demo content can never
 * appear inside a real account (and the other way round).
 */
const ns = isLiveMode ? 'waylo.live' : 'waylo';

export const STORAGE_KEYS = {
  auth: `${ns}.auth.v1`,
  settings: `${ns}.settings.v1`,
  social: `${ns}.social.v1`,
  activity: `${ns}.activity.v1`,
  group: `${ns}.group.v1`,
  message: `${ns}.message.v1`,
  notification: `${ns}.notification.v1`,
} as const;

/** Wipes all locally persisted state for the current mode (Settings → Reset demo data, account deletion). */
export async function clearAllPersistedState() {
  await AsyncStorage.multiRemove(Object.values(STORAGE_KEYS));
}
