/**
 * The upload flow for one photo or video, with the network injected so it is
 * unit tested in Node:
 *
 *   1. POST /media/uploads           → a media row and a one-time upload address
 *   2. PUT the bytes to that address (exactly the given headers, no bearer token)
 *   3. POST /media/:id/complete
 *   4. GET  /media/:id until `ready` (or `failed`, with the server's note)
 */
export type MediaPurpose = 'post' | 'story' | 'avatar' | 'cover' | 'activity' | 'message' | 'exclusive';

export interface UploadedMediaDto {
  id: string;
  type: 'image' | 'video';
  uri?: string;
  thumbnailUri?: string;
  status: string;
  note?: string | null;
  aspect?: number;
  durationSec?: number;
}

export interface UploadTicketDto {
  media: UploadedMediaDto;
  upload: { method?: string; url: string; headers?: Record<string, string>; expiresAt?: string; maxBytes?: number };
}

export interface UploadDeps {
  createUpload(body: { type: 'image' | 'video'; contentType: string; sizeBytes: number; purpose: MediaPurpose }): Promise<UploadTicketDto>;
  /** Sends the file bytes. Resolves with the HTTP status. */
  putFile(url: string, method: string, headers: Record<string, string>): Promise<number>;
  complete(id: string): Promise<UploadedMediaDto>;
  get(id: string): Promise<UploadedMediaDto>;
  sleep(ms: number): Promise<void>;
}

export class MediaUploadError extends Error {
  readonly code: 'too_large' | 'upload_failed' | 'processing_failed' | 'timeout' | 'unsupported';
  constructor(code: MediaUploadError['code'], message: string) {
    super(message);
    this.name = 'MediaUploadError';
    this.code = code;
  }
}

const EXT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
};

/** Best content type for a picked file: what the device reported, else the file extension, else JPEG. */
export function contentTypeFor(uri: string, reported?: string | null): string {
  const r = (reported ?? '').trim().toLowerCase();
  if (r === 'image/jpg') return 'image/jpeg';
  if (/^(image|video)\/[a-z0-9.+-]+$/.test(r)) return r;
  const ext = uri.split(/[?#]/)[0].split('.').pop()?.toLowerCase() ?? '';
  return EXT_TYPES[ext] ?? 'image/jpeg';
}

export interface UploadInput {
  contentType: string;
  sizeBytes: number;
  purpose: MediaPurpose;
  /** How long to wait for processing before giving up (default 30 s for images, 5 min for videos, which are transcoded). */
  processTimeoutMs?: number;
  pollMs?: number;
}

export async function runUpload(deps: UploadDeps, input: UploadInput): Promise<UploadedMediaDto> {
  if (!(input.sizeBytes > 0)) throw new MediaUploadError('unsupported', 'That file is empty or could not be read.');
  if (/hei[cf]/.test(input.contentType)) throw new MediaUploadError('unsupported', 'HEIC photos are not supported yet. Choose a JPEG or PNG photo.');
  const type = input.contentType.startsWith('video/') ? 'video' : 'image';
  const ticket = await deps.createUpload({ type, contentType: input.contentType, sizeBytes: input.sizeBytes, purpose: input.purpose });
  if (ticket.upload.maxBytes && input.sizeBytes > ticket.upload.maxBytes) {
    throw new MediaUploadError('too_large', `That file is too large (limit ${Math.round(ticket.upload.maxBytes / 1024 / 1024)} MB).`);
  }
  const status = await deps.putFile(ticket.upload.url, ticket.upload.method ?? 'PUT', ticket.upload.headers ?? {});
  if (status < 200 || status >= 300) throw new MediaUploadError('upload_failed', 'The upload did not finish. Check your connection and try again.');

  let media = await deps.complete(ticket.media.id);
  const deadline = Date.now() + (input.processTimeoutMs ?? (type === 'video' ? 300_000 : 30_000));
  const pollMs = input.pollMs ?? (type === 'video' ? 2_000 : 700);
  while (media.status !== 'ready' && media.status !== 'failed') {
    if (Date.now() >= deadline) throw new MediaUploadError('timeout', 'The server is still processing this file. Try again in a moment.');
    await deps.sleep(pollMs);
    media = await deps.get(ticket.media.id);
  }
  if (media.status === 'failed') throw new MediaUploadError('processing_failed', media.note || 'The server could not process this file.');
  return media;
}
