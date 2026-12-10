import { describe, expect, it, vi } from 'vitest';
import { HttpError, createHttpClient, createMemoryTokenStore, toHttpError, type Tokens } from '../client';

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

interface Call {
  method: string;
  url: string;
  auth: string | null;
  body: unknown;
}

/** A tiny API: /auth/refresh rotates tokens, everything else needs the current access token. */
function fakeApi(opts: { refreshDelayMs?: number; refreshStatus?: number; refreshNetworkError?: boolean } = {}) {
  const state = { access: 'access-1', refresh: 'refresh-1', generation: 1, refreshCalls: 0 };
  const calls: Call[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: init?.method ?? 'GET', url, auth: headers.Authorization ?? null, body });
    if (url.endsWith('/auth/refresh')) {
      state.refreshCalls += 1;
      if (opts.refreshDelayMs) await new Promise((r) => setTimeout(r, opts.refreshDelayMs));
      if (opts.refreshNetworkError) throw new TypeError('Network request failed');
      if (opts.refreshStatus) return json(opts.refreshStatus, { statusCode: opts.refreshStatus, message: 'Invalid refresh token', code: 'invalid_refresh_token' });
      if (body.refreshToken !== state.refresh) return json(401, { statusCode: 401, message: 'Invalid refresh token', code: 'invalid_refresh_token' });
      state.generation += 1;
      state.access = `access-${state.generation}`;
      state.refresh = `refresh-${state.generation}`;
      return json(200, { accessToken: state.access, refreshToken: state.refresh, expiresIn: 900 });
    }
    if (headers.Authorization !== `Bearer ${state.access}`) return json(401, { statusCode: 401, message: 'Unauthorized' });
    if (url.includes('/echo')) return json(200, { ok: true, url, body });
    if (url.endsWith('/empty')) return new Response(null, { status: 204 });
    if (url.endsWith('/taken')) return json(409, { statusCode: 409, message: 'Email already registered', error: 'Conflict', code: 'email_taken' });
    if (url.endsWith('/boom')) return json(500, { statusCode: 500, message: 'Internal server error' });
    return json(404, { statusCode: 404, message: 'Not found', error: 'Not Found' });
  });
  return { state, calls, fetchImpl: fetchImpl as unknown as typeof fetch };
}

function client(api: ReturnType<typeof fakeApi>, initial: Tokens | null = { accessToken: 'access-1', refreshToken: 'refresh-1' }) {
  const tokens = createMemoryTokenStore(initial);
  const onSessionExpired = vi.fn();
  const http = createHttpClient({ baseUrl: 'https://api.test/api/v1', tokens, fetchImpl: api.fetchImpl, onSessionExpired, timeoutMs: 200 });
  return { http, tokens, onSessionExpired };
}

describe('http client', () => {
  it('sends JSON with the bearer token and builds the query string', async () => {
    const api = fakeApi();
    const { http } = client(api);
    const res = await http.post<{ ok: boolean; body: unknown }>('/echo', { a: 1 }, { query: { q: 'ride & run', limit: 20, skip: undefined } });
    expect(res.body).toEqual({ a: 1 });
    expect(api.calls[0]).toMatchObject({ method: 'POST', url: 'https://api.test/api/v1/echo?q=ride%20%26%20run&limit=20', auth: 'Bearer access-1' });
  });

  it('returns undefined for 204 responses', async () => {
    const api = fakeApi();
    expect(await client(api).http.post('/empty')).toBeUndefined();
  });

  it('does not attach the token to public calls', async () => {
    const api = fakeApi();
    await client(api).http.get('/echo', { auth: false }).catch(() => undefined);
    expect(api.calls[0].auth).toBeNull();
  });

  it('normalises API errors to { status, code, message }', async () => {
    const api = fakeApi();
    const { http } = client(api);
    await expect(http.get('/taken')).rejects.toMatchObject({ status: 409, code: 'email_taken', message: 'Email already registered' });
    await expect(http.get('/nope')).rejects.toMatchObject({ status: 404, code: 'not_found' });
    const boom = (await http.get('/boom').catch((e) => e)) as HttpError;
    expect(boom).toBeInstanceOf(HttpError);
    expect(boom.code).toBe('server_error');
    expect(boom.isRetryable).toBe(true);
    expect(toHttpError(400, { message: ['a must be a string', 'b is required'] }).message).toBe('a must be a string. b is required');
  });

  it('normalises network failures and timeouts to status 0', async () => {
    const offline = createHttpClient({
      baseUrl: 'https://api.test',
      tokens: createMemoryTokenStore(null),
      fetchImpl: (async () => {
        throw new TypeError('Network request failed');
      }) as unknown as typeof fetch,
    });
    await expect(offline.get('/x', { auth: false })).rejects.toMatchObject({ status: 0, code: 'network_error', isNetwork: true });

    const slow = createHttpClient({
      baseUrl: 'https://api.test',
      tokens: createMemoryTokenStore(null),
      timeoutMs: 20,
      fetchImpl: ((_: unknown, init?: RequestInit) =>
        new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))))) as unknown as typeof fetch,
    });
    await expect(slow.get('/x', { auth: false })).rejects.toMatchObject({ status: 0, code: 'timeout' });

    const knownOffline = createHttpClient({ baseUrl: 'https://api.test', tokens: createMemoryTokenStore(null), isOnline: () => false, fetchImpl: vi.fn() as unknown as typeof fetch });
    await expect(knownOffline.get('/x')).rejects.toMatchObject({ status: 0, code: 'offline' });
  });

  it('refreshes once on 401, persists the rotated pair and retries the request', async () => {
    const api = fakeApi();
    const { http, tokens } = client(api);
    api.state.access = 'access-server-rotated'; // the stored access token is now expired
    const res = await http.get<{ ok: boolean }>('/echo');
    expect(res.ok).toBe(true);
    expect(api.state.refreshCalls).toBe(1);
    expect(await tokens.get()).toMatchObject({ accessToken: 'access-2', refreshToken: 'refresh-2' });
    expect(api.calls.map((c) => c.url.split('/api/v1')[1])).toEqual(['/echo', '/auth/refresh', '/echo']);
    expect(api.calls[2].auth).toBe('Bearer access-2');
  });

  it('single-flight: many concurrent 401s share one refresh call', async () => {
    const api = fakeApi({ refreshDelayMs: 15 });
    const { http, tokens, onSessionExpired } = client(api);
    api.state.access = 'expired-on-server';
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => http.get<{ ok: boolean }>(`/echo?i=${i}`)));
    expect(results.every((r) => r.ok)).toBe(true);
    expect(api.state.refreshCalls).toBe(1);
    expect(await tokens.get()).toMatchObject({ accessToken: 'access-2', refreshToken: 'refresh-2' });
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it('a request that starts during a refresh waits and uses the new token', async () => {
    const api = fakeApi({ refreshDelayMs: 20 });
    const { http } = client(api);
    api.state.access = 'expired-on-server';
    const first = http.get('/echo?first');
    await new Promise((r) => setTimeout(r, 5));
    const second = http.get('/echo?second');
    await Promise.all([first, second]);
    expect(api.state.refreshCalls).toBe(1);
    const secondCalls = api.calls.filter((c) => c.url.includes('second'));
    expect(secondCalls).toHaveLength(1);
    expect(secondCalls[0].auth).toBe('Bearer access-2');
  });

  it('signs out when the refresh token is rejected', async () => {
    const api = fakeApi({ refreshStatus: 401 });
    const { http, tokens, onSessionExpired } = client(api);
    api.state.access = 'expired-on-server';
    await expect(http.get('/echo')).rejects.toMatchObject({ status: 401, code: 'session_expired' });
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    expect(await tokens.get()).toBeNull();
  });

  it('signs out once even when several requests fail together', async () => {
    const api = fakeApi({ refreshStatus: 401, refreshDelayMs: 10 });
    const { http, onSessionExpired } = client(api);
    api.state.access = 'expired-on-server';
    const results = await Promise.allSettled([http.get('/echo'), http.get('/echo'), http.get('/echo')]);
    expect(results.every((r) => r.status === 'rejected')).toBe(true);
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
  });

  it('keeps the session when the refresh fails for network reasons', async () => {
    const api = fakeApi({ refreshNetworkError: true });
    const { http, tokens, onSessionExpired } = client(api);
    api.state.access = 'expired-on-server';
    await expect(http.get('/echo')).rejects.toMatchObject({ status: 0, code: 'network_error' });
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(await tokens.get()).toMatchObject({ refreshToken: 'refresh-1' });
  });

  it('does not loop: a 401 after a successful refresh is returned to the caller', async () => {
    const api = fakeApi();
    const { http } = client(api);
    // Server rejects every access token, but accepts refreshes.
    const original = api.fetchImpl;
    const alwaysUnauthorized = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith('/auth/refresh') ? original(input, init) : json(401, { statusCode: 401, message: 'Unauthorized' })) as typeof fetch;
    const strict = createHttpClient({ baseUrl: 'https://api.test/api/v1', tokens: createMemoryTokenStore({ accessToken: 'access-1', refreshToken: 'refresh-1' }), fetchImpl: alwaysUnauthorized });
    await expect(strict.get('/echo')).rejects.toMatchObject({ status: 401 });
    expect(api.state.refreshCalls).toBe(1);
    void http;
  });

  it('with no stored session a 401 is reported without a refresh attempt', async () => {
    const api = fakeApi();
    const { http, onSessionExpired } = client(api, null);
    await expect(http.get('/echo')).rejects.toMatchObject({ status: 401, code: 'unauthorized' });
    expect(api.state.refreshCalls).toBe(0);
    expect(onSessionExpired).not.toHaveBeenCalled();
  });
});
