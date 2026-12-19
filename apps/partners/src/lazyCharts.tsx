import { type ComponentProps, lazy, Suspense } from 'react';

/** Chart components loaded on demand (recharts is a separate chunk). */
const TrendChartL = lazy(() => import('./charts').then((m) => ({ default: m.TrendChart })));
const ColumnChartL = lazy(() => import('./charts').then((m) => ({ default: m.ColumnChart })));
const SparklineL = lazy(() => import('./charts').then((m) => ({ default: m.Sparkline })));

type Charts = typeof import('./charts');

const Fallback = ({ height }: { height: number }) => <div className="skeleton w-full" style={{ height }} aria-hidden />;

export function TrendChart(p: ComponentProps<Charts['TrendChart']>) {
  return (
    <Suspense fallback={<Fallback height={p.height ?? 260} />}>
      <TrendChartL {...p} />
    </Suspense>
  );
}

export function ColumnChart(p: ComponentProps<Charts['ColumnChart']>) {
  return (
    <Suspense fallback={<Fallback height={p.height ?? 200} />}>
      <ColumnChartL {...p} />
    </Suspense>
  );
}

export function Sparkline(p: ComponentProps<Charts['Sparkline']>) {
  return (
    <Suspense fallback={<Fallback height={p.height ?? 64} />}>
      <SparklineL {...p} />
    </Suspense>
  );
}

export type { SeriesDef } from './charts';
