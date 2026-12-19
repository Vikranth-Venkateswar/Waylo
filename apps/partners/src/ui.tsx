import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { ApiError, get, type Page } from './api';

export const APP_NAME = (import.meta.env.VITE_APP_NAME ?? '').trim() || 'Waylo';

/* ───────────── Data helpers ───────────── */

type Params = Record<string, string | number | boolean | undefined | null>;

/** A cursor-paginated list with a "Load more" button. */
export function useList<T>(path: string, params: Params = {}, limit = 20) {
  const q = useInfiniteQuery({
    queryKey: [path, params],
    queryFn: ({ pageParam }) => get<Page<T>>(path, { ...params, limit, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  return { ...q, items: q.data?.pages.flatMap((p) => p.items) ?? [] };
}

export const errorText = (e: unknown, fallback = 'Something went wrong') => (e instanceof ApiError || e instanceof Error ? e.message : fallback);

/** Runs a change, then refreshes what is on screen. Errors surface as a toast. */
export function useAction<A = void, R = unknown>(fn: (arg: A) => Promise<R>, done?: string, onDone?: (r: R) => void) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (r) => {
      await qc.invalidateQueries();
      if (done) toast(done, 'ok');
      onDone?.(r);
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
}

/** A value that settles after the user stops typing. */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/* ───────────── Toasts ───────────── */

type ToastFn = (message: string, kind: 'ok' | 'error') => void;
let pushToast: ToastFn = () => undefined;
export const useToast = (): ToastFn => (m, k) => pushToast(m, k);

export function Toasts() {
  const [items, setItems] = useState<{ id: number; message: string; kind: 'ok' | 'error' }[]>([]);
  useEffect(() => {
    let n = 0;
    pushToast = (message, kind) => {
      const id = ++n;
      setItems((list) => [...list, { id, message, kind }]);
      setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), kind === 'error' ? 8000 : 3500);
    };
    return () => {
      pushToast = () => undefined;
    };
  }, []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          {t.message}
        </div>
      ))}
    </div>
  );
}

/* ───────────── Layout pieces ───────────── */

export function PageHeader({ title, hint, children, back }: { title: string; hint?: ReactNode; children?: ReactNode; back?: ReactNode }) {
  return (
    <header className="page-header">
      <div className="page-title">
        {back}
        <h1>{title}</h1>
        {hint && <p className="muted">{hint}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </header>
  );
}

export function Card({ title, children, actions, className }: { title?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <section className={`card${className ? ` ${className}` : ''}`}>
      {(title || actions) && (
        <div className="card-head">
          {title && <h2>{title}</h2>}
          {actions && <div className="row">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'warn' }) {
  return (
    <div className={`stat${tone ? ` stat-${tone}` : ''}`}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

const TONES: Record<string, string> = {
  confirmed: 'good', completed: 'good', delivered: 'good', published: 'good', available: 'good',
  pendingPayment: 'warn', placed: 'warn', shipped: 'info', pending: 'warn', draft: 'neutral', hidden: 'bad',
  cancelled: 'neutral', expired: 'neutral', paidOut: 'neutral',
};
const WORDS: Record<string, string> = { pendingPayment: 'awaiting payment', paidOut: 'paid out' };

/** Status is always written out; the colour only reinforces it. */
export function Badge({ value, tone, label }: { value: string; tone?: string; label?: string }) {
  return <span className={`badge badge-${tone ?? TONES[value] ?? 'neutral'}`}>{label ?? WORDS[value] ?? value.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()}</span>;
}

export function Button({
  children,
  onClick,
  kind = 'default',
  disabled,
  type = 'button',
  title,
  small,
}: {
  children: ReactNode;
  onClick?: () => void;
  kind?: 'default' | 'primary' | 'danger' | 'ghost';
  disabled?: boolean;
  type?: 'button' | 'submit';
  title?: string;
  small?: boolean;
}) {
  return (
    <button type={type} className={`btn btn-${kind}${small ? ' btn-sm' : ''}`} onClick={onClick} disabled={disabled} title={title}>
      {children}
    </button>
  );
}

/** Loading, error and "load more" states shared by every list. */
export function ListState({ q, emptyText, count }: { q: { isLoading: boolean; error: unknown; hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown }; emptyText?: ReactNode; count: number }) {
  if (q.isLoading) return <p className="empty">Loading…</p>;
  if (q.error) return <p className="error-box">{errorText(q.error, 'Could not load this list.')}</p>;
  if (count === 0) return <div className="empty">{emptyText ?? 'Nothing here yet.'}</div>;
  if (!q.hasNextPage) return null;
  return (
    <div className="center">
      <Button onClick={() => void q.fetchNextPage()} disabled={q.isFetchingNextPage}>
        {q.isFetchingNextPage ? 'Loading…' : 'Load more'}
      </Button>
    </div>
  );
}

export function QueryState({ q }: { q: { isLoading: boolean; error: unknown } }) {
  if (q.isLoading) return <p className="empty">Loading…</p>;
  if (q.error) return <p className="error-box">{errorText(q.error, 'Could not load.')}</p>;
  return null;
}

export function Thumb({ src, alt = '', size = 'md' }: { src?: string | null; alt?: string; size?: 'md' | 'lg' }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return <div className={`thumb thumb-${size} thumb-empty`} aria-hidden="true" />;
  return <img className={`thumb thumb-${size}`} src={src} alt={alt} loading="lazy" onError={() => setBroken(true)} />;
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return <input type="search" className="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} maxLength={60} />;
}

export function Tabs<T extends string>({ value, onChange, tabs, label }: { value: T; onChange: (v: T) => void; tabs: [T, ReactNode][]; label: string }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map(([v, text]) => (
        <button key={v} role="tab" type="button" aria-selected={value === v} className={value === v ? 'tab active' : 'tab'} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/* ───────────── Forms and dialogs ───────────── */

export function Field({ label, hint, children, error, wide }: { label: string; hint?: ReactNode; children: ReactNode; error?: string | null; wide?: boolean }) {
  return (
    <label className={`field${wide ? ' field-wide' : ''}`}>
      <span className="field-label">{label}</span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function Select<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: (T | [T, string])[]; label: string }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => {
        const [v, text] = Array.isArray(o) ? o : [o, o];
        return (
          <option key={v} value={v}>
            {text}
          </option>
        );
      })}
    </select>
  );
}

/** A list of short texts entered one at a time (amenities, highlights …). */
export function ChipsInput({ value, onChange, max, maxLen, placeholder, label }: { value: string[]; onChange: (v: string[]) => void; max: number; maxLen: number; placeholder: string; label: string }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const t = draft.trim().slice(0, maxLen);
    if (!t || value.length >= max) return;
    if (!value.some((v) => v.toLowerCase() === t.toLowerCase())) onChange([...value, t]);
    setDraft('');
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add();
    } else if (e.key === 'Backspace' && !draft && value.length) {
      onChange(value.slice(0, -1));
    }
  };
  return (
    <div className="chips-input">
      {value.length > 0 && (
        <ul className="chips" aria-label={label}>
          {value.map((v, i) => (
            <li key={v} className="chip">
              <span>{v}</span>
              <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="row nowrap">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} placeholder={value.length >= max ? `Up to ${max}` : placeholder} disabled={value.length >= max} maxLength={maxLen} aria-label={label} />
        <Button small onClick={add} disabled={!draft.trim() || value.length >= max}>
          Add
        </Button>
      </div>
    </div>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} className={wide ? 'modal modal-wide' : 'modal'} onClose={onClose} onCancel={onClose}>
      <div className="modal-head">
        <h2>{title}</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}

/** Asks for a written reason (3–300 characters), which the customer sees. */
export function ReasonDialog({ title, label = 'Reason', hint, confirm, danger, extra, busy, onClose, onSubmit }: { title: string; label?: string; hint?: string; confirm: string; danger?: boolean; extra?: ReactNode; busy?: boolean; onClose: () => void; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  const ok = reason.trim().length >= 3;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ok) onSubmit(reason.trim());
  };
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} className="form">
        {extra}
        <Field label={label} hint={hint ?? 'At least 3 characters.'}>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={300} autoFocus required minLength={3} />
        </Field>
        <div className="row end">
          <Button onClick={onClose} kind="ghost">
            Keep it
          </Button>
          <Button type="submit" kind={danger ? 'danger' : 'primary'} disabled={!ok || busy}>
            {busy ? 'Working…' : confirm}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function Confirm({ title, body, confirm, danger, busy, onClose, onConfirm }: { title: string; body: ReactNode; confirm: string; danger?: boolean; busy?: boolean; onClose: () => void; onConfirm: () => void }) {
  return (
    <Modal title={title} onClose={onClose}>
      <div className="form">
        <div>{body}</div>
        <div className="row end">
          <Button onClick={onClose} kind="ghost">
            Cancel
          </Button>
          <Button kind={danger ? 'danger' : 'primary'} onClick={onConfirm} disabled={busy}>
            {busy ? 'Working…' : confirm}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
