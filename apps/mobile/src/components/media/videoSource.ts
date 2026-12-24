/**
 * Which rendition of a server video to play. Pure TypeScript (no native
 * imports) so it can be unit tested.
 *
 * The server sends a 720p file in `uri` and, for newer videos, a smaller
 * 480p file in `uriLow`. On Wi-Fi or Ethernet the 720p file plays; on mobile
 * data, or while the connection type is not known yet, the 480p one does,
 * which roughly halves the data a reel costs the rider (and the server).
 * Videos hosted on Bunny Stream arrive as one adaptive HLS link in `uri`
 * (no `uriLow`): the player itself picks the quality the connection allows.
 */
export type ConnectionKind = 'WIFI' | 'ETHERNET' | 'CELLULAR' | 'UNKNOWN' | (string & {});

const UNMETERED = new Set(['WIFI', 'ETHERNET']);

export function pickVideoUri(media: { uri?: string; uriLow?: string }, connection: ConnectionKind | undefined): string | undefined {
  if (!media.uriLow) return media.uri;
  if (!media.uri) return media.uriLow;
  return connection && UNMETERED.has(connection) ? media.uri : media.uriLow;
}

/** Seconds of video to buffer ahead: enough to play smoothly, not the whole file. */
export const PLAYING_BUFFER_SEC = 8;
/** A paused or upcoming reel buffers only its first moments, so swiping to it starts instantly. */
export const IDLE_BUFFER_SEC = 2;
