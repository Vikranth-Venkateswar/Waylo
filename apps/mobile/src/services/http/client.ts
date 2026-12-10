/**
 * Typed fetch wrapper for the API. Pure TypeScript (no React Native imports) so
 * it is unit-tested in Node; device specifics (secure storage, connectivity)
 * are injected.
 *
 *  - JSON in / out, per-request timeout
 *  - every failure is normalised to an `HttpError` `{ status, code, message }`
 *  - bearer auth, with a single-flight token refresh on 401: concurrent
 *    requests that hit an expired access token share one refresh call, the
 *    rotated pair is persisted, and each request is retried once
 *  - when the refresh token itself is rejected the session is ended
 *    (`onSessionExpired`); a network failure during refresh does NOT end it
 */

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  /** Epoch ms after which the access token is considered expired. */
  expiresAt?: number;
}

export interface TokenStore {
  get(): Promise<Tokens | null>;
  set(tokens: Tokens): Promise<void>;
  clear(): Promise<void>;
}

/** `status` 0 means the request never reached the server. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** The request did not reach the server (offline, DNS, timeout). Safe to retry later. */
  get isNetwork() {
    return this.status === 0;
  }

  /** Worth retrying later without changing the request. */
  get isRetryable() {
    return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

export const isHttpError = (e: unknown): e is HttpError => e instanceof HttpError;

export interface RequestOptions {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  /** Send the bearer token and refresh on 401. Default true. */
  auth?: boolean;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

export interface HttpClientConfig {
  /** e.g. `https://api.example.com/api/v1` (no trailing slash). */
  baseUrl: string;
  tokens: TokenStore;
  fetchImpl?: typeof fetch;
  /** Called once when the refresh token is rejected and the session cannot continue. */
  onSessionExpired?: () => void;
  /** Return false to fail fast with `offline` instead of waiting for a timeout. */
  isOnline?: () => boolean | Promise<boolean>;
  timeoutMs?: number;
  refreshPath?: string;
}

export interface HttpClient {
  request<T>(method: string, path: string, options?: RequestOptions): Promise<T>;
  get<T>(path: string, options?: RequestOptions): Promise<T>;
  post<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  patch<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  put<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  delete<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  /** Forces a refresh (shared with any in-flight one). Resolves false when the session ended. */
  refresh(): Promise<boolean>;
}

const DEFAULT_TIMEOUT_MS = 20_000;

const STATUS_CODES: Record<number, string> = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  413: 'payload_too_large',
  422: 'validation_failed',
  429: 'rate_limited',
};

function buildUrl(baseUrl: string, path: string, query?: RequestOptions['query']) {
  let url = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  if (query) {
    const parts: string[] = [];
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === '') continue;
      parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
    }
    if (parts.length) url += `?${parts.join('&')}`;
  }
  return url;
}

/** Turns an API error body (`{ statusCode, message, error, code? }`) into an HttpError. */
export function toHttpError(status: number, body: unknown): HttpError {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const rawMessage = b.message;
  const message = Array.isArray(rawMessage)
    ? rawMessage.map(String).join('. ')
    : typeof rawMessage === 'string' && rawMessage
      ? rawMessage
      : typeof b.error === 'string' && b.error
        ? b.error
        : `Request failed (${status})`;
  const code = typeof b.code === 'string' && b.code ? b.code : (STATUS_CODES[status] ?? (status >= 500 ? 'server_error' : 'request_failed'));
  return new HttpError(status, code, message, body);
}

export function createHttpClient(config: HttpClientConfig): HttpClient {
  const { baseUrl, tokens } = config;
  const doFetch: typeof fetch = config.fetchImpl ?? ((...args) => fetch(...args));
  const refreshPath = config.refreshPath ?? '/auth/refresh';
  let refreshing: Promise<boolean> | null = null;

  async function send(method: string, path: string, options: RequestOptions, accessToken?: string): Promise<Response> {
    if (config.isOnline) {
      const online = await config.isOnline();
      if (!online) throw new HttpError(0, 'offline', 'You are offline. Check your connection and try again.');
    }
    const controller = new AbortController();
    const timeoutMs = options.timeoutMs ?? config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const headers: Record<string, string> = { Accept: 'application/json', ...options.headers };
    const hasBody = options.body !== undefined;
    if (hasBody) headers['Content-Type'] = 'application/json';
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    try {
      return await doFetch(buildUrl(baseUrl, path, options.query), {
        method,
        headers,
        body: hasBody ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });
    } catch {
      if (timedOut) throw new HttpError(0, 'timeout', 'The server took too long to respond. Please try again.');
      throw new HttpError(0, 'network_error', 'Could not reach the server. Check your connection and try again.');
    } finally {
      clearTimeout(timer);
    }
  }

  async function parse<T>(res: Response): Promise<T> {
    let body: unknown;
    if (res.status !== 204 && res.status !== 205) {
      const text = await res.text().catch(() => '');
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          body = undefined;
        }
      }
    }
    if (!res.ok) throw toHttpError(res.status, body);
    return body as T;
  }

  /** Runs the refresh call. Only a definite rejection by the server ends the session. */
  async function runRefresh(): Promise<boolean> {
    const current = await tokens.get();
    if (!current?.refreshToken) {
      await tokens.clear();
      config.onSessionExpired?.();
      return false;
    }
    // A network failure here throws and leaves the session intact: the caller can retry later.
    const res = await send('POST', refreshPath, { body: { refreshToken: current.refreshToken } });
    if (res.status === 401 || res.status === 403) {
      await tokens.clear();
      config.onSessionExpired?.();
      return false;
    }
    const data = await parse<{ accessToken: string; refreshToken: string; expiresIn?: number }>(res);
    if (!data?.accessToken || !data?.refreshToken) throw new HttpError(res.status, 'invalid_refresh_response', 'Unexpected response while refreshing the session.');
    await tokens.set({
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      expiresAt: data.expiresIn ? Date.now() + data.expiresIn * 1000 : undefined,
    });
    return true;
  }

  function refresh(): Promise<boolean> {
    if (!refreshing) {
      refreshing = runRefresh().finally(() => {
        refreshing = null;
      });
    }
    return refreshing;
  }

  async function request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    const useAuth = options.auth !== false;
    if (!useAuth) return parse<T>(await send(method, path, options));

    // If a refresh is already running, wait for it instead of sending a token that is about to be replaced.
    if (refreshing) await refreshing.catch(() => undefined);
    const before = await tokens.get();
    const res = await send(method, path, options, before?.accessToken);
    if (res.status !== 401) return parse<T>(res);

    // 401: maybe another request already rotated the pair while this one was in flight.
    const latest = await tokens.get();
    if (!latest) throw await parse<never>(res).catch((e) => e);
    if (latest.accessToken === before?.accessToken) {
      const ok = await refresh();
      if (!ok) throw new HttpError(401, 'session_expired', 'Your session has expired. Please sign in again.');
    }
    const fresh = await tokens.get();
    const retry = await send(method, path, options, fresh?.accessToken);
    return parse<T>(retry);
  }

  return {
    request,
    refresh,
    get: (path, options) => request('GET', path, options),
    post: (path, body, options) => request('POST', path, { ...options, body }),
    patch: (path, body, options) => request('PATCH', path, { ...options, body }),
    put: (path, body, options) => request('PUT', path, { ...options, body }),
    delete: (path, body, options) => request('DELETE', path, { ...options, body }),
  };
}

/** In-memory token store (tests, and the fallback when secure storage is unavailable). */
export function createMemoryTokenStore(initial: Tokens | null = null): TokenStore {
  let value = initial;
  return {
    get: async () => value,
    set: async (t) => {
      value = t;
    },
    clear: async () => {
      value = null;
    },
  };
}
