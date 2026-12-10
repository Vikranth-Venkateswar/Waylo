import { http } from './index';
import { contentTypeFor, runUpload, MediaUploadError, type MediaPurpose, type UploadDeps, type UploadedMediaDto, type UploadTicketDto } from './mediaUpload';

/** Media uploads from the device (docs/api/media-ads-admin.md). */
const enc = encodeURIComponent;

export const mediaApi = {
  createUpload: (body: Parameters<UploadDeps['createUpload']>[0]) => http.post<UploadTicketDto>('/media/uploads', body),
  complete: (id: string) => http.post<UploadedMediaDto>(`/media/${enc(id)}/complete`),
  get: (id: string) => http.get<UploadedMediaDto>(`/media/${enc(id)}`),
  remove: (id: string) => http.delete<void>(`/media/${enc(id)}`),
};

/** True for a file on this device (not yet on the server). */
export const isLocalUri = (uri?: string) => !!uri && !/^https?:\/\//i.test(uri);

/**
 * Uploads one picked file and waits until the server has processed it.
 * Throws `MediaUploadError` (message is safe to show) or an `HttpError`.
 */
export async function uploadLocalFile(uri: string, purpose: MediaPurpose, reportedType?: string | null): Promise<UploadedMediaDto> {
  let blob: Blob;
  try {
    blob = await (await fetch(uri)).blob();
  } catch {
    throw new MediaUploadError('unsupported', 'That file could not be read from your device.');
  }
  const contentType = contentTypeFor(uri, reportedType ?? blob.type);
  return runUpload(
    {
      createUpload: mediaApi.createUpload,
      complete: mediaApi.complete,
      get: mediaApi.get,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      // Straight to storage: only the headers the server signed, never the bearer token.
      putFile: async (url, method, headers) => (await fetch(url, { method, headers, body: blob })).status,
    },
    { contentType, sizeBytes: blob.size, purpose },
  );
}

export { MediaUploadError } from './mediaUpload';
