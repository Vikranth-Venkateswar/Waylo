/**
 * What the API needs from the infrastructure that carries live video.
 * The API itself never transports video: clients publish and play media
 * directly with the provider, using short-lived credentials minted here.
 */
export interface StreamingProvider {
  readonly name: string;
  /** False for the `none` provider: sessions, chat and payments work, but there is no picture or sound. */
  readonly carriesVideo: boolean;
  /** Whether this provider can record a session. Recording also needs the host's consent. */
  readonly supportsRecording: boolean;

  /** Reserves a room for a session. Called once, when the session is created. */
  createRoom(sessionId: string): Promise<{ roomId: string | null; playbackUrl: string | null }>;

  /** Credentials for one participant. `null` when the provider carries no video. */
  access(input: { roomId: string; userId: string; displayName: string; role: 'host' | 'viewer' }): VideoAccess | null;

  /** Closes the room and disconnects everyone in it. Must not throw if the room is already gone. */
  endRoom(roomId: string): Promise<void>;
}

export interface VideoAccess {
  /** Server URL the client SDK connects to. */
  url: string;
  /** Short-lived credential for this user and room only. */
  token: string;
  expiresAt: string;
}

export const STREAMING_PROVIDER = Symbol('STREAMING_PROVIDER');
