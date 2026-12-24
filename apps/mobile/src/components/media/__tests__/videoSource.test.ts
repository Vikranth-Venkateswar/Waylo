import { describe, expect, it } from 'vitest';
import { IDLE_BUFFER_SEC, PLAYING_BUFFER_SEC, pickVideoUri } from '../videoSource';

const both = { uri: 'https://cdn/x/video720.mp4', uriLow: 'https://cdn/x/video480.mp4' };

describe('pickVideoUri', () => {
  it('plays 720p on Wi-Fi and Ethernet', () => {
    expect(pickVideoUri(both, 'WIFI')).toBe(both.uri);
    expect(pickVideoUri(both, 'ETHERNET')).toBe(both.uri);
  });

  it('plays 480p on mobile data or an unknown connection', () => {
    expect(pickVideoUri(both, 'CELLULAR')).toBe(both.uriLow);
    expect(pickVideoUri(both, 'UNKNOWN')).toBe(both.uriLow);
    expect(pickVideoUri(both, undefined)).toBe(both.uriLow);
  });

  it('falls back to whatever exists (older videos have no 480p file)', () => {
    expect(pickVideoUri({ uri: 'a.mp4' }, 'CELLULAR')).toBe('a.mp4');
    expect(pickVideoUri({ uriLow: 'b.mp4' }, 'WIFI')).toBe('b.mp4');
    expect(pickVideoUri({}, 'WIFI')).toBeUndefined();
  });

  it('never buffers a whole reel ahead', () => {
    expect(IDLE_BUFFER_SEC).toBeLessThan(PLAYING_BUFFER_SEC);
    expect(PLAYING_BUFFER_SEC).toBeLessThanOrEqual(10);
  });
});
