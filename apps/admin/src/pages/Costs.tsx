import { useQuery } from '@tanstack/react-query';
import { get } from '../api';
import { Badge, Card, num, PageHeader, QueryState, Stat, Table } from '../ui';

interface CostLine {
  label: string;
  basis: 'actual' | 'estimate';
  monthToDateUsd: number;
  projectedUsd: number;
  detail: string;
}

interface Costs {
  month: string;
  monthElapsed: number;
  budgetUsd: number;
  lines: CostLine[];
  monthToDateUsd: number;
  projectedUsd: number;
  usedPct: number;
  projectedPct: number;
  thresholdsReached: number[];
  storage: { host: 'r2' | 'bunny'; type: 'image' | 'video'; count: number; bytes: number }[];
  bunny: {
    enabled: boolean;
    billingConnected: boolean;
    thisMonthChargesUsd: number | null;
    balanceUsd: number | null;
    trafficBytesThisMonth: number | null;
    storageBytes: number | null;
    videoCount: number | null;
    viewsThisMonth: number | null;
    errors: string[];
  };
  alerts: { thresholds: number[]; highestSentThisMonth: number | null };
}

/** Rough conversion for reading convenience only; providers bill in US dollars. */
const INR_PER_USD = 85;
const usd = (n: number) => `$${n.toFixed(2)}`;
const inr = (n: number) => `≈ ₹${Math.round(n * INR_PER_USD).toLocaleString('en-IN')}`;
const size = (bytes: number | null | undefined) => {
  if (bytes == null) return '—';
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
  return `${(bytes / 1e6).toFixed(1)} MB`;
};
const HOST: Record<string, string> = { r2: 'Cloudflare R2', bunny: 'Bunny Stream' };

function BudgetMeter({ used, projected }: { used: number; projected: number }) {
  const clamp = (n: number) => Math.min(100, Math.max(0, n));
  const tone = used >= 90 ? 'var(--bad)' : used >= 75 ? 'var(--warn)' : 'var(--good)';
  return (
    <div className="meter" role="img" aria-label={`${used.toFixed(0)}% of budget used, ${projected.toFixed(0)}% projected`}>
      <div className="meter-projected" style={{ width: `${clamp(projected)}%` }} />
      <div className="meter-used" style={{ width: `${clamp(used)}%`, background: tone }} />
      {[50, 75, 90].map((t) => (
        <span key={t} className="meter-tick" style={{ left: `${t}%` }} />
      ))}
    </div>
  );
}

export function CostsPage() {
  const q = useQuery({ queryKey: ['/admin/costs'], queryFn: () => get<Costs>('/admin/costs'), refetchInterval: 5 * 60_000 });
  const c = q.data;
  const estimateOnly = c ? c.lines.every((l) => l.basis === 'estimate') : false;

  return (
    <>
      <PageHeader title="Costs" hint="Media hosting (photos and videos) this month against the budget. Amounts are in US dollars, as the providers bill; rupees are approximate." />
      <QueryState q={q} />
      {c && (
        <>
          <div className="stats">
            <Stat label={`Spent so far (${c.month})`} value={usd(c.monthToDateUsd)} sub={`${inr(c.monthToDateUsd)} · ${Math.round(c.monthElapsed * 100)}% of the month gone`} />
            <Stat label="Projected for the month" value={usd(c.projectedUsd)} sub={inr(c.projectedUsd)} />
            <Stat label="Monthly budget" value={c.budgetUsd > 0 ? usd(c.budgetUsd) : 'Not set'} sub={c.budgetUsd > 0 ? `${c.usedPct.toFixed(0)}% used · ${c.projectedPct.toFixed(0)}% projected` : 'Set COSTS_MONTHLY_BUDGET_USD on the server'} />
            <Stat label="Bunny views this month" value={c.bunny.viewsThisMonth == null ? '—' : num(c.bunny.viewsThisMonth)} sub={c.bunny.enabled ? 'from Bunny' : 'Bunny Stream is off'} />
          </div>

          {c.budgetUsd > 0 && (
            <Card title="Budget" actions={<Badge value={c.usedPct >= 100 ? 'over budget' : c.usedPct >= 75 ? 'watch' : 'on track'} tone={c.usedPct >= 100 ? 'bad' : c.usedPct >= 75 ? 'warn' : 'good'} />}>
              <BudgetMeter used={c.usedPct} projected={c.projectedPct} />
              <p className="muted" style={{ marginTop: 10 }}>
                Solid bar: spent so far. Light bar: projected by month end. Administrators get a notification at 50, 75, 90 and 100% of the budget, once each per month
                {c.alerts.highestSentThisMonth ? ` (this month: ${c.alerts.highestSentThisMonth}% sent)` : ' (none sent this month)'}.
              </p>
            </Card>
          )}

          <Card title="Where the money goes">
            {estimateOnly && c.bunny.enabled && (
              <p className="muted" style={{ marginBottom: 10 }}>
                These are estimates. Add a read-only Bunny key (<code>BUNNY_BILLING_API_KEY</code>) on the server to show Bunny's actual bill, including video delivery.
              </p>
            )}
            <Table
              rows={c.lines}
              rowKey={(l) => l.label}
              columns={[
                { head: 'Service', cell: (l) => <strong>{l.label}</strong>, width: '180px' },
                { head: 'Source', cell: (l) => <Badge value={l.basis === 'actual' ? "provider's bill" : 'estimate'} tone={l.basis === 'actual' ? 'good' : 'neutral'} />, width: '140px' },
                { head: 'So far', cell: (l) => usd(l.monthToDateUsd), align: 'right', width: '90px' },
                { head: 'Projected', cell: (l) => usd(l.projectedUsd), align: 'right', width: '100px' },
                { head: 'How it is worked out', cell: (l) => <span className="muted">{l.detail}</span> },
              ]}
            />
          </Card>

          <div className="grid cols-2">
            <Card title="Stored files (our records)">
              <Table
                rows={c.storage}
                rowKey={(r) => `${r.host}-${r.type}`}
                empty="No stored media yet."
                columns={[
                  { head: 'Where', cell: (r) => HOST[r.host] },
                  { head: 'Kind', cell: (r) => (r.type === 'video' ? 'Videos' : 'Photos') },
                  { head: 'Files', cell: (r) => num(r.count), align: 'right' },
                  { head: 'Size', cell: (r) => size(r.bytes), align: 'right' },
                ]}
              />
              <p className="muted" style={{ marginTop: 8 }}>Main file sizes; photo thumbnails add roughly a third on R2.</p>
            </Card>
            <Card title="Bunny Stream" actions={<Badge value={c.bunny.enabled ? 'on' : 'off'} tone={c.bunny.enabled ? 'good' : 'neutral'} />}>
              <dl className="kv">
                <dt>Bill connected</dt>
                <dd>{c.bunny.billingConnected ? <Badge value="yes" tone="good" /> : <Badge value="no: estimates only" tone="neutral" />}</dd>
                <dt>Charges this month</dt>
                <dd>{c.bunny.thisMonthChargesUsd == null ? '—' : `${usd(c.bunny.thisMonthChargesUsd)} (${inr(c.bunny.thisMonthChargesUsd)})`}</dd>
                <dt>Account balance</dt>
                <dd>{c.bunny.balanceUsd == null ? '—' : usd(c.bunny.balanceUsd)}</dd>
                <dt>Video delivered this month</dt>
                <dd>{size(c.bunny.trafficBytesThisMonth)}</dd>
                <dt>Video stored</dt>
                <dd>{size(c.bunny.storageBytes)}{c.bunny.videoCount != null ? ` · ${num(c.bunny.videoCount)} videos` : ''}</dd>
              </dl>
              {c.bunny.errors.length > 0 && (
                <p className="muted" style={{ marginTop: 8 }}>
                  <Badge value="Bunny did not answer" tone="warn" /> {c.bunny.errors.join(' · ')}
                </p>
              )}
            </Card>
          </div>
        </>
      )}
    </>
  );
}
