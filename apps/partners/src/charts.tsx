/**
 * Time-series charts (Recharts). Only imported through React.lazy so the
 * charting library stays out of the first page load.
 *
 * Follows the dataviz method: one y-axis per chart (different measures go in
 * separate charts), 2px lines, ~10% area wash, hairline solid grid, bars at most
 * 24px with a 4px rounded data end, crosshair + tooltip on hover, a legend for
 * two or more series. Colours come from the validated series tokens in styles.css
 * (--s1 brand blue, --s2 orange, --s3 aqua), resolved per theme.
 */
import { useEffect, useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { dayShort, inr, inrShort, num } from './format';
import { useTheme } from './theme';

export interface SeriesDef {
  key: string;
  name: string;
  color: 's1' | 's2' | 's3';
}

type Row = Record<string, number | string>;

function readVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
}

/** Theme colours as plain hex for SVG attributes, re-read when the theme flips. */
function useColors() {
  const { resolved } = useTheme();
  const [c, setC] = useState(() => ({ s1: readVar('s1'), s2: readVar('s2'), s3: readVar('s3'), grid: readVar('grid'), axis: readVar('axis'), surface: readVar('surface') }));
  useEffect(() => {
    setC({ s1: readVar('s1'), s2: readVar('s2'), s3: readVar('s3'), grid: readVar('grid'), axis: readVar('axis'), surface: readVar('surface') });
  }, [resolved]);
  return c;
}

function longDate(date: string, bucket: 'day' | 'week' | 'month'): string {
  if (bucket === 'week') return `Week of ${dayShort(date)}`;
  if (bucket === 'month') return dayShort(date, 'month');
  const d = new Date(`${date}T00:00:00Z`);
  return d.toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

interface TipItem {
  dataKey?: unknown;
  value?: unknown;
  color?: string;
  name?: unknown;
}

function Tip({ active, payload, label, bucket, money, colors }: { active?: boolean; payload?: readonly TipItem[]; label?: unknown; bucket: 'day' | 'week' | 'month'; money: boolean; colors: Record<string, string> }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-44 rounded-lg border border-line bg-elevated px-3 py-2.5 text-[12.5px] shadow-pop">
      <div className="mb-1.5 font-medium text-ink">{longDate(String(label), bucket)}</div>
      <div className="grid gap-1">
        {payload.map((p) => (
          <div key={String(p.dataKey)} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-2 text-ink-2">
              <span className="size-2 rounded-full" style={{ background: p.color ?? colors.s1 }} aria-hidden />
              {String(p.name)}
            </span>
            <span className="font-semibold text-ink tabular">{money ? inr(Number(p.value)) : num(Number(p.value))}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Legend({ series }: { series: SeriesDef[] }) {
  if (series.length < 2) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-ink-2">
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-2">
          <span className="h-0.5 w-3.5 rounded-full" style={{ background: `var(--${s.color})` }} aria-hidden />
          {s.name}
        </li>
      ))}
    </ul>
  );
}

const tickProps = { fontSize: 11.5 };

/** Area chart over time; money or counts on a single y-axis. */
export function TrendChart({ data, series, bucket, money = true, height = 260, label }: { data: Row[]; series: SeriesDef[]; bucket: 'day' | 'week' | 'month'; money?: boolean; height?: number; label: string }) {
  const c = useColors();
  return (
    <div className="grid gap-3">
      <Legend series={series} />
      <div role="img" aria-label={label} style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <defs>
              {series.map((s) => (
                <linearGradient key={s.key} id={`fill-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={c[s.color]} stopOpacity={0.16} />
                  <stop offset="100%" stopColor={c[s.color]} stopOpacity={0.02} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid vertical={false} stroke={c.grid} />
            <XAxis dataKey="date" tickFormatter={(d: string) => dayShort(d, bucket)} tickLine={false} axisLine={{ stroke: c.axis }} minTickGap={24} tick={tickProps} />
            <YAxis tickFormatter={(v: number) => (money ? inrShort(v) : num(v))} tickLine={false} axisLine={false} width={money ? 56 : 36} allowDecimals={false} tick={tickProps} />
            <Tooltip cursor={{ stroke: c.axis, strokeWidth: 1 }} content={(p) => <Tip active={p.active} payload={p.payload as readonly TipItem[]} label={p.label} bucket={bucket} money={money} colors={c} />} />
            {series.map((s) => (
              <Area key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={c[s.color]} strokeWidth={2} fill={`url(#fill-${s.key})`} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: c.surface, fill: c[s.color] }} isAnimationActive={false} />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/** Columns over time for one count series. */
export function ColumnChart({ data, dataKey, name, color = 's1', bucket, height = 200, label, money = false }: { data: Row[]; dataKey: string; name: string; color?: 's1' | 's2' | 's3'; bucket: 'day' | 'week' | 'month'; height?: number; label: string; money?: boolean }) {
  const c = useColors();
  return (
    <div role="img" aria-label={label} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="20%">
          <CartesianGrid vertical={false} stroke={c.grid} />
          <XAxis dataKey="date" tickFormatter={(d: string) => dayShort(d, bucket)} tickLine={false} axisLine={{ stroke: c.axis }} minTickGap={24} tick={tickProps} />
          <YAxis tickFormatter={(v: number) => (money ? inrShort(v) : num(v))} tickLine={false} axisLine={false} width={money ? 56 : 32} allowDecimals={false} tick={tickProps} />
          <Tooltip cursor={{ fill: c.grid, opacity: 0.6 }} content={(p) => <Tip active={p.active} payload={p.payload as readonly TipItem[]} label={p.label} bucket={bucket} money={money} colors={c} />} />
          <Bar dataKey={dataKey} name={name} fill={c[color]} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** A tiny trend line with no axes, for KPI cards. */
export function Sparkline({ data, dataKey, height = 64, label }: { data: Row[]; dataKey: string; height?: number; label: string }) {
  const c = useColors();
  return (
    <div role="img" aria-label={label} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 4, right: 2, bottom: 2, left: 2 }}>
          <defs>
            <linearGradient id={`spark-${dataKey}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={c.s1} stopOpacity={0.2} />
              <stop offset="100%" stopColor={c.s1} stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area type="monotone" dataKey={dataKey} stroke={c.s1} strokeWidth={2} fill={`url(#spark-${dataKey})`} dot={false} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
