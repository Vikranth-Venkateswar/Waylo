/**
 * Small HTML bar charts (no charting library): horizontal bar lists, a meter
 * and weekday columns. Marks follow the dataviz specs: bars at most 24px thick,
 * 4px rounded data end, one hue for a single series, value labels in text ink,
 * hover/focus tooltips, and the numbers always readable as text.
 */
import type { ReactNode } from 'react';
import { cx } from './ui';

export interface BarRow {
  key: string;
  label: ReactNode;
  /** Bar length as 0..1 of the track. Null draws an empty track. */
  fraction: number | null;
  display: ReactNode;
  hint?: ReactNode;
}

export function BarList({ rows, color = 's1', ariaLabel }: { rows: BarRow[]; color?: 's1' | 's2' | 's3'; ariaLabel: string }) {
  return (
    <ul className="grid gap-3.5" aria-label={ariaLabel}>
      {rows.map((r) => (
        <li key={r.key} className="grid gap-1.5">
          <div className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate font-medium text-ink">{r.label}</span>
            <span className="shrink-0 font-semibold text-ink tabular">{r.display}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
            <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(1, r.fraction ?? 0)) * 100}%`, background: color === 's1' ? 'var(--grad)' : `var(--${color})`, minWidth: r.fraction ? 4 : 0 }} />
          </div>
          {r.hint && <div className="text-xs text-ink-3">{r.hint}</div>}
        </li>
      ))}
    </ul>
  );
}

export function Meter({ fraction, label, className }: { fraction: number | null; label: string; className?: string }) {
  const v = Math.max(0, Math.min(1, fraction ?? 0));
  return (
    <div className={cx('h-2 overflow-hidden rounded-full bg-surface-2', className)} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)}>
      <div className="h-full rounded-full bg-grad" style={{ width: `${v * 100}%`, minWidth: v ? 4 : 0 }} />
    </div>
  );
}

/** Vertical columns with a value on each cap (few columns, so every value fits). */
export function Columns({ data, height = 160, ariaLabel }: { data: { key: string; label: string; long: string; value: number; display: string }[]; height?: number; ariaLabel: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div role="list" aria-label={ariaLabel} className="grid items-end gap-2" style={{ gridTemplateColumns: `repeat(${data.length}, minmax(0, 1fr))` }}>
      {data.map((d) => (
        <div key={d.key} role="listitem" tabIndex={0} aria-label={`${d.long}: ${d.display}`} className="group relative grid justify-items-center gap-1.5 rounded-md outline-offset-2">
          <span className="text-xs font-semibold text-ink tabular">{d.display}</span>
          <div className="flex w-full items-end justify-center border-b border-line" style={{ height }}>
            <div className="w-full max-w-7 rounded-t-[6px] bg-[linear-gradient(180deg,#6a5cff,#2f7bff)] transition-opacity group-hover:opacity-80" style={{ height: `${(d.value / max) * 100}%`, minHeight: d.value ? 3 : 0 }} />
          </div>
          <span className="text-xs text-ink-3">{d.label}</span>
          <span className="pointer-events-none absolute -top-8 z-10 hidden rounded-lg border border-line bg-elevated px-2 py-1 text-xs whitespace-nowrap shadow-pop group-hover:block group-focus-visible:block">
            {d.long}: <strong>{d.display}</strong>
          </span>
        </div>
      ))}
    </div>
  );
}

/** One stacked bar for a status mix, with a legend listing every count. */
export function StackBar({ parts, ariaLabel }: { parts: { key: string; label: string; value: number; color: string }[]; ariaLabel: string }) {
  const total = parts.reduce((n, p) => n + p.value, 0);
  return (
    <div className="grid gap-3">
      <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded-[4px] bg-surface-2" role="img" aria-label={`${ariaLabel}: ${parts.map((p) => `${p.label} ${p.value}`).join(', ')}`}>
        {total > 0 &&
          parts
            .filter((p) => p.value > 0)
            .map((p) => <div key={p.key} title={`${p.label}: ${p.value}`} style={{ flexGrow: p.value, background: p.color }} />)}
      </div>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[13px] sm:grid-cols-3">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-ink-2">
              <span className="size-2.5 rounded-sm" style={{ background: p.color }} aria-hidden />
              {p.label}
            </span>
            <span className="font-semibold text-ink tabular">{p.value.toLocaleString('en-IN')}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
