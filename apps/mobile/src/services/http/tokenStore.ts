import * as SecureStore from 'expo-secure-store';
import type { TokenStore, Tokens } from './client';

/**
 * Session tokens live in the platform keystore (iOS Keychain / Android
 * Keystore-encrypted storage) and nowhere else: never AsyncStorage, never logs.
 *
 * AFTER_FIRST_UNLOCK lets the background location task upload points while the
 * phone is locked during a recording.
 */
const ACCESS_KEY = 'waylo.session.access';
const REFRESH_KEY = 'waylo.session.refresh';
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

let cache: Tokens | null | undefined;

export const secureTokenStore: TokenStore = {
  async get() {
    if (cache !== undefined) return cache;
    try {
      const [access, refresh] = await Promise.all([
        SecureStore.getItemAsync(ACCESS_KEY, OPTIONS),
        SecureStore.getItemAsync(REFRESH_KEY, OPTIONS),
      ]);
      if (access && refresh) {
        const parsed = JSON.parse(access) as { token: string; expiresAt?: number };
        cache = { accessToken: parsed.token, refreshToken: refresh, expiresAt: parsed.expiresAt };
      } else {
        cache = null;
      }
    } catch {
      cache = null;
    }
    return cache;
  },
  async set(tokens) {
    cache = tokens;
    await Promise.all([
      SecureStore.setItemAsync(ACCESS_KEY, JSON.stringify({ token: tokens.accessToken, expiresAt: tokens.expiresAt }), OPTIONS),
      SecureStore.setItemAsync(REFRESH_KEY, tokens.refreshToken, OPTIONS),
    ]);
  },
  async clear() {
    cache = null;
    await Promise.all([
      SecureStore.deleteItemAsync(ACCESS_KEY, OPTIONS).catch(() => undefined),
      SecureStore.deleteItemAsync(REFRESH_KEY, OPTIONS).catch(() => undefined),
    ]);
  },
};
