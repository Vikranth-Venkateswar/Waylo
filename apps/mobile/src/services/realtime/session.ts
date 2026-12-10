/**
 * One realtime connection (Socket.IO namespace `/rt`) for the signed-in user.
 * Pure TypeScript: the socket, the token source and the timers are injected,
 * so the reconnect / re-auth behaviour is unit-tested in Node.
 *
 *  - subscriptions made with `on()` survive reconnects
 *  - `onReady()` callbacks run after every successful (re)connection, which is
 *    where live views re-join their rooms
 *  - `request()` sends an event and resolves with the server's acknowledgement,
 *    or rejects with a `RealtimeError` carrying the server's error code
 *  - when the access token is renewed, the new one is sent with `auth:refresh`
 *    so the same socket stays open; a rejected handshake triggers one token
 *    refresh and a reconnect
 */

export interface SocketLike {
  connected: boolean;
  on(event: string, handler: (...args: any[]) => void): unknown;
  off(event: string, handler?: (...args: any[]) => void): unknown;
  emit(event: string, ...args: any[]): unknown;
  connect(): unknown;
  disconnect(): unknown;
}

export type RealtimeStatus = 'offline' | 'connecting' | 'online';

export class RealtimeError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = 'RealtimeError';
    this.code = code;
  }
}

export interface RealtimeConfig {
  /** Creates a socket that is NOT yet connected. `auth` must be called for every handshake. */
  createSocket(auth: (cb: (data: { token: string }) => void) => void): SocketLike;
  /** The current access token, or null when signed out. */
  getToken(): Promise<string | null>;
  /** Renews the access token. Resolves false when the session has ended. */
  refreshToken(): Promise<boolean>;
  ackTimeoutMs?: number;
  /** Delay before reconnecting after a rejected handshake. */
  retryDelayMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

type Handler = (payload: any) => void;

export interface RealtimeSession {
  start(): void;
  stop(): void;
  status(): RealtimeStatus;
  onStatus(fn: (s: RealtimeStatus) => void): () => void;
  /** Runs after every successful connection (the server's `ready`). */
  onReady(fn: () => void): () => void;
  on(event: string, handler: Handler): () => void;
  request<T = Record<string, unknown>>(event: string, payload: unknown): Promise<T>;
  /** Sends the current token to the server if it changed since the last handshake. Call periodically. */
  syncToken(): Promise<void>;
}

export function createRealtimeSession(config: RealtimeConfig): RealtimeSession {
  const ackTimeoutMs = config.ackTimeoutMs ?? 8000;
  const retryDelayMs = config.retryDelayMs ?? 3000;
  const setTimer = config.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = config.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));

  let socket: SocketLike | null = null;
  let state: RealtimeStatus = 'offline';
  let sentToken: string | null = null;
  let retryTimer: unknown = null;
  let refreshing: Promise<void> | null = null;
  const handlers = new Map<string, Set<Handler>>();
  const readyFns = new Set<() => void>();
  const statusFns = new Set<(s: RealtimeStatus) => void>();

  const setState = (s: RealtimeStatus) => {
    if (state === s) return;
    state = s;
    statusFns.forEach((fn) => fn(s));
  };

  const dispatch = (event: string) => (payload: unknown) => {
    handlers.get(event)?.forEach((h) => {
      try {
        h(payload);
      } catch {
        // one broken listener must not stop the others
      }
    });
  };
  const bound = new Map<string, Handler>();
  const bind = (event: string) => {
    if (!socket || bound.has(event)) return;
    const fn = dispatch(event);
    bound.set(event, fn);
    socket.on(event, fn);
  };

  /** Renews the token (single flight) and hands the new one to the open socket. */
  const reauth = (): Promise<void> => {
    if (!refreshing) {
      refreshing = (async () => {
        const ok = await config.refreshToken().catch(() => false);
        if (!ok || !socket) return;
        const token = await config.getToken();
        if (!token) return;
        if (socket.connected) {
          sentToken = token;
          socket.emit('auth:refresh', { token }, () => undefined);
        } else {
          socket.connect();
        }
      })().finally(() => {
        refreshing = null;
      });
    }
    return refreshing;
  };

  const start = () => {
    if (socket) return;
    setState('connecting');
    const s = config.createSocket((cb) => {
      void config
        .getToken()
        .then((token) => {
          sentToken = token;
          cb({ token: token ?? '' });
        })
        .catch(() => cb({ token: '' }));
    });
    socket = s;
    bound.clear();
    s.on('ready', () => {
      setState('online');
      readyFns.forEach((fn) => {
        try {
          fn();
        } catch {
          // ignore
        }
      });
    });
    s.on('disconnect', () => setState(socket ? 'connecting' : 'offline'));
    s.on('connect_error', (err: { message?: string } | undefined) => {
      setState('connecting');
      if (err?.message !== 'unauthorized') return; // transport errors: socket.io retries by itself
      // The handshake token was refused: renew it once, then try again. A session that has really ended stops here.
      if (retryTimer) return;
      retryTimer = setTimer(() => {
        retryTimer = null;
        if (socket === s) void reauth();
      }, retryDelayMs);
    });
    s.on('auth:expired', () => void reauth());
    for (const event of handlers.keys()) bind(event);
    s.connect();
  };

  const stop = () => {
    const s = socket;
    socket = null;
    sentToken = null;
    if (retryTimer) clearTimer(retryTimer);
    retryTimer = null;
    bound.clear();
    if (s) s.disconnect();
    setState('offline');
  };

  return {
    start,
    stop,
    status: () => state,
    onStatus(fn) {
      statusFns.add(fn);
      return () => statusFns.delete(fn);
    },
    onReady(fn) {
      readyFns.add(fn);
      return () => readyFns.delete(fn);
    },
    on(event, handler) {
      let set = handlers.get(event);
      if (!set) handlers.set(event, (set = new Set()));
      set.add(handler);
      bind(event);
      return () => {
        set.delete(handler);
      };
    },
    request<T>(event: string, payload: unknown): Promise<T> {
      const s = socket;
      if (!s || !s.connected || state !== 'online') return Promise.reject(new RealtimeError('not_connected'));
      return new Promise<T>((resolve, reject) => {
        let done = false;
        const timer = setTimer(() => {
          if (done) return;
          done = true;
          reject(new RealtimeError('timeout'));
        }, ackTimeoutMs);
        s.emit(event, payload, (ack: ({ ok: boolean; error?: string } & Record<string, unknown>) | undefined) => {
          if (done) return;
          done = true;
          clearTimer(timer);
          if (ack?.ok) resolve(ack as unknown as T);
          else {
            const code = ack?.error ?? 'internal_error';
            if (code === 'token_expired') void reauth();
            reject(new RealtimeError(code));
          }
        });
      });
    },
    async syncToken() {
      const s = socket;
      if (!s || !s.connected) return;
      const token = await config.getToken();
      if (!token || token === sentToken) return;
      sentToken = token;
      s.emit('auth:refresh', { token }, () => undefined);
    },
  };
}
