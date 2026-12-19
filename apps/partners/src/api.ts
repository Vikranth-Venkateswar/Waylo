/**
 * The partner site's only link to the server. The site is served by the API
 * itself (https://<api host>/partners/), so every call goes to the same origin
 * under /api/v1. Both tokens live in sessionStorage (gone when the tab closes),
 * so reloading a page or opening another tab reuses the short-lived access
 * token instead of calling /auth/refresh, which the API rate-limits.
 */
const BASE = '/api/v1';
const REFRESH_KEY = 'waylo.partners.refresh';
const ACCESS_KEY = 'waylo.partners.access';
/** Stop using an access token this long before it expires. */
const EXPIRY_MARGIN_MS = 30_000;

let accessToken: string | null = readAccess();
/** ok: new tokens stored. rejected: the server refused the session. unavailable: rate limit, server or network error; the session may still be good. */
type RefreshResult = 'ok' | 'rejected' | 'unavailable';
let refreshing: Promise<RefreshResult> | null = null;
let onSignedOut: () => void = () => undefined;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

type Query = Record<string, string | number | boolean | undefined | null>;

export function setSignedOutHandler(fn: () => void): void {
  onSignedOut = fn;
}

function readRefresh(): string | null {
  try {
    return sessionStorage.getItem(REFRESH_KEY);
  } catch {
    return null;
  }
}

function readAccess(): string | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(ACCESS_KEY) ?? 'null') as { token?: unknown; exp?: unknown } | null;
    if (saved && typeof saved.token === 'string' && typeof saved.exp === 'number' && saved.exp - EXPIRY_MARGIN_MS > Date.now()) return saved.token;
  } catch {
    /* unreadable or blocked storage: refresh instead */
  }
  return null;
}

export const hasSession = () => readRefresh() !== null;

interface Tokens {
  accessToken: string;
  refreshToken: string;
  /** Seconds until the access token expires. */
  expiresIn?: number;
}

function store(tokens: Tokens): void {
  accessToken = tokens.accessToken;
  try {
    sessionStorage.setItem(REFRESH_KEY, tokens.refreshToken);
    if (tokens.expiresIn) sessionStorage.setItem(ACCESS_KEY, JSON.stringify({ token: tokens.accessToken, exp: Date.now() + tokens.expiresIn * 1000 }));
  } catch {
    /* private mode: the session lasts until the access token expires */
  }
}

function clear(): void {
  accessToken = null;
  try {
    sessionStorage.removeItem(REFRESH_KEY);
    sessionStorage.removeItem(ACCESS_KEY);
  } catch {
    /* ignore */
  }
}

async function parse(res: Response): Promise<unknown> {
  if (res.status === 204) return undefined;
  const text = await res.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Errors are `{ statusCode, code, message }`; validation errors may carry a list of issues too. */
function toError(status: number, body: unknown): ApiError {
  const b = (body && typeof body === 'object' ? body : {}) as { message?: unknown; code?: unknown; issues?: unknown; errors?: unknown };
  let message = Array.isArray(b.message) ? b.message.join(', ') : typeof b.message === 'string' ? b.message : `Request failed (${status})`;
  const issues = Array.isArray(b.issues) ? b.issues : Array.isArray(b.errors) ? b.errors : [];
  const details = issues
    .slice(0, 3)
    .map((i: unknown) => {
      if (!i || typeof i !== 'object') return null;
      const { path, message: m } = i as { path?: unknown; message?: unknown };
      if (typeof m !== 'string') return null;
      const where = Array.isArray(path) ? path.join('.') : typeof path === 'string' ? path : '';
      return where ? `${where}: ${m}` : m;
    })
    .filter(Boolean);
  if (details.length && !details.some((d) => message.includes(d as string))) message = `${message} (${details.join('; ')})`;
  if (status >= 500) message = 'The server had a problem. Try again in a moment.';
  if (status === 429) message = 'Too many attempts. Wait a minute and try again.';
  return new ApiError(status, message, typeof b.code === 'string' ? b.code : undefined);
}

const unreachable = () => new ApiError(0, 'Cannot reach the server. Check your connection and try again.');

async function refresh(): Promise<RefreshResult> {
  const refreshToken = readRefresh();
  if (!refreshToken) return 'rejected';
  refreshing ??= (async (): Promise<RefreshResult> => {
    try {
      const res = await fetch(`${BASE}/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }) });
      if (res.status === 400 || res.status === 401 || res.status === 403) return 'rejected';
      if (!res.ok) return 'unavailable';
      store((await res.json()) as Tokens);
      return 'ok';
    } catch {
      return 'unavailable';
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

function qs(query?: Query): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  return p.size ? `?${p}` : '';
}

/** Sends an authenticated request, refreshing the session once on 401. */
async function send(method: string, path: string, init: { body?: BodyInit; contentType?: string; query?: Query } = {}): Promise<unknown> {
  const url = `${BASE}${path}${qs(init.query)}`;
  const go = () =>
    fetch(url, {
      method,
      headers: { ...(init.contentType ? { 'Content-Type': init.contentType } : {}), ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
      body: init.body,
    });

  const signedOut = () => {
    clear();
    onSignedOut();
    return new ApiError(401, 'Your session has ended. Sign in again.');
  };
  // A rate-limited or failed refresh keeps the session: the next request tries again.
  const notNow = () => new ApiError(503, 'Could not renew your session just now. Wait a moment and try again.');

  if (!accessToken && hasSession()) {
    const r = await refresh();
    if (r === 'rejected') throw signedOut();
    if (r === 'unavailable') throw notNow();
  }
  let res: Response;
  try {
    res = await go();
  } catch {
    throw unreachable();
  }
  if (res.status === 401) {
    accessToken = null;
    const r = await refresh();
    if (r === 'unavailable') throw notNow();
    if (r === 'ok') {
      try {
        res = await go();
      } catch {
        throw unreachable();
      }
    }
  }
  if (res.status === 401) throw signedOut();
  const data = await parse(res);
  if (!res.ok) throw toError(res.status, data);
  return data;
}

export async function api<T>(method: string, path: string, body?: unknown, query?: Query): Promise<T> {
  return (await send(method, path, { body: body !== undefined ? JSON.stringify(body) : undefined, contentType: body !== undefined ? 'application/json' : undefined, query })) as T;
}

export const get = <T>(path: string, query?: Query) => api<T>('GET', path, undefined, query);
export const post = <T>(path: string, body?: unknown) => api<T>('POST', path, body ?? {});
export const put = <T>(path: string, body: unknown) => api<T>('PUT', path, body);
export const patch = <T>(path: string, body: unknown) => api<T>('PATCH', path, body);
export const del = <T>(path: string) => api<T>('DELETE', path);

/* ───────────── Account ───────────── */

export interface Me {
  id: string;
  name: string;
  username: string;
  email?: string;
}

async function authCall(path: string, body: unknown): Promise<{ user: Me; tokens: Tokens }> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw unreachable();
  }
  const data = await parse(res);
  if (!res.ok) {
    if (res.status === 401) throw new ApiError(401, 'Wrong email or password.');
    throw toError(res.status, data);
  }
  const session = data as { user: Me; tokens: Tokens };
  store(session.tokens);
  return session;
}

export const signIn = (email: string, password: string) => authCall('/auth/login', { email, password });
export const register = (input: { name: string; username: string; email: string; password: string }) => authCall('/auth/register', input);

export async function signOut(): Promise<void> {
  const refreshToken = readRefresh();
  clear();
  if (refreshToken) await fetch(`${BASE}/auth/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }) }).catch(() => undefined);
}

/* ───────────── Photos ───────────── */

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Uploads a listing photo through the API (no direct-to-storage step):
 * reserve a media id, then PUT the raw bytes to /media/{id}/file.
 * Returns the media id to send as `{ mediaId }` with the listing.
 */
export async function uploadListingPhoto(file: File): Promise<string> {
  if (!PHOTO_TYPES.includes(file.type)) throw new ApiError(400, 'Use a JPEG, PNG or WebP photo.');
  const { media } = await post<{ media: { id: string } }>('/media/uploads', { type: 'image', contentType: file.type, sizeBytes: file.size, purpose: 'listing' });
  await send('PUT', `/media/${media.id}/file`, { body: file, contentType: file.type });
  return media.id;
}
