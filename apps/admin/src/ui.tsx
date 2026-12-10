import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { ApiError, get, type Page } from './api';

/* ───────────── Data helpers ───────────── */

type Params = Record<string, string | number | boolean | undefined | null>;

/** A cursor-paginated list with a "Load more" button. */
export function useList<T>(path: string, params: Params = {}) {
  const q = useInfiniteQuery({
    queryKey: [path, params],
    queryFn: ({ pageParam }) => get<Page<T>>(path, { ...params, limit: 25, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  return { ...q, items: q.data?.pages.flatMap((p) => p.items) ?? [] };
}

/** Runs a change, then refreshes everything on screen. Errors surface as a toast. */
export function useAction<A = void>(fn: (arg: A) => Promise<unknown>, done?: string) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await qc.invalidateQueries();
      if (done) toast(done, 'ok');
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Something went wrong', 'error'),
  });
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
      setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), kind === 'error' ? 7000 : 3500);
    };
    return () => {
      pushToast = () => undefined;
    };
  }, []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          {t.kind === 'error' ? '⚠ ' : '✓ '}
          {t.message}
        </div>
      ))}
    </div>
  );
}

/* ───────────── Layout pieces ───────────── */

export function PageHeader({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {hint && <p className="muted">{hint}</p>}
      </div>
      <div className="row">{children}</div>
    </header>
  );
}

export function Card({ title, children, actions }: { title?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card">
      {(title || actions) && (
        <div className="card-head">
          {title && <h2>{title}</h2>}
          <div className="row">{actions}</div>
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: string }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

const TONES: Record<string, string> = {
  active: 'good', ready: 'good', up: 'good', ok: 'good', actioned: 'good', published: 'good', live: 'good',
  open: 'warn', reviewing: 'warn', scheduled: 'warn', paused: 'warn', draft: 'neutral', degraded: 'warn', upcoming: 'warn',
  suspended: 'bad', rejected: 'bad', deleted: 'bad', removed: 'bad', down: 'bad', failed: 'bad',
  admin: 'accent', moderator: 'accent',
  // Monetisation
  paid: 'good', approved: 'good', verified: 'good', processed: 'good', completed: 'good', available: 'good',
  requested: 'warn', processing: 'warn', pending: 'warn', pastDue: 'warn', pendingPayment: 'warn', due: 'warn', interrupted: 'warn', partiallyRefunded: 'warn', sent: 'warn', negotiating: 'warn',
  disputed: 'bad', chargeback: 'bad', revoked: 'bad', terminated: 'bad', reversed: 'bad',
  refunded: 'neutral', cancelled: 'neutral', expired: 'neutral', ended: 'neutral', created: 'neutral', ignored: 'neutral', notSubmitted: 'neutral', notApplied: 'neutral', notPaid: 'neutral',
};

/** Status is always written out; the colour only reinforces it. */
export function Badge({ value, tone }: { value: string; tone?: string }) {
  return <span className={`badge badge-${tone ?? TONES[value] ?? 'neutral'}`}>{value.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()}</span>;
}

export function Button({ children, onClick, kind = 'default', disabled, type = 'button', title }: { children: ReactNode; onClick?: () => void; kind?: 'default' | 'primary' | 'danger' | 'ghost'; disabled?: boolean; type?: 'button' | 'submit'; title?: string }) {
  return (
    <button type={type} className={`btn btn-${kind}`} onClick={onClick} disabled={disabled} title={title}>
      {children}
    </button>
  );
}

export interface Column<T> {
  head: string;
  cell: (row: T) => ReactNode;
  width?: string;
  align?: 'right';
}

export function Table<T>({ columns, rows, rowKey, empty = 'Nothing here yet.' }: { columns: Column<T>[]; rows: T[]; rowKey: (row: T) => string; empty?: string }) {
  if (rows.length === 0) return <p className="empty">{empty}</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {columns.map((c, i) => (
              <th key={i} style={{ width: c.width, textAlign: c.align }}>
                {c.head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={rowKey(r)}>
              {columns.map((c, i) => (
                <td key={i} style={{ textAlign: c.align }}>
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Loading, error and "load more" states shared by every list page. */
export function ListState({ q }: { q: { isLoading: boolean; error: unknown; hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown } }) {
  if (q.isLoading) return <p className="empty">Loading…</p>;
  if (q.error) return <p className="error-box">{q.error instanceof Error ? q.error.message : 'Could not load this list.'}</p>;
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
  if (q.error) return <p className="error-box">{q.error instanceof Error ? q.error.message : 'Could not load.'}</p>;
  return null;
}

/* ───────────── Forms and dialogs ───────────── */

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Select({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: (string | [string, string])[]; label: string }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => {
        const [v, text] = typeof o === 'string' ? [o, o] : o;
        return (
          <option key={v} value={v}>
            {text}
          </option>
        );
      })}
    </select>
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

/** Asks for the written reason that is stored with every moderation decision. */
export function ReasonDialog({ title, label = 'Reason', confirm, danger, extra, onClose, onSubmit }: { title: string; label?: string; confirm: string; danger?: boolean; extra?: ReactNode; onClose: () => void; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (reason.trim().length >= 3) onSubmit(reason.trim());
  };
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} className="form">
        <Field label={label} hint="Recorded in the audit log with your name.">
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} autoFocus required minLength={3} />
        </Field>
        {extra}
        <div className="row end">
          <Button onClick={onClose} kind="ghost">
            Cancel
          </Button>
          <Button type="submit" kind={danger ? 'danger' : 'primary'} disabled={reason.trim().length < 3}>
            {confirm}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function Confirm({ title, body, confirm, danger, onClose, onConfirm }: { title: string; body: ReactNode; confirm: string; danger?: boolean; onClose: () => void; onConfirm: () => void }) {
  return (
    <Modal title={title} onClose={onClose}>
      <div className="form">
        <div>{body}</div>
        <div className="row end">
          <Button onClick={onClose} kind="ghost">
            Cancel
          </Button>
          <Button kind={danger ? 'danger' : 'primary'} onClick={onConfirm}>
            {confirm}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/* ───────────── Formatting ───────────── */

export const num = (n: number | null | undefined) => (n ?? 0).toLocaleString('en-IN');
export const dateTime = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
export const date = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
/** Value for <input type="datetime-local"> in the viewer's own time zone. */
export const toLocalInput = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
export const fromLocalInput = (v: string) => new Date(v).toISOString();

export function Person({ user }: { user?: { name: string; username: string } | null }) {
  if (!user) return <span className="muted">—</span>;
  return (
    <span>
      {user.name} <span className="muted">@{user.username}</span>
    </span>
  );
}

/* ───────────── Chart: one measure over time ───────────── */

/**
 * A single-series column chart. One measure, one colour, a baseline, and the
 * exact value on hover or keyboard focus. Two measures get two charts, never
 * a second axis. The same numbers are always available as a table beside it.
 */
export function DayChart({ data, label, height = 120 }: { data: { day: string; value: number }[]; label: string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((n, d) => n + d.value, 0);
  if (data.length === 0) return <p className="empty">No data for this period.</p>;
  const shown = hover !== null ? data[hover] : undefined;
  return (
    <figure className="chart">
      <figcaption>
        <span className="chart-title">{label}</span>
        <span className="chart-readout">{shown ? `${date(shown.day)}: ${num(shown.value)}` : `${num(total)} total · peak ${num(Math.max(0, ...data.map((d) => d.value)))}`}</span>
      </figcaption>
      <div className="chart-plot" style={{ height }} role="img" aria-label={`${label}: ${num(total)} in total over ${data.length} days`} onMouseLeave={() => setHover(null)}>
        {data.map((d, i) => (
          <div key={d.day} className="chart-col" tabIndex={0} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} aria-label={`${date(d.day)}: ${num(d.value)}`}>
            <div className={`chart-bar${hover === i ? ' is-hover' : ''}`} style={{ height: `${d.value === 0 ? 0 : Math.max(2, (d.value / max) * 100)}%` }} />
          </div>
        ))}
      </div>
      <div className="chart-axis">
        <span>{date(data[0]!.day)}</span>
        <span>{date(data[data.length - 1]!.day)}</span>
      </div>
    </figure>
  );
}
