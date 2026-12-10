/** What the person chose to make on the create screen. */
export type ComposeMode = 'post' | 'story' | 'reel';

/** Longest video the app lets anyone pick (the server enforces the same limit: MEDIA_MAX_VIDEO_SECONDS). */
export const MAX_VIDEO_SECONDS = 60;

export type ServerPostKind = 'photo' | 'carousel' | 'video' | 'reel' | 'activity';

/**
 * The server's post kind for what is being published (docs/api/social.md):
 * an activity share, several items (carousel), one video (reel or video post) or one photo.
 */
export function postKindFor(media: { type: 'image' | 'video' }[], opts: { activity?: boolean; reel?: boolean } = {}): ServerPostKind {
  if (opts.activity) return 'activity';
  if (media.length > 1) return 'carousel';
  if (media[0]?.type === 'video') return opts.reel ? 'reel' : 'video';
  return 'photo';
}

/**
 * Why a picked video cannot be used, or null when it can.
 * `durationMs` is what the image picker reports (milliseconds); unknown durations are let through for the server to check.
 */
export function videoProblem(durationMs: number | null | undefined): string | null {
  if (durationMs == null) return null;
  return durationMs / 1000 > MAX_VIDEO_SECONDS + 0.5 ? `Videos can be up to ${MAX_VIDEO_SECONDS} seconds. Trim it and try again.` : null;
}
