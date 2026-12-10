import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { LiveKitProvider, signLiveKitToken } from './livekit.provider.js';

const config = { url: 'wss://live.example.test', apiKey: 'APIkey123', apiSecret: 'secret-secret-secret-secret-1234' };
const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

describe('LiveKit access tokens', () => {
  it('is an HS256 JWT signed with the API secret', () => {
    const token = signLiveKitToken(config, { identity: 'u1', ttlSec: 60, video: { room: 'r', roomJoin: true } }, 1_000_000);
    const [h, p, s] = token.split('.');
    expect(decode(h)).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(decode(p)).toMatchObject({ iss: 'APIkey123', sub: 'u1', exp: 1_000_060, video: { room: 'r', roomJoin: true } });
    expect(s).toBe(createHmac('sha256', config.apiSecret).update(`${h}.${p}`).digest('base64url'));
    expect(token).not.toContain(config.apiSecret);
  });

  it('only the host may publish; viewers can only watch that one room', () => {
    const provider = new LiveKitProvider(config);
    const host = decode(provider.access({ roomId: 'room-a', userId: 'host', displayName: 'Host', role: 'host' }).token.split('.')[1]);
    const viewer = decode(provider.access({ roomId: 'room-a', userId: 'viewer', displayName: 'V', role: 'viewer' }).token.split('.')[1]);
    expect(host.video).toMatchObject({ room: 'room-a', roomJoin: true, canPublish: true, canSubscribe: true });
    expect(viewer.video).toMatchObject({ room: 'room-a', roomJoin: true, canPublish: false, roomCreate: false, canSubscribe: true });
    expect(viewer.sub).toBe('viewer');
    expect(viewer.exp).toBeGreaterThan(Date.now() / 1000);
  });

  it('never claims to record', () => {
    expect(new LiveKitProvider(config).supportsRecording).toBe(false);
  });
});
