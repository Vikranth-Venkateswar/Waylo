import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import { PHOTO_TYPES, uploadListingPhoto } from '../api';
import { Button, errorText } from '../ui';

export const MAX_PHOTOS = 12;
const MAX_BYTES = 15 * 1024 * 1024;

type Item =
  | { key: string; kind: 'existing'; url: string }
  | { key: string; kind: 'new'; file: File; preview: string; mediaId?: string; status: 'uploading' | 'done' | 'error'; error?: string };

let seq = 0;
const nextKey = () => `p${++seq}`;

/**
 * The photos of a listing being edited. Existing photos are kept by URL; new
 * files are uploaded as soon as they are picked, so saving only sends ids.
 */
export function usePhotos(initial: string[]) {
  const [items, setItems] = useState<Item[]>(() => initial.map((url) => ({ key: nextKey(), kind: 'existing' as const, url })));
  const previews = useRef(new Set<string>());

  useEffect(() => {
    const set = previews.current;
    return () => {
      for (const p of set) URL.revokeObjectURL(p);
      set.clear();
    };
  }, []);

  const update = (key: string, patch: Partial<Extract<Item, { kind: 'new' }>>) => setItems((list) => list.map((i) => (i.key === key && i.kind === 'new' ? { ...i, ...patch } : i)));

  const start = (key: string, file: File) => {
    update(key, { status: 'uploading', error: undefined });
    uploadListingPhoto(file).then(
      (mediaId) => update(key, { status: 'done', mediaId }),
      (e: unknown) => update(key, { status: 'error', error: errorText(e, 'Upload failed') }),
    );
  };

  const add = (files: File[]): string | null => {
    const room = MAX_PHOTOS - items.length;
    let problem: string | null = null;
    const accepted: Item[] = [];
    for (const file of files) {
      if (!PHOTO_TYPES.includes(file.type)) {
        problem = `${file.name}: use a JPEG, PNG or WebP photo.`;
        continue;
      }
      if (file.size > MAX_BYTES) {
        problem = `${file.name} is larger than 15 MB.`;
        continue;
      }
      if (accepted.length >= room) {
        problem = `A listing can have up to ${MAX_PHOTOS} photos.`;
        break;
      }
      const preview = URL.createObjectURL(file);
      previews.current.add(preview);
      accepted.push({ key: nextKey(), kind: 'new', file, preview, status: 'uploading' });
    }
    if (accepted.length) {
      setItems((list) => [...list, ...accepted]);
      for (const a of accepted) if (a.kind === 'new') start(a.key, a.file);
    }
    return problem;
  };

  const remove = (key: string) =>
    setItems((list) => {
      const gone = list.find((i) => i.key === key);
      if (gone?.kind === 'new') {
        URL.revokeObjectURL(gone.preview);
        previews.current.delete(gone.preview);
      }
      return list.filter((i) => i.key !== key);
    });

  const move = (key: string, by: -1 | 1) =>
    setItems((list) => {
      const i = list.findIndex((x) => x.key === key);
      const j = i + by;
      if (i < 0 || j < 0 || j >= list.length) return list;
      const next = [...list];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });

  const retry = (key: string) => {
    const it = items.find((i) => i.key === key);
    if (it?.kind === 'new') start(key, it.file);
  };

  const uploading = items.some((i) => i.kind === 'new' && i.status === 'uploading');
  const failed = items.some((i) => i.kind === 'new' && i.status === 'error');
  /** What the API expects, in display order. */
  const payload = items.flatMap((i): ({ url: string } | { mediaId: string })[] => (i.kind === 'existing' ? [{ url: i.url }] : i.mediaId ? [{ mediaId: i.mediaId }] : []));

  return { items, add, remove, move, retry, uploading, failed, payload };
}

export type PhotosState = ReturnType<typeof usePhotos>;

export function PhotosField({ photos }: { photos: PhotosState }) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    setProblem(photos.add(Array.from(e.target.files ?? [])));
    e.target.value = '';
  };
  const full = photos.items.length >= MAX_PHOTOS;
  const firstError = photos.items.flatMap((i) => (i.kind === 'new' && i.status === 'error' && i.error ? [i.error] : []))[0];
  return (
    <div className="photos">
      <div className="row between">
        <span className="field-label">
          Photos ({photos.items.length}/{MAX_PHOTOS})
        </span>
        <span className="field-hint">The first photo is the cover. JPEG, PNG or WebP.</span>
      </div>
      <ul className="photo-grid">
        {photos.items.map((p, i) => {
          const src = p.kind === 'existing' ? p.url : p.preview;
          return (
            <li key={p.key} className="photo">
              <img src={src} alt={`Photo ${i + 1}`} />
              {i === 0 && <span className="photo-tag">Cover</span>}
              {p.kind === 'new' && p.status === 'uploading' && <span className="photo-status">Uploading…</span>}
              {p.kind === 'new' && p.status === 'error' && (
                <span className="photo-status photo-error" title={p.error}>
                  Failed
                  <button type="button" className="link" onClick={() => photos.retry(p.key)}>
                    Retry
                  </button>
                </span>
              )}
              <div className="photo-tools">
                <button type="button" aria-label="Move earlier" disabled={i === 0} onClick={() => photos.move(p.key, -1)}>
                  ←
                </button>
                <button type="button" aria-label="Move later" disabled={i === photos.items.length - 1} onClick={() => photos.move(p.key, 1)}>
                  →
                </button>
                <button type="button" aria-label="Remove photo" onClick={() => photos.remove(p.key)}>
                  ×
                </button>
              </div>
            </li>
          );
        })}
        {!full && (
          <li className="photo photo-add">
            <button type="button" onClick={() => input.current?.click()}>
              + Add photos
            </button>
          </li>
        )}
      </ul>
      <input ref={input} type="file" accept={PHOTO_TYPES.join(',')} multiple hidden onChange={onPick} />
      {problem && <p className="field-error">{problem}</p>}
      {photos.failed && (
        <p className="field-error">
          Some photos did not upload{firstError ? ` (${firstError})` : ''}. Retry them or remove them before saving.
        </p>
      )}
      {photos.items.length === 0 && (
        <p className="field-hint">
          Listings with photos get far more bookings.{' '}
          <Button small kind="ghost" onClick={() => input.current?.click()}>
            Choose photos
          </Button>
        </p>
      )}
    </div>
  );
}
