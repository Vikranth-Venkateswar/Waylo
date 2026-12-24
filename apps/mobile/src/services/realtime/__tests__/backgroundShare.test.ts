import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
const app = { currentState: 'background' as string };
const sendLocation = vi.fn();

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => store.get(k) ?? null,
    setItem: async (k: string, v: string) => void store.set(k, v),
    removeItem: async (k: string) => void store.delete(k),
  },
}));
vi.mock('react-native', () => ({ AppState: app }));
vi.mock('../../http/groups', () => ({ groupsApi: { sendLocation: (...a: unknown[]) => sendLocation(...a) } }));
vi.mock('../../http', () => ({ isHttpError: (e: unknown) => typeof e === 'object' && e !== null && 'status' in e }));

(globalThis as { __DEV__?: boolean }).__DEV__ = false;
const { setBackgroundShareGroup, shareFromBackground, resetBackgroundShareForTests, BACKGROUND_SHARE_GAP_MS } = await import('../backgroundShare');

const NOW = 1_800_000_000_000;
const fix = (ageMs: number, extra: { mocked?: boolean } = {}) =>
  ({ timestamp: NOW - ageMs, mocked: extra.mocked ?? false, coords: { latitude: 32.24, longitude: 77.19, speed: 12, heading: 90, accuracy: 6, altitude: null, altitudeAccuracy: null } }) as never;

beforeEach(() => {
  store.clear();
  sendLocation.mockReset().mockResolvedValue({ participant: {} });
  app.currentState = 'background';
  resetBackgroundShareForTests();
});

describe('background group sharing', () => {
  it('sends nothing unless the rider is sharing', async () => {
    await shareFromBackground([fix(1000)], NOW);
    expect(sendLocation).not.toHaveBeenCalled();
  });

  it('sends the newest real fix to the shared ride, at most every 10 s', async () => {
    await setBackgroundShareGroup('g1');
    await shareFromBackground([fix(5000), fix(1000), fix(3000)], NOW);
    expect(sendLocation).toHaveBeenCalledTimes(1);
    expect(sendLocation.mock.calls[0][0]).toBe('g1');
    expect(sendLocation.mock.calls[0][1]).toMatchObject({ latitude: 32.24, longitude: 77.19, recordedAt: new Date(NOW - 1000).toISOString(), speedMps: 12 });
    await shareFromBackground([fix(0)], NOW + 4000);
    expect(sendLocation).toHaveBeenCalledTimes(1);
    await shareFromBackground([fix(0)], NOW + BACKGROUND_SHARE_GAP_MS);
    expect(sendLocation).toHaveBeenCalledTimes(2);
  });

  it('remembers the ride for a fresh background runtime', async () => {
    await setBackgroundShareGroup('g2');
    resetBackgroundShareForTests(); // new JS runtime: memory is empty, storage is not
    await shareFromBackground([fix(1000)], NOW);
    expect(sendLocation.mock.calls[0][0]).toBe('g2');
  });

  it('leaves it to the foreground feed while the app is on screen', async () => {
    await setBackgroundShareGroup('g1');
    app.currentState = 'active';
    await shareFromBackground([fix(1000)], NOW);
    expect(sendLocation).not.toHaveBeenCalled();
  });

  it('never sends mocked or old readings', async () => {
    await setBackgroundShareGroup('g1');
    await shareFromBackground([fix(1000, { mocked: true })], NOW);
    await shareFromBackground([fix(120_000)], NOW);
    expect(sendLocation).not.toHaveBeenCalled();
  });

  it('stops by itself when the server says sharing is over', async () => {
    await setBackgroundShareGroup('g1');
    sendLocation.mockRejectedValueOnce({ status: 409, code: 'not_sharing' });
    await shareFromBackground([fix(1000)], NOW);
    await shareFromBackground([fix(0)], NOW + BACKGROUND_SHARE_GAP_MS);
    expect(sendLocation).toHaveBeenCalledTimes(1);
    expect(store.size).toBe(0);
  });

  it('keeps sharing after a network error', async () => {
    await setBackgroundShareGroup('g1');
    sendLocation.mockRejectedValueOnce(new Error('offline'));
    await shareFromBackground([fix(1000)], NOW);
    await shareFromBackground([fix(0)], NOW + BACKGROUND_SHARE_GAP_MS);
    expect(sendLocation).toHaveBeenCalledTimes(2);
  });

  it('stopping clears it, and a quick stop-then-start keeps the new ride', async () => {
    await setBackgroundShareGroup('g1');
    void setBackgroundShareGroup(null);
    await setBackgroundShareGroup('g3');
    expect(store.get('waylo.backgroundShareGroup')).toBe('g3');
    await setBackgroundShareGroup(null);
    resetBackgroundShareForTests();
    await shareFromBackground([fix(1000)], NOW);
    expect(sendLocation).not.toHaveBeenCalled();
  });
});
