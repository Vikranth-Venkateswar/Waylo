import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowDownRight, ArrowLeft, ArrowUpRight, Check, CircleAlert, CircleCheck, Copy, Info, type LucideIcon, Minus, RotateCw, Search, TriangleAlert, X } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, get, type Page } from './api';
import { pct } from './format';

export const APP_NAME = (import.meta.env.VITE_APP_NAME ?? '').trim() || 'Waylo';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/* ───────────── Data helpers ───────────── */

type Params = Record<string, string | number | boolean | undefined | null>;

/** A cursor-paginated list with a "Load more" button. */
export function useList<T>(path: string, params: Params = {}, limit = 20, enabled = true) {
  const q = useInfiniteQuery({
    queryKey: [path, params, limit],
    queryFn: ({ pageParam }) => get<Page<T>>(path, { ...params, limit, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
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

/** Closes a popover on outside click or Escape. */
export function useDismiss(open: boolean, onClose: () => void, ...refs: RefObject<HTMLElement | null>[]) {
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (refs.some((r) => r.current?.contains(e.target as Node))) return;
      onClose();
    };
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open, onClose]);
}

/* ───────────── Toasts ───────────── */

type ToastKind = 'ok' | 'error' | 'info';
type ToastFn = (message: string, kind: ToastKind) => void;
let pushToast: ToastFn = () => undefined;
export const useToast = (): ToastFn => (m, k) => pushToast(m, k);
export const toast: ToastFn = (m, k) => pushToast(m, k);

const TOAST_ICON: Record<ToastKind, LucideIcon> = { ok: CircleCheck, error: CircleAlert, info: Info };

export function Toasts() {
  const [items, setItems] = useState<{ id: number; message: string; kind: ToastKind }[]>([]);
  useEffect(() => {
    let n = 0;
    pushToast = (message, kind) => {
      const id = ++n;
      setItems((list) => [...list.slice(-3), { id, message, kind }]);
      setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), kind === 'error' ? 8000 : 4000);
    };
    return () => {
      pushToast = () => undefined;
    };
  }, []);
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-[60] grid w-[min(400px,calc(100vw-32px))] gap-2" role="status" aria-live="polite">
      {items.map((t) => {
        const Icon = TOAST_ICON[t.kind];
        return (
          <div key={t.id} className="anim-in pointer-events-auto flex items-start gap-3 rounded-2xl border border-line bg-elevated p-3.5 pr-2 text-[13.5px] font-medium shadow-pop">
            <Icon aria-hidden className={cx('mt-px size-[18px] shrink-0', t.kind === 'ok' ? 'text-good' : t.kind === 'error' ? 'text-bad' : 'text-accent')} />
            <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">{t.message}</p>
            <button type="button" className="tap-40 -my-1 grid size-7 shrink-0 place-items-center rounded-lg text-ink-3 hover:bg-surface-2 hover:text-ink" aria-label="Dismiss" onClick={() => setItems((l) => l.filter((x) => x.id !== t.id))}>
              <X className="size-4" aria-hidden />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/* ───────────── Layout pieces ───────────── */

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="inline-flex w-fit items-center gap-1.5 text-[13px] font-medium text-ink-3 no-underline hover:text-accent">
      <ArrowLeft className="size-3.5" aria-hidden />
      {children}
    </Link>
  );
}

export function PageHeader({ title, hint, children, back, eyebrow }: { title: ReactNode; hint?: ReactNode; children?: ReactNode; back?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="grid min-w-0 gap-1.5">
        {back}
        {eyebrow && <div className="text-gradient w-fit text-xs font-bold tracking-[0.12em] uppercase">{eyebrow}</div>}
        <h1 className="text-[26px] leading-[1.15] font-extrabold [overflow-wrap:anywhere] sm:text-[32px]">{title}</h1>
        {hint && <div className="max-w-[72ch] text-[14.5px] text-ink-2">{hint}</div>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function Card({ title, description, children, actions, className, bodyClass, id }: { title?: ReactNode; description?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string; bodyClass?: string; id?: string }) {
  return (
    <section className={cx('card', className)} id={id}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5 sm:px-6">
          <div className="grid min-w-0 gap-1">
            {title && <h2 className="text-[16.5px] leading-snug font-bold">{title}</h2>}
            {description && <p className="text-[13px] text-ink-3">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={bodyClass ?? 'p-5 sm:p-6'}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, sub, tone, icon: Icon }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'warn' | 'good'; icon?: LucideIcon }) {
  return (
    <div className={cx('card h-full p-5', tone === 'warn' && '!border-[color-mix(in_srgb,var(--warn-dot)_45%,var(--line))]')}>
      <div className="flex items-center justify-between gap-2">
        <div className="text-[13px] font-medium text-ink-2">{label}</div>
        {Icon && <Icon className={cx('size-4', tone === 'warn' ? 'text-warn' : 'text-ink-3')} aria-hidden />}
      </div>
      <div className="figure mt-2 text-[28px] leading-none [overflow-wrap:anywhere]">{value}</div>
      {sub && <div className="mt-1 text-xs text-ink-3">{sub}</div>}
    </div>
  );
}

/** A % change chip. Up is good unless `invert` (e.g. cancellation rate). */
export function Delta({ value, invert, label = 'vs previous period' }: { value: number | null; invert?: boolean; label?: string }) {
  if (value === null) return <span className="text-xs text-ink-3">No earlier data to compare</span>;
  const flat = Math.abs(value) < 0.0005;
  const up = value > 0;
  const good = flat ? null : up !== Boolean(invert);
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 text-xs">
      <span className={cx('inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-semibold tabular', good === null ? 'bg-surface-2 text-ink-2' : good ? 'bg-good-soft text-good' : 'bg-bad-soft text-bad')}>
        <Icon className="size-3.5" aria-hidden />
        <span className="sr-only">{flat ? 'No change' : up ? 'Up' : 'Down'}</span>
        {pct(Math.abs(value))}
      </span>
      <span className="text-ink-3">{label}</span>
    </span>
  );
}

export function KpiTile({ label, value, delta, invert, sub, icon: Icon, loading, to }: { label: string; value: ReactNode; delta?: number | null; invert?: boolean; sub?: ReactNode; icon?: LucideIcon; loading?: boolean; to?: string }) {
  const body = (
    <div className={cx('card relative h-full overflow-hidden p-4 sm:p-5', to && 'card-hover group-hover:!border-[color-mix(in_srgb,var(--brand)_35%,var(--line))]')}>
      <div className="flex items-start justify-between gap-2">
        <div className="pt-0.5 text-[12.5px] font-semibold text-ink-2 sm:text-[13px]">{label}</div>
        {Icon && (
          <span className="grad-tile hidden size-10 rounded-xl sm:grid">
            <Icon className="size-[18px]" aria-hidden />
          </span>
        )}
      </div>
      {loading ? (
        <>
          <div className="skeleton mt-3 h-8 w-28" />
          <div className="skeleton mt-3 h-4 w-36" />
        </>
      ) : (
        <>
          <div className="figure mt-2 text-[24px] leading-[1.1] [overflow-wrap:anywhere] sm:mt-3 sm:text-[30px]">{value}</div>
          <div className="mt-2.5 min-h-5">{delta !== undefined ? <Delta value={delta} invert={invert} /> : sub && <span className="text-xs text-ink-3">{sub}</span>}</div>
        </>
      )}
    </div>
  );
  return to ? (
    <Link to={to} className="group block rounded-card text-inherit no-underline">
      {body}
    </Link>
  ) : (
    body
  );
}

const TONES: Record<string, string> = {
  confirmed: 'info', completed: 'good', delivered: 'good', published: 'good', live: 'good', available: 'good',
  pendingPayment: 'warn', placed: 'warn', shipped: 'violet', pending: 'warn', draft: 'neutral', hidden: 'bad',
  cancelled: 'neutral', expired: 'neutral', paidOut: 'neutral',
};
const WORDS: Record<string, string> = { pendingPayment: 'Awaiting payment', paidOut: 'Paid out' };
const PILL: Record<string, string> = {
  good: 'bg-good-soft text-good',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
  info: 'bg-brand-soft text-accent',
  violet: 'bg-[color-mix(in_srgb,#8b6cff_14%,transparent)] text-[color-mix(in_srgb,#7c5cff_85%,var(--ink))]',
  neutral: 'bg-surface-2 text-ink-2',
};
const DOT: Record<string, string> = { good: 'bg-good', warn: 'bg-warn-dot', bad: 'bg-bad', info: 'bg-brand', violet: 'bg-[#8b6cff]', neutral: 'bg-ink-3' };

export const statusWord = (value: string) => WORDS[value] ?? value.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase()).replace(/ ([A-Z])/g, (_, c: string) => ` ${c.toLowerCase()}`);

/** A status pill: the word carries the meaning, the colour only reinforces it. */
export function Badge({ value, tone, label, title }: { value: string; tone?: string; label?: string; title?: string }) {
  const t = tone ?? TONES[value] ?? 'neutral';
  return (
    <span title={title} className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs leading-none font-semibold whitespace-nowrap', PILL[t])}>
      <span className={cx('size-1.5 rounded-full', DOT[t])} aria-hidden />
      {label ?? statusWord(value)}
    </span>
  );
}

type Kind = 'default' | 'primary' | 'danger' | 'solid-danger' | 'ghost';
export function Button({
  children,
  onClick,
  kind = 'default',
  disabled,
  type = 'button',
  title,
  small,
  icon: Icon,
  className,
  ...rest
}: {
  children?: ReactNode;
  onClick?: () => void;
  kind?: Kind;
  disabled?: boolean;
  type?: 'button' | 'submit';
  title?: string;
  small?: boolean;
  icon?: LucideIcon;
  className?: string;
  'aria-label'?: string;
  'aria-expanded'?: boolean;
  'aria-haspopup'?: 'menu' | 'dialog' | 'true';
  'aria-controls'?: string;
}) {
  return (
    <button type={type} className={cx('btn', kind !== 'default' && `btn-${kind}`, small && 'btn-sm', className)} onClick={onClick} disabled={disabled} title={title} {...rest}>
      {Icon && <Icon className={small ? 'size-3.5' : 'size-4'} aria-hidden />}
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cx('inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent', className)} aria-hidden />;
}

/* ───────────── Loading, empty and error states ───────────── */

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('skeleton', className)} aria-hidden />;
}

export function SkeletonRows({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cx('grid gap-2', className)} aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="card flex items-center gap-4 p-4">
          <Skeleton className="size-11 shrink-0 rounded-xl" />
          <div className="grid flex-1 gap-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
          <Skeleton className="hidden h-4 w-16 sm:block" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ icon: Icon = Info, title, body, action, compact }: { icon?: LucideIcon; title: ReactNode; body?: ReactNode; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={cx('grid justify-items-center gap-2 text-center', compact ? 'px-4 py-7' : 'px-6 py-14')}>
      <span className="relative mb-1">
        <span className={cx('absolute inset-0 rounded-2xl bg-grad opacity-25 blur-xl', compact && 'hidden')} aria-hidden />
        <span className={cx('grad-tile relative', compact ? 'size-12 rounded-2xl' : 'size-16 rounded-[22px]')}>
          <Icon className={compact ? 'size-5' : 'size-7'} aria-hidden />
        </span>
      </span>
      <div className={cx('mt-1 font-display font-bold text-ink', compact ? 'text-[15.5px]' : 'text-[19px]')}>{title}</div>
      {body && <div className="max-w-[52ch] text-[13.5px] text-ink-2">{body}</div>}
      {action && <div className="mt-3 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function ErrorBox({ children, onRetry, title }: { children: ReactNode; onRetry?: () => void; title?: ReactNode }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-[color-mix(in_srgb,var(--bad)_28%,transparent)] bg-bad-soft px-4 py-3.5 text-[13.5px] text-ink">
      <span className="grid size-9 shrink-0 place-items-center self-start rounded-xl bg-surface text-bad shadow-[var(--shadow-sm)]">
        <CircleAlert className="size-[18px]" aria-hidden />
      </span>
      <div className="grid min-w-0 flex-1 gap-0.5 [overflow-wrap:anywhere]">
        {title && <div className="font-semibold text-ink">{title}</div>}
        <div className={title ? 'text-ink-2' : undefined}>{children}</div>
      </div>
      {onRetry && (
        <Button small onClick={onRetry} icon={RotateCw}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function Callout({ tone = 'info', icon, title, children, className }: { tone?: 'info' | 'warn' | 'bad' | 'good'; icon?: LucideIcon; title?: ReactNode; children?: ReactNode; className?: string }) {
  const Icon = icon ?? (tone === 'warn' || tone === 'bad' ? TriangleAlert : tone === 'good' ? CircleCheck : Info);
  const box = {
    info: 'border-[color-mix(in_srgb,var(--brand)_25%,transparent)] bg-brand-soft',
    warn: 'border-[color-mix(in_srgb,var(--warn-dot)_35%,transparent)] bg-warn-soft',
    bad: 'border-[color-mix(in_srgb,var(--bad)_35%,transparent)] bg-bad-soft',
    good: 'border-[color-mix(in_srgb,var(--good)_30%,transparent)] bg-good-soft',
  }[tone];
  const ic = { info: 'text-accent', warn: 'text-warn', bad: 'text-bad', good: 'text-good' }[tone];
  return (
    <div className={cx('flex items-start gap-3 rounded-2xl border px-4 py-3.5 text-[13.5px] text-ink-2', box, className)}>
      <Icon className={cx('mt-0.5 size-4 shrink-0', ic)} aria-hidden />
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere] [&_strong]:text-ink">
        {title && <div className="font-semibold text-ink">{title}</div>}
        {children}
      </div>
    </div>
  );
}

/** Loading, error and "load more" states shared by every list. */
export function ListState({ q, emptyText, empty, count, skeleton }: { q: { isLoading: boolean; error: unknown; hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown; refetch?: () => unknown }; emptyText?: ReactNode; empty?: ReactNode; count: number; skeleton?: ReactNode }) {
  if (q.isLoading) return <>{skeleton ?? <SkeletonRows />}</>;
  if (q.error) return <ErrorBox title="We couldn't load this list" onRetry={q.refetch ? () => void q.refetch?.() : undefined}>{errorText(q.error, 'Could not load this list.')}</ErrorBox>;
  if (count === 0) return <div className="card">{empty ?? <EmptyState title={emptyText ?? 'Nothing here yet.'} />}</div>;
  if (!q.hasNextPage) return null;
  return (
    <div className="flex justify-center p-3">
      <Button onClick={() => void q.fetchNextPage()} disabled={q.isFetchingNextPage}>
        {q.isFetchingNextPage ? 'Loading…' : 'Load more'}
      </Button>
    </div>
  );
}

export function QueryState({ q, skeleton }: { q: { isLoading: boolean; error: unknown; refetch?: () => unknown }; skeleton?: ReactNode }) {
  if (q.isLoading) return <>{skeleton ?? <SkeletonRows rows={3} />}</>;
  if (q.error) return <ErrorBox title="We couldn't load this" onRetry={q.refetch ? () => void q.refetch?.() : undefined}>{errorText(q.error, 'Could not load.')}</ErrorBox>;
  return null;
}

/* ───────────── Media and inputs ───────────── */

const THUMB = { sm: 'size-10 rounded-lg', md: 'size-12 rounded-xl', lg: 'h-28 w-36 rounded-xl' } as const;
export function Thumb({ src, alt = '', size = 'md', className }: { src?: string | null; alt?: string; size?: keyof typeof THUMB; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return <div className={cx('shrink-0 bg-[linear-gradient(135deg,var(--surface-2),var(--surface-3))]', THUMB[size], className)} aria-hidden="true" />;
  return <img className={cx('block shrink-0 bg-surface-2 object-cover', THUMB[size], className)} src={src} alt={alt} loading="lazy" onError={() => setBroken(true)} />;
}

/** A photo that fills its box, with a quiet placeholder when missing or broken. */
export function Cover({ src, alt = '', className }: { src?: string | null; alt?: string; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return <div className={cx('bg-[linear-gradient(135deg,var(--surface-2),var(--surface-3))]', className)} aria-hidden="true" />;
  return <img className={cx('block object-cover', className)} src={src} alt={alt} loading="lazy" onError={() => setBroken(true)} />;
}

export function SearchBox({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  return (
    <div className={cx('relative w-full sm:w-72', className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
      <input type="search" className="!pl-10" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} maxLength={60} />
    </div>
  );
}

/** Segmented control (role=tablist so screen readers announce the choice). */
export function Tabs<T extends string>({ value, onChange, tabs, label, className }: { value: T; onChange: (v: T) => void; tabs: [T, ReactNode][]; label: string; className?: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const n = tabs.length;
    const to = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : -1;
    if (to < 0) return;
    e.preventDefault();
    refs.current[to]?.focus();
    onChange(tabs[to]![0]);
  };
  return (
    <div className={cx('inline-flex max-w-full flex-wrap gap-1 rounded-xl border border-line bg-surface-2 p-1', className)} role="tablist" aria-label={label}>
      {tabs.map(([v, text], i) => (
        <button
          key={v}
          ref={(el) => {
            refs.current[i] = el;
          }}
          role="tab"
          type="button"
          tabIndex={value === v ? 0 : -1}
          aria-selected={value === v}
          onKeyDown={(e) => onKey(e, i)}
          className={cx('inline-flex min-h-8 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1 text-[13px] font-semibold whitespace-nowrap transition-[background-color,color,box-shadow]', value === v ? 'bg-surface text-ink shadow-[0_1px_2px_rgba(11,21,48,0.08),0_4px_12px_-4px_rgba(11,21,48,0.12)] ring-1 ring-line' : 'text-ink-2 hover:bg-surface/60 hover:text-ink')}
          onClick={() => onChange(v)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/* ───────────── Forms ───────────── */

export function Field({ label, hint, children, error, className }: { label: string; hint?: ReactNode; children: ReactNode; error?: string | null; className?: string }) {
  return (
    <label className={cx('field', className)}>
      <span className="field-label">{label}</span>
      {children}
      {error ? (
        <span className="field-error" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className="field-hint">{hint}</span>
      ) : null}
    </label>
  );
}

export function Select<T extends string>({ value, onChange, options, label, className }: { value: T; onChange: (v: T) => void; options: (T | [T, string])[]; label: string; className?: string }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} className={className}>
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
    <div className="grid gap-2">
      <div className="flex gap-2">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} placeholder={value.length >= max ? `Up to ${max}` : placeholder} disabled={value.length >= max} maxLength={maxLen} aria-label={label} />
        <Button onClick={add} disabled={!draft.trim() || value.length >= max}>
          Add
        </Button>
      </div>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={label}>
          {value.map((v, i) => (
            <li key={v} className="inline-flex max-w-full items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--brand)_22%,transparent)] bg-brand-soft py-1 pr-1 pl-3 text-[13px] font-medium text-ink">
              <span className="[overflow-wrap:anywhere]">{v}</span>
              <button type="button" className="grid size-6 place-items-center rounded-full text-ink-3 hover:bg-bad-soft hover:text-bad max-md:size-8" aria-label={`Remove ${v}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>
                <X className="size-3" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(
      () => {
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      },
      () => toast('Could not copy. Select the text and copy it instead.', 'error'),
    );
  };
  return (
    <Button small onClick={copy} icon={done ? Check : Copy} aria-label={done ? 'Copied' : label}>
      {done ? 'Copied' : label}
    </Button>
  );
}

/* ───────────── Menus ───────────── */

export interface MenuItem {
  label: ReactNode;
  icon?: LucideIcon;
  onSelect: () => void;
  danger?: boolean;
  hint?: ReactNode;
}

/** A button that opens a keyboard-accessible menu (arrows, Home/End, Escape). */
export function Menu({ trigger, items, align = 'right', label, triggerClass }: { trigger: ReactNode; items: MenuItem[]; align?: 'left' | 'right'; label: string; triggerClass?: string }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();
  const close = () => setOpen(false);
  useDismiss(open, close, wrap);
  useEffect(() => {
    if (open) itemRefs.current[0]?.focus();
  }, [open]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const n = items.length;
    let to = -1;
    if (e.key === 'ArrowDown') to = (i + 1) % n;
    else if (e.key === 'ArrowUp') to = (i - 1 + n) % n;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = n - 1;
    else if (e.key === 'Escape' || e.key === 'Tab') {
      close();
      if (e.key === 'Escape') btn.current?.focus();
      return;
    }
    if (to >= 0) {
      e.preventDefault();
      itemRefs.current[to]?.focus();
    }
  };
  return (
    <div className="relative" ref={wrap}>
      <button
        ref={btn}
        type="button"
        className={triggerClass ?? 'btn'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={label}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {trigger}
      </button>
      {open && (
        <div id={id} role="menu" aria-label={label} className={cx('anim-in absolute top-full z-50 mt-2 grid min-w-60 gap-0.5 rounded-2xl border border-line bg-elevated p-1.5 shadow-pop', align === 'right' ? 'right-0' : 'left-0')}>
          {items.map((it, i) => (
            <button
              key={i}
              ref={(el) => {
                itemRefs.current[i] = el;
              }}
              role="menuitem"
              type="button"
              tabIndex={-1}
              onKeyDown={(e) => onKey(e, i)}
              onClick={() => {
                close();
                it.onSelect();
              }}
              className={cx('flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13.5px] hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:ring-2 focus-visible:ring-[var(--brand-ring)] focus-visible:outline-none', it.danger ? 'text-bad' : 'text-ink')}
            >
              {it.icon && <it.icon className={cx('mt-0.5 size-4 shrink-0', it.danger ? 'text-bad' : 'text-ink-3')} aria-hidden />}
              <span className="grid">
                <span className="font-medium">{it.label}</span>
                {it.hint && <span className="text-xs text-ink-3">{it.hint}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ───────────── Dialogs ───────────── */

function useDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return ref;
}

export function Modal({ title, onClose, children, wide, description }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; description?: ReactNode }) {
  const ref = useDialog();
  const titleId = useId();
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={wide ? 'modal modal-wide' : 'modal'}
      onClose={onClose}
      onCancel={onClose}
      onMouseDown={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="flex items-start justify-between gap-3 border-b border-line px-6 py-5">
        <div className="grid gap-1">
          <h2 id={titleId} className="text-lg leading-snug font-bold">
            {title}
          </h2>
          {description && <p className="text-[13px] text-ink-3">{description}</p>}
        </div>
        <button type="button" className="icon-btn -mt-1 -mr-2" onClick={onClose} aria-label="Close">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <div className="p-6">{children}</div>
    </dialog>
  );
}

/** A side panel on wide screens, full width on phones. */
export function Drawer({ title, onClose, children, actions }: { title: ReactNode; onClose: () => void; children: ReactNode; actions?: ReactNode }) {
  const ref = useDialog();
  const titleId = useId();
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className="drawer"
      onClose={onClose}
      onCancel={onClose}
      onMouseDown={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-surface/95 px-5 py-3.5 backdrop-blur">
        <h2 id={titleId} className="min-w-0 truncate text-lg font-bold">
          {title}
        </h2>
        <div className="flex items-center gap-1">
          {actions}
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X className="size-4" aria-hidden />
          </button>
        </div>
      </div>
      <div className="grid gap-4 p-5">{children}</div>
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
      <form onSubmit={submit} className="grid gap-4">
        {extra}
        <Field label={label} hint={hint ?? `At least 3 characters. ${reason.length}/300`}>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={300} autoFocus required minLength={3} />
        </Field>
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onClose} kind="ghost">
            Keep it
          </Button>
          <Button type="submit" kind={danger ? 'solid-danger' : 'primary'} disabled={!ok || busy}>
            {busy && <Spinner />}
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
      <div className="grid gap-5">
        <div className="text-[14px] text-ink-2 [&_strong]:text-ink">{body}</div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onClose} kind="ghost">
            Cancel
          </Button>
          <Button kind={danger ? 'solid-danger' : 'primary'} onClick={onConfirm} disabled={busy}>
            {busy && <Spinner />}
            {busy ? 'Working…' : confirm}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
