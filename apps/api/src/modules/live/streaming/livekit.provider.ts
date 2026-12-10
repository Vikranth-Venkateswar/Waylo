import { createHmac } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { StreamingProvider, VideoAccess } from './streaming-provider.js';

interface Config {
  /** wss:// (or ws://) URL of the LiveKit server. */
  url: string;
  apiKey: string;
  apiSecret: string;
}

const b64url = (input: Buffer | string) => Buffer.from(input).toString('base64url');

/** Signs a LiveKit access token: a compact HS256 JWT whose `video` claim carries the grants. */
export function signLiveKitToken(config: { apiKey: string; apiSecret: string }, claims: { identity: string; name?: string; ttlSec: number; video: Record<string, unknown> }, nowSec = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({ iss: config.apiKey, sub: claims.identity, name: claims.name, nbf: nowSec - 10, exp: nowSec + claims.ttlSec, video: claims.video }));
  const signature = createHmac('sha256', config.apiSecret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

/**
 * LiveKit (Cloud or self-hosted). Hosts publish and viewers subscribe over
 * WebRTC straight to LiveKit; this API only mints per-user room tokens and
 * closes rooms.
 *
 * NOT YET EXERCISED AGAINST A LIVEKIT SERVER: none existed when this was
 * written. The token layout follows LiveKit's access-token specification and
 * is unit-tested for shape and signature only. Recording (LiveKit Egress)
 * needs storage configuration and is not implemented, so `supportsRecording`
 * is false and nothing is ever recorded.
 */
export class LiveKitProvider implements StreamingProvider {
  readonly name = 'livekit';
  readonly carriesVideo = true;
  readonly supportsRecording = false;
  private readonly logger = new Logger(LiveKitProvider.name);
  /** Viewer and host tokens last this long; clients ask for a new one to rejoin later. */
  tokenTtlSec = 4 * 3600;

  constructor(private readonly config: Config) {}

  async createRoom(sessionId: string): Promise<{ roomId: string; playbackUrl: null }> {
    // LiveKit creates the room when the host connects with a roomCreate-capable token.
    return { roomId: `waylo-live-${sessionId}`, playbackUrl: null };
  }

  access(input: { roomId: string; userId: string; displayName: string; role: 'host' | 'viewer' }): VideoAccess {
    const host = input.role === 'host';
    const token = signLiveKitToken(this.config, {
      identity: input.userId,
      name: input.displayName,
      ttlSec: this.tokenTtlSec,
      video: { room: input.roomId, roomJoin: true, roomCreate: host, canPublish: host, canPublishData: false, canSubscribe: true },
    });
    return { url: this.config.url, token, expiresAt: new Date(Date.now() + this.tokenTtlSec * 1000).toISOString() };
  }

  async endRoom(roomId: string): Promise<void> {
    const httpUrl = this.config.url.replace(/^ws/i, 'http').replace(/\/$/, '');
    const token = signLiveKitToken(this.config, { identity: 'waylo-api', ttlSec: 60, video: { roomCreate: true, roomAdmin: true, room: roomId } });
    try {
      const res = await fetch(`${httpUrl}/twirp/livekit.RoomService/DeleteRoom`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ room: roomId }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok && res.status !== 404) this.logger.warn(`could not close room ${roomId}: HTTP ${res.status}`);
    } catch (e) {
      this.logger.warn(`could not close room ${roomId}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
