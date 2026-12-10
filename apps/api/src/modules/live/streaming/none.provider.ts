import type { StreamingProvider } from './streaming-provider.js';

/**
 * No video infrastructure configured (STREAMING_PROVIDER=none). Live sessions
 * still work end to end for everything else: viewers, comments and reactions.
 * Every response says that video is unavailable.
 */
export class NoStreamingProvider implements StreamingProvider {
  readonly name = 'none';
  readonly carriesVideo = false;
  readonly supportsRecording = false;

  async createRoom(): Promise<{ roomId: null; playbackUrl: null }> {
    return { roomId: null, playbackUrl: null };
  }

  access(): null {
    return null;
  }

  async endRoom(): Promise<void> {}
}
