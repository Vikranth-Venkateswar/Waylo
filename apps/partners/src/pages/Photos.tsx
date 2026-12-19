import { ChevronLeft, ChevronRight, GripVertical, ImagePlus, RotateCw, Star, Trash2, Upload } from 'lucide-react';
import { type ChangeEvent, type DragEvent, useEffect, useRef, useState } from 'react';
import { PHOTO_TYPES, uploadListingPhoto } from '../api';
import { cx, errorText, Spinner } from '../ui';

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

  /** Moves a photo to sit at another photo's position (drag and drop). */
  const moveTo = (key: string, targetKey: string) =>
    setItems((list) => {
      const from = list.findIndex((x) => x.key === key);
      const to = list.findIndex((x) => x.key === targetKey);
      if (from < 0 || to < 0 || from === to) return list;
      const next = [...list];
      const [it] = next.splice(from, 1);
      next.splice(to, 0, it!);
      return next;
    });

  const makeCover = (key: string) =>
    setItems((list) => {
      const it = list.find((x) => x.key === key);
      return it ? [it, ...list.filter((x) => x.key !== key)] : list;
    });

  const retry = (key: string) => {
    const it = items.find((i) => i.key === key);
    if (it?.kind === 'new') start(key, it.file);
  };

  const uploading = items.some((i) => i.kind === 'new' && i.status === 'uploading');
  const failed = items.some((i) => i.kind === 'new' && i.status === 'error');
  /** What the API expects, in display order. */
  const payload = items.flatMap((i): ({ url: string } | { mediaId: string })[] => (i.kind === 'existing' ? [{ url: i.url }] : i.mediaId ? [{ mediaId: i.mediaId }] : []));
  const first = items[0];
  const cover = first ? (first.kind === 'existing' ? first.url : first.preview) : null;

  return { items, add, remove, move, moveTo, makeCover, retry, uploading, failed, payload, cover };
}

export type PhotosState = ReturnType<typeof usePhotos>;

export function PhotosField({ photos }: { photos: PhotosState }) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    setProblem(photos.add(Array.from(e.target.files ?? [])));
    e.target.value = '';
  };
  const full = photos.items.length >= MAX_PHOTOS;
  const firstError = photos.items.flatMap((i) => (i.kind === 'new' && i.status === 'error' && i.error ? [i.error] : []))[0];

  const isFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  const onDrop = (e: DragEvent) => {
    if (!isFiles(e)) return;
    e.preventDefault();
    setDragOver(false);
    if (!full) setProblem(photos.add(Array.from(e.dataTransfer.files)));
  };

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="field-label">
          Photos ({photos.items.length}/{MAX_PHOTOS})
        </span>
        <span className="field-hint">The first photo is the cover. Drag to reorder. JPEG, PNG or WebP, up to 15 MB.</span>
      </div>

      {!full && (
        <div
          onDragOver={(e) => {
            if (isFiles(e)) {
              e.preventDefault();
              setDragOver(true);
            }
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          className={cx('grid justify-items-center gap-2 rounded-xl border-2 border-dashed px-4 py-7 text-center transition-colors', dragOver ? 'border-brand bg-brand-soft' : 'border-line-strong bg-surface-2/60')}
        >
          <span className="grid size-11 place-items-center rounded-full bg-surface text-accent shadow-card">
            <Upload className="size-5" aria-hidden />
          </span>
          <div className="text-[13.5px] font-medium text-ink">
            Drag photos here or{' '}
            <button type="button" className="link" onClick={() => input.current?.click()}>
              browse your files
            </button>
          </div>
          <div className="text-xs text-ink-3">Listings with bright, wide photos get far more bookings.</div>
        </div>
      )}

      {photos.items.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {photos.items.map((p, i) => {
            const src = p.kind === 'existing' ? p.url : p.preview;
            return (
              <li
                key={p.key}
                draggable
                onDragStart={(e) => {
                  setDragKey(p.key);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', p.key);
                }}
                onDragEnd={() => setDragKey(null)}
                onDragOver={(e) => {
                  if (dragKey && dragKey !== p.key) {
                    e.preventDefault();
                    photos.moveTo(dragKey, p.key);
                  }
                }}
                onDrop={(e) => {
                  if (dragKey) e.preventDefault();
                }}
                className={cx('group relative aspect-[4/3] cursor-grab overflow-hidden rounded-xl border border-line bg-surface-2 active:cursor-grabbing', dragKey === p.key && 'opacity-40 ring-2 ring-brand', i === 0 && 'ring-2 ring-brand/70')}
              >
                <img src={src} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" draggable={false} />
                <span className="pointer-events-none absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-black/45 to-transparent" aria-hidden />
                {i === 0 && (
                  <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-brand px-2 py-0.5 text-[11px] font-semibold text-white">
                    <Star className="size-3 fill-current" aria-hidden /> Cover
                  </span>
                )}
                <GripVertical className="absolute top-2 right-2 size-4 text-white/90" aria-hidden />
                {p.kind === 'new' && p.status === 'uploading' && (
                  <span className="absolute inset-0 grid place-content-center justify-items-center gap-1.5 bg-[rgba(11,21,48,0.55)] text-[13px] text-white">
                    <Spinner /> Uploading…
                  </span>
                )}
                {p.kind === 'new' && p.status === 'error' && (
                  <span className="absolute inset-0 grid place-content-center justify-items-center gap-1.5 bg-[rgba(208,38,60,0.78)] px-2 text-center text-[13px] text-white" title={p.error}>
                    Upload failed
                    <button type="button" className="inline-flex items-center gap-1 rounded-md bg-white/20 px-2 py-0.5 text-xs font-medium hover:bg-white/30" onClick={() => photos.retry(p.key)}>
                      <RotateCw className="size-3" aria-hidden /> Retry
                    </button>
                  </span>
                )}
                <div className="absolute inset-x-2 bottom-2 flex justify-between gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                  <span className="flex gap-1">
                    <button type="button" className="grid size-7 place-items-center rounded-md bg-[rgba(11,21,48,0.75)] text-white disabled:opacity-35" aria-label="Move earlier" disabled={i === 0} onClick={() => photos.move(p.key, -1)}>
                      <ChevronLeft className="size-4" aria-hidden />
                    </button>
                    <button type="button" className="grid size-7 place-items-center rounded-md bg-[rgba(11,21,48,0.75)] text-white disabled:opacity-35" aria-label="Move later" disabled={i === photos.items.length - 1} onClick={() => photos.move(p.key, 1)}>
                      <ChevronRight className="size-4" aria-hidden />
                    </button>
                    {i > 0 && (
                      <button type="button" className="grid size-7 place-items-center rounded-md bg-[rgba(11,21,48,0.75)] text-white" aria-label="Make cover photo" title="Make cover" onClick={() => photos.makeCover(p.key)}>
                        <Star className="size-3.5" aria-hidden />
                      </button>
                    )}
                  </span>
                  <button type="button" className="grid size-7 place-items-center rounded-md bg-[rgba(11,21,48,0.75)] text-white hover:bg-bad" aria-label="Remove photo" onClick={() => photos.remove(p.key)}>
                    <Trash2 className="size-3.5" aria-hidden />
                  </button>
                </div>
              </li>
            );
          })}
          {!full && (
            <li className="aspect-[4/3]">
              <button type="button" onClick={() => input.current?.click()} className="grid h-full w-full place-content-center justify-items-center gap-1 rounded-xl border-2 border-dashed border-line-strong text-[13px] font-medium text-accent hover:border-brand hover:bg-brand-soft">
                <ImagePlus className="size-5" aria-hidden />
                Add photos
              </button>
            </li>
          )}
        </ul>
      )}
      <input ref={input} type="file" accept={PHOTO_TYPES.join(',')} multiple hidden onChange={onPick} />
      {problem && (
        <p className="field-error" role="alert">
          {problem}
        </p>
      )}
      {photos.failed && (
        <p className="field-error" role="alert">
          Some photos did not upload{firstError ? ` (${firstError})` : ''}. Retry them or remove them before saving.
        </p>
      )}
    </div>
  );
}
