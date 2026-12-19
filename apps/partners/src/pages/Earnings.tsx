import { useInfiniteQuery } from '@tanstack/react-query';
import { get } from '../api';
import { dateTime, inr } from '../format';
import type { Earnings, LedgerEntry } from '../types';
import { APP_NAME, Badge, Button, Card, errorText, PageHeader, Stat } from '../ui';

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

function Entry({ e }: { e: LedgerEntry }) {
  const pendingUntil = e.bucket === 'pending' && e.availableAt ? e.availableAt : null;
  return (
    <li className="entry">
      <div className="row-main">
        <div className="row between">
          <strong>{TYPE_LABEL[e.type] ?? e.type}</strong>
          <span className={e.amountMinor < 0 ? 'amount neg' : 'amount'}>
            {e.amountMinor > 0 ? '+' : ''}
            {inr(e.amountMinor)}
          </span>
        </div>
        <div className="small">{e.description}</div>
        <div className="row muted small">
          <span>{dateTime(e.createdAt)}</span>
          <Badge value={e.bucket} />
          {pendingUntil && <span>available from {dateTime(pendingUntil)}</span>}
        </div>
        {e.grossMinor !== undefined && e.type === 'earning' && (
          <div className="muted small">
            Guest paid {inr(e.grossMinor)}
            {e.commissionMinor ? ` · ${APP_NAME} commission ${inr(e.commissionMinor)}${e.commissionPercent !== undefined ? ` (${e.commissionPercent}%)` : ''}` : ''}
            {e.taxMinor ? ` · tax ${inr(e.taxMinor)}` : ''}
          </div>
        )}
      </div>
    </li>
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
      <p className="note">
        <strong>How it works:</strong> when a guest pays for a booking, your share (the total minus a 10% {APP_NAME} commission) is added as <em>pending</em>. After a 7-day hold it becomes <em>available</em>. If a booking is cancelled and refunded, its earning is reversed. Gear orders are cash on delivery and are not included here.
      </p>
      {q.isLoading && <p className="empty">Loading…</p>}
      {q.error && <p className="error-box">{errorText(q.error, 'Could not load earnings.')}</p>}
      {balances && (
        <div className="stats">
          <Stat label="Pending" value={inr(balances.pendingMinor)} sub="In the 7-day hold" />
          <Stat label="Available" value={inr(balances.availableMinor)} sub="Ready for payout" />
          <Stat label="Paid out" value={inr(balances.paidOutMinor)} />
          <Stat label="Total earned from bookings" value={inr(balances.marketplaceTotalMinor)} sub="After commission and refunds" />
        </div>
      )}
      <Card title="Payouts">
        <p className="muted">Payouts are coming soon. Your balance stays recorded here until then.</p>
      </Card>
      {balances && (
        <Card title="Ledger">
          {entries.length === 0 ? (
            <p className="empty">No entries yet. They appear when guests pay for bookings.</p>
          ) : (
            <ul className="entries">
              {entries.map((e) => (
                <Entry key={e.id} e={e} />
              ))}
            </ul>
          )}
          {q.hasNextPage && (
            <div className="center">
              <Button onClick={() => void q.fetchNextPage()} disabled={q.isFetchingNextPage}>
                {q.isFetchingNextPage ? 'Loading…' : 'Load more'}
              </Button>
            </div>
          )}
        </Card>
      )}
    </>
  );
}
