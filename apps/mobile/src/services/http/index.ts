import { API_BASE } from '../../config/runtime';
import { createHttpClient } from './client';
import { secureTokenStore } from './tokenStore';

let sessionExpiredHandler: (() => void) | null = null;

/** The auth store registers itself here so an unrecoverable 401 signs the user out. */
export function onSessionExpired(handler: () => void) {
  sessionExpiredHandler = handler;
}

/** The app-wide HTTP client. Only used in live mode (API_BASE is empty in demo mode). */
export const http = createHttpClient({
  baseUrl: API_BASE,
  tokens: secureTokenStore,
  onSessionExpired: () => sessionExpiredHandler?.(),
});

export { secureTokenStore as tokenStore } from './tokenStore';
export { HttpError, isHttpError } from './client';
export type { Tokens } from './client';
