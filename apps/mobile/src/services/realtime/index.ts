import { io } from 'socket.io-client';
import { API_URL } from '../../config/runtime';
import { http, tokenStore } from '../http';
import { createRealtimeSession, type SocketLike } from './session';

/**
 * The app's realtime connection (live mode only). Started and stopped with the
 * signed-in session by `liveSession.ts`; never created in demo mode.
 */
export const realtime = createRealtimeSession({
  createSocket: (auth) =>
    io(`${API_URL}/rt`, {
      auth,
      transports: ['websocket'],
      autoConnect: false,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 15_000,
    }) as unknown as SocketLike,
  getToken: async () => (await tokenStore.get())?.accessToken ?? null,
  refreshToken: () => http.refresh(),
});

export { RealtimeError } from './session';
export type { RealtimeStatus } from './session';
