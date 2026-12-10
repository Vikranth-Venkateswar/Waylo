import { describe, expect, it, vi } from 'vitest';
import { createRealtimeSession, RealtimeError, type SocketLike } from '../session';

/** A stand-in for a socket.io client socket. */
class FakeSocket implements SocketLike {
  connected = false;
  handlers = new Map<string, Set<(...a: any[]) => void>>();
  emitted: { event: string; payload: any; ack?: (r: any) => void }[] = [];
  connects = 0;
  handshakes: string[] = [];
  /** Decides what the "server" does with a handshake. */
  accept: (token: string) => boolean = () => true;
  constructor(private auth: (cb: (d: { token: string }) => void) => void) {}
  on(event: string, h: (...a: any[]) => void) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(h);
  }
  off(event: string, h?: (...a: any[]) => void) {
    if (h) this.handlers.get(event)?.delete(h);
    else this.handlers.delete(event);
  }
  emit(event: string, payload: any, ack?: (r: any) => void) {
    this.emitted.push({ event, payload, ack });
  }
  connect() {
    this.connects++;
    this.auth(({ token }) => {
      this.handshakes.push(token);
      if (this.accept(token)) {
        this.connected = true;
        this.fire('connect');
        this.fire('ready', { userId: 'u1', serverTime: new Date().toISOString() });
      } else {
        this.fire('connect_error', { message: 'unauthorized' });
      }
    });
  }
  disconnect() {
    this.connected = false;
  }
  fire(event: string, payload?: any) {
    this.handlers.get(event)?.forEach((h) => h(payload));
  }
  drop() {
    this.connected = false;
    this.fire('disconnect', 'transport close');
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function setup(opts: { token?: string | null; refresh?: () => Promise<boolean> } = {}) {
  const state = { token: opts.token === undefined ? 'tok1' : opts.token, socket: null as FakeSocket | null };
  const refreshToken = vi.fn(opts.refresh ?? (async () => true));
  const timers: (() => void)[] = [];
  const session = createRealtimeSession({
    createSocket: (auth) => (state.socket = new FakeSocket(auth)),
    getToken: async () => state.token,
    refreshToken,
    setTimer: (fn) => {
      timers.push(fn);
      return fn;
    },
    clearTimer: (h) => {
      const i = timers.indexOf(h as () => void);
      if (i >= 0) timers.splice(i, 1);
    },
  });
  return { session, state, refreshToken, timers, runTimers: () => timers.splice(0).forEach((fn) => fn()) };
}

describe('realtime session', () => {
  it('connects with the access token and reports online after the server says ready', async () => {
    const { session, state } = setup();
    const statuses: string[] = [];
    session.onStatus((s) => statuses.push(s));
    session.start();
    await flush();
    expect(state.socket!.handshakes).toEqual(['tok1']);
    expect(session.status()).toBe('online');
    expect(statuses).toEqual(['connecting', 'online']);
  });

  it('runs onReady after every reconnect so live views can re-join', async () => {
    const { session, state } = setup();
    const ready = vi.fn();
    session.onReady(ready);
    session.start();
    await flush();
    expect(ready).toHaveBeenCalledTimes(1);
    state.socket!.drop();
    expect(session.status()).toBe('connecting');
    state.socket!.connect();
    await flush();
    expect(ready).toHaveBeenCalledTimes(2);
  });

  it('delivers server events to subscribers, including ones added before start, and stops after unsubscribe', async () => {
    const { session, state } = setup();
    const early = vi.fn();
    const off = session.on('participant:update', early);
    session.start();
    await flush();
    const late = vi.fn();
    session.on('message:new', late);
    state.socket!.fire('participant:update', { groupId: 'g' });
    state.socket!.fire('message:new', { conversationId: 'c' });
    expect(early).toHaveBeenCalledWith({ groupId: 'g' });
    expect(late).toHaveBeenCalledWith({ conversationId: 'c' });
    off();
    state.socket!.fire('participant:update', { groupId: 'g2' });
    expect(early).toHaveBeenCalledTimes(1);
  });

  it('resolves a request with the acknowledgement and rejects with the server error code', async () => {
    const { session, state } = setup();
    session.start();
    await flush();
    const ok = session.request<{ sharing: boolean }>('sharing:start', { groupId: 'g' });
    state.socket!.emitted.at(-1)!.ack!({ ok: true, sharing: true });
    await expect(ok).resolves.toMatchObject({ sharing: true });
    const bad = session.request('location:update', { groupId: 'g' });
    state.socket!.emitted.at(-1)!.ack!({ ok: false, error: 'not_sharing' });
    await expect(bad).rejects.toMatchObject({ code: 'not_sharing' });
  });

  it('refuses requests while offline instead of queueing a stale position', async () => {
    const { session, state } = setup();
    await expect(session.request('location:update', {})).rejects.toBeInstanceOf(RealtimeError);
    session.start();
    await flush();
    state.socket!.drop();
    await expect(session.request('location:update', {})).rejects.toMatchObject({ code: 'not_connected' });
    expect(state.socket!.emitted).toHaveLength(0);
  });

  it('times out a request the server never acknowledges', async () => {
    const { session, runTimers } = setup();
    session.start();
    await flush();
    const p = session.request('group:join', { groupId: 'g' });
    runTimers();
    await expect(p).rejects.toMatchObject({ code: 'timeout' });
  });

  it('sends auth:refresh when the access token was renewed, and only once per token', async () => {
    const { session, state } = setup();
    session.start();
    await flush();
    await session.syncToken();
    expect(state.socket!.emitted).toHaveLength(0); // unchanged token: nothing sent
    state.token = 'tok2';
    await session.syncToken();
    await session.syncToken();
    expect(state.socket!.emitted.map((e) => [e.event, e.payload])).toEqual([['auth:refresh', { token: 'tok2' }]]);
  });

  it('renews the token and re-authenticates when the server says it expired', async () => {
    const ctx = setup();
    ctx.refreshToken.mockImplementation(async () => {
      ctx.state.token = 'fresh';
      return true;
    });
    ctx.session.start();
    await flush();
    ctx.state.socket!.fire('auth:expired');
    await flush();
    await flush();
    expect(ctx.refreshToken).toHaveBeenCalledTimes(1);
    expect(ctx.state.socket!.emitted.at(-1)).toMatchObject({ event: 'auth:refresh', payload: { token: 'fresh' } });
  });

  it('after a refused handshake renews the token once and reconnects with the new one', async () => {
    const ctx = setup({ token: 'stale' });
    ctx.refreshToken.mockImplementation(async () => {
      ctx.state.token = 'fresh';
      return true;
    });
    ctx.session.start();
    ctx.state.socket!.accept = (t) => t === 'fresh';
    // The first handshake already ran with the default accept; force a refusal now.
    ctx.state.socket!.drop();
    ctx.state.token = 'stale';
    ctx.state.socket!.connect();
    await flush();
    expect(ctx.session.status()).toBe('connecting');
    ctx.runTimers();
    await flush();
    await flush();
    expect(ctx.refreshToken).toHaveBeenCalledTimes(1);
    expect(ctx.state.socket!.handshakes.at(-1)).toBe('fresh');
    expect(ctx.session.status()).toBe('online');
  });

  it('does not reconnect when the session has really ended', async () => {
    const ctx = setup({ refresh: async () => false });
    ctx.session.start();
    await flush();
    ctx.state.socket!.accept = () => false;
    ctx.state.socket!.drop();
    ctx.state.socket!.connect();
    await flush();
    const before = ctx.state.socket!.connects;
    ctx.runTimers();
    await flush();
    await flush();
    expect(ctx.state.socket!.connects).toBe(before);
  });

  it('stop disconnects and goes offline', async () => {
    const { session, state } = setup();
    session.start();
    await flush();
    session.stop();
    expect(state.socket!.connected).toBe(false);
    expect(session.status()).toBe('offline');
    await expect(session.request('group:join', {})).rejects.toMatchObject({ code: 'not_connected' });
  });
});
