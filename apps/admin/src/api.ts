/**
 * The dashboard's only link to the server. It talks to the same REST API as the
 * mobile app and holds nothing but the signed-in staff member's session:
 * the access token lives in memory, the refresh token in sessionStorage (gone
 * when the tab closes). There are no API keys in this application.
 */
const BASE = `${(import.meta.env.VITE_API_URL ?? 'http://localhost:3000').replace(/\/$/, '')}/api/v1`;
const REFRESH_KEY = 'waylo.admin.refresh';

let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;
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

export function setSignedOutHandler(fn: () => void): void {
  onSignedOut = fn;
}

export const hasSession = () => sessionStorage.getItem(REFRESH_KEY) !== null;

function store(tokens: { accessToken: string; refreshToken: string }): void {
  accessToken = tokens.accessToken;
  sessionStorage.setItem(REFRESH_KEY, tokens.refreshToken);
}

function clear(): void {
  accessToken = null;
  sessionStorage.removeItem(REFRESH_KEY);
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

function toError(status: number, body: unknown): ApiError {
  const b = (body && typeof body === 'object' ? body : {}) as { message?: unknown; code?: unknown };
  const message = Array.isArray(b.message) ? b.message.join(', ') : typeof b.message === 'string' ? b.message : `Request failed (${status})`;
  return new ApiError(status, message, typeof b.code === 'string' ? b.code : undefined);
}

async function refresh(): Promise<boolean> {
  const refreshToken = sessionStorage.getItem(REFRESH_KEY);
  if (!refreshToken) return false;
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${BASE}/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }) });
      if (!res.ok) return false;
      store((await res.json()) as { accessToken: string; refreshToken: string });
      return true;
    } catch {
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function api<T>(method: string, path: string, body?: unknown, query?: Record<string, string | number | boolean | undefined | null>): Promise<T> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  const url = `${BASE}${path}${qs.size ? `?${qs}` : ''}`;
  const send = () =>
    fetch(url, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

  if (!accessToken && hasSession()) await refresh();
  let res: Response;
  try {
    res = await send();
    if (res.status === 401 && (await refresh())) res = await send();
  } catch {
    throw new ApiError(0, 'Cannot reach the Waylo API. Check that it is running and that VITE_API_URL is correct.');
  }
  if (res.status === 401) {
    clear();
    onSignedOut();
    throw new ApiError(401, 'Your session has ended. Sign in again.');
  }
  const data = await parse(res);
  if (!res.ok) throw toError(res.status, data);
  return data as T;
}

export const get = <T>(path: string, query?: Record<string, string | number | boolean | undefined | null>) => api<T>('GET', path, undefined, query);
export const post = <T>(path: string, body?: unknown) => api<T>('POST', path, body ?? {});
export const put = <T>(path: string, body: unknown) => api<T>('PUT', path, body);
export const patch = <T>(path: string, body: unknown) => api<T>('PATCH', path, body);
export const del = <T>(path: string, query?: Record<string, string | number | boolean | undefined>) => api<T>('DELETE', path, undefined, query);

export interface Staff {
  id: string;
  name: string;
  username: string;
  email: string;
  role: 'admin' | 'moderator';
}

export async function signIn(email: string, password: string): Promise<Staff> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  } catch {
    throw new ApiError(0, 'Cannot reach the Waylo API. Check that it is running and that VITE_API_URL is correct.');
  }
  const data = await parse(res);
  if (!res.ok) throw toError(res.status, data);
  store((data as { tokens: { accessToken: string; refreshToken: string } }).tokens);
  try {
    return await get<Staff>('/admin/me');
  } catch (e) {
    await signOut();
    if (e instanceof ApiError && e.status === 403) throw new ApiError(403, 'This account does not have staff access.');
    throw e;
  }
}

export async function signOut(): Promise<void> {
  const refreshToken = sessionStorage.getItem(REFRESH_KEY);
  clear();
  if (refreshToken) await fetch(`${BASE}/auth/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }) }).catch(() => undefined);
}

export interface Media {
  id: string;
  type: 'image' | 'video';
  uri: string;
  thumbnailUri?: string;
  status: string;
}

/**
 * Uploads creative the same way the mobile app does: ask for a one-time upload
 * address, send the file straight to storage, then tell the API it is there
 * and wait for processing (which also strips location metadata from images).
 */
export async function uploadImage(file: File): Promise<Media> {
  const { media, upload } = await post<{ media: Media; upload: { url: string; headers: Record<string, string> } }>('/media/uploads', { type: 'image', contentType: file.type, sizeBytes: file.size, purpose: 'ad' });
  const put = await fetch(upload.url, { method: 'PUT', headers: upload.headers, body: file }).catch(() => null);
  if (!put?.ok) throw new ApiError(put?.status ?? 0, 'The file could not be sent to storage. If this keeps happening, the storage bucket may not allow uploads from this site (CORS).');
  let current = await post<Media & { note?: string }>(`/media/${media.id}/complete`);
  for (let i = 0; i < 30 && current.status !== 'ready' && current.status !== 'failed'; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    current = await get<Media & { note?: string }>(`/media/${media.id}`);
  }
  if (current.status !== 'ready') throw new ApiError(400, current.status === 'failed' ? `The image could not be processed${current.note ? `: ${current.note}` : ''}.` : 'The image is still processing. Try again in a moment.');
  return current;
}
