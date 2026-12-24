import { useInfiniteQuery } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowUpRight, Banknote, CircleCheck, Hourglass, Landmark, Wallet } from 'lucide-react';
import { useState } from 'react';
import { type AnalyticsRange, RANGES, useAnalytics } from '../analytics';
import { get } from '../api';
import { dateTime, inr } from '../format';
import { TrendChart } from '../lazyCharts';
import type { Earnings, LedgerEntry } from '../types';
import { APP_NAME, Badge, Button, Callout, Card, cx, EmptyState, ErrorBox, errorText, KpiTile, PageHeader, Skeleton, Tabs } from '../ui';

const TYPE_LABEL: Record<string, string> = {
  earning: 'Booking earning',
  release: 'Released to available',
  refundReversal: 'Refund: earning reversed',
  chargebackReversal: 'Chargeback: earning reversed',
  payoutHold: 'Payout requested',
  payoutRelease: 'Payout returned',
  payoutPaid: 'Paid out',
  adjustment: 'Adjustment',
};

function EntryRow({ e }: { e: LedgerEntry }) {
  const pendingUntil = e.bucket === 'pending' && e.availableAt ? e.availableAt : null;
  const neg = e.amountMinor < 0;
  return (
    <tr>
      <td className="min-w-64">
        <div className="flex items-start gap-3">
          <span className={cx('mt-0.5 grid size-8 shrink-0 place-items-center rounded-full', neg ? 'bg-bad-soft text-bad' : 'bg-good-soft text-good')}>
            {neg ? <ArrowUpRight className="size-4" aria-hidden /> : <ArrowDownLeft className="size-4" aria-hidden />}
          </span>
          <div className="grid min-w-0 gap-0.5">
            <span className="font-medium">{TYPE_LABEL[e.type] ?? e.type}</span>
            <span className="text-[13px] text-ink-2 [overflow-wrap:anywhere]">{e.description}</span>
            {e.grossMinor !== undefined && e.type === 'earning' && (
              <span className="text-xs text-ink-3">
                Guest paid {inr(e.grossMinor)}
                {e.commissionMinor ? ` · ${APP_NAME} commission ${inr(e.commissionMinor)}${e.commissionPercent !== undefined ? ` (${e.commissionPercent}%)` : ''}` : ''}
                {e.taxMinor ? ` · tax ${inr(e.taxMinor)}` : ''}
              </span>
            )}
          </div>
        </div>
      </td>
      <td className="text-[13px] whitespace-nowrap text-ink-2">{dateTime(e.createdAt)}</td>
      <td>
        <div className="grid gap-1">
          <Badge value={e.bucket} />
          {pendingUntil && <span className="text-[11px] whitespace-nowrap text-ink-3">available {dateTime(pendingUntil)}</span>}
        </div>
      </td>
      <td className={cx('text-right font-semibold whitespace-nowrap tabular', neg ? 'text-bad' : 'text-good')}>
        {e.amountMinor > 0 ? '+' : ''}
        {inr(e.amountMinor)}
      </td>
    </tr>
  );
}

function EarningsChart() {
  const [range, setRange] = useState<AnalyticsRange>('90d');
  const a = useAnalytics(range);
  return (
    <Card
      title="Net earnings over time"
      description="Your share from bookings, after commission and reversals"
      actions={<Tabs label="Earnings range" value={range} onChange={setRange} tabs={RANGES.map(([k]) => [k, k === '12m' ? '12m' : k] as [AnalyticsRange, string])} />}
    >
      {a.isLoading ? (
        <Skeleton className="h-[240px]" />
      ) : a.error && !a.data ? (
        <p className="text-[13px] text-ink-3">The chart is not available right now ({errorText(a.error)}).</p>
      ) : a.data && a.data.series.some((p) => p.netEarningsMinor) ? (
        <TrendChart label="Net earnings over time" data={a.data.series as unknown as Record<string, number | string>[]} bucket={a.data.range.bucket} height={240} series={[{ key: 'netEarningsMinor', name: 'Net earnings', color: 's1' }]} />
      ) : (
        <EmptyState compact icon={Wallet} title="No earnings in this period" body="When guests pay for bookings, your share after commission is charted here." />
      )}
    </Card>
  );
}

export function EarningsPage() {
  const q = useInfiniteQuery({
    queryKey: ['/partner/earnings'],
    queryFn: ({ pageParam }) => get<Earnings>('/partner/earnings', { limit: 25, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.entries.nextCursor ?? undefined,
  });
  const balances = q.data?.pages[0]?.balances;
  const entries = q.data?.pages.flatMap((p) => p.entries.items) ?? [];

  return (
    <>
      <PageHeader title="Earnings" hint={`What you have earned from paid bookings, after the ${APP_NAME} commission.`} />
      <Callout title="How it works">
        When a guest pays for a booking, your share (the total minus a 10% {APP_NAME} commission) is added as <em>pending</em>. After a 7-day hold it becomes <em>available</em>. If a booking is cancelled and refunded, its earning is reversed. Gear orders are cash on delivery and are not included here.
      </Callout>
      {q.error && <ErrorBox onRetry={() => void q.refetch()}>{errorText(q.error, 'Could not load earnings.')}</ErrorBox>}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <KpiTile label="Pending" icon={Hourglass} loading={q.isLoading} value={inr(balances?.pendingMinor)} sub="In the 7-day hold" />
        <KpiTile label="Available" icon={CircleCheck} loading={q.isLoading} value={inr(balances?.availableMinor)} sub="Ready for payout" />
        <KpiTile label="Paid out" icon={Banknote} loading={q.isLoading} value={inr(balances?.paidOutMinor)} sub="Sent to your bank" />
        <KpiTile label="Total earned from bookings" icon={Wallet} loading={q.isLoading} value={inr(balances?.marketplaceTotalMinor)} sub="After commission and refunds" />
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
        <EarningsChart />
        <section className="card relative overflow-hidden p-5 sm:p-6">
          <div className="pointer-events-none absolute -top-12 -right-12 size-44 rounded-full bg-grad opacity-[0.12] blur-2xl" aria-hidden />
          <div className="relative grid gap-3">
            <span className="grad-tile size-12 rounded-2xl">
              <Landmark className="size-5" aria-hidden />
            </span>
            <h2 className="text-[17px] font-bold">Payouts are coming soon</h2>
            <p className="text-[13.5px] text-ink-2">Your balance stays recorded here until then. You'll be able to add a bank account and withdraw your available balance.</p>
            <div className="rounded-xl bg-surface-2 px-3.5 py-3 text-[13px]">
              <span className="text-ink-3">Available to withdraw: </span>
              <strong>{inr(balances?.availableMinor)}</strong>
            </div>
            <Button disabled>Request payout</Button>
          </div>
        </section>
      </div>

      <Card title="Ledger" description="Every change to your balance" bodyClass="pb-2">
        {q.isLoading ? (
          <div className="grid gap-2 pt-3">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <EmptyState compact icon={Wallet} title="No entries yet" body="They appear when guests pay for bookings." />
        ) : (
          <>
          <ul className="mt-3 grid gap-2 md:hidden">
            {entries.map((e) => {
              const neg = e.amountMinor < 0;
              return (
                <li key={e.id} className="flex items-start gap-3 rounded-2xl border border-line p-3.5">
                  <span className={cx('grid size-9 shrink-0 place-items-center rounded-full', neg ? 'bg-bad-soft text-bad' : 'bg-good-soft text-good')}>
                    {neg ? <ArrowUpRight className="size-4" aria-hidden /> : <ArrowDownLeft className="size-4" aria-hidden />}
                  </span>
                  <div className="grid min-w-0 flex-1 gap-0.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold">{TYPE_LABEL[e.type] ?? e.type}</span>
                      <span className={cx('shrink-0 font-bold whitespace-nowrap tabular', neg ? 'text-bad' : 'text-good')}>
                        {e.amountMinor > 0 ? '+' : ''}
                        {inr(e.amountMinor)}
                      </span>
                    </div>
                    <span className="text-[13px] text-ink-2 [overflow-wrap:anywhere]">{e.description}</span>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-3">
                      <Badge value={e.bucket} />
                      <span>{dateTime(e.createdAt)}</span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="scroll-x mt-3 hidden md:block">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Entry</th>
                  <th scope="col">Date</th>
                  <th scope="col">Bucket</th>
                  <th scope="col" className="text-right">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <EntryRow key={e.id} e={e} />
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
        {q.hasNextPage && (
          <div className="flex justify-center p-3">
            <Button onClick={() => void q.fetchNextPage()} disabled={q.isFetchingNextPage}>
              {q.isFetchingNextPage ? 'Loading…' : 'Load more'}
            </Button>
          </div>
        )}
      </Card>
    </>
  );
}
