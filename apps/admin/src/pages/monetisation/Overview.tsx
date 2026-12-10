import { useQuery } from '@tanstack/react-query';
import { get } from '../../api';
import { inr } from '../../money';
import { Badge, Card, num, PageHeader, QueryState, Stat, Table } from '../../ui';
import { Money, Note } from './common';

interface Overview {
  currency: string;
  creatorBalances: { pendingMinor: number; availableMinor: number; paidOutMinor: number };
  bySource: { source: string; grossMinor: number; taxMinor: number; platformCommissionMinor: number; gatewayFeesMinor: number; platformNetMinor: number; creatorEarningsMinor: number }[];
  payments: { status: string; count: number; amountMinor: number; refundedMinor: number }[];
  queues: { creatorsAwaitingApproval: number; kycAwaitingReview: number; payouts: { status: string; count: number; amountMinor: number }[] };
  approvedCreators: number;
  providers: { payments: string };
}

const SOURCE_LABEL: Record<string, string> = { subscription: 'Subscriptions', ads: 'Ads revenue share' };

export function MonetisationOverviewPage() {
  const q = useQuery({ queryKey: ['/admin/monetisation/overview'], queryFn: () => get<Overview>('/admin/monetisation/overview'), refetchInterval: 60_000 });
  const o = q.data;
  const total = (k: keyof Overview['bySource'][number]) => (o ? o.bySource.reduce((s, r) => s + (r[k] as number), 0) : 0);
  const queue = (status: string) => o?.queues.payouts.find((p) => p.status === status);

  return (
    <>
      <PageHeader title="Monetisation" hint="Creator earnings, platform commission and the work waiting for staff. Every figure is computed from the ledger and is net of refunds and chargebacks." />
      <QueryState q={q} />
      {o && (
        <>
          {o.providers.payments === 'mock' && <Note>Payments are running on the <strong>test provider</strong>: no real money has moved. The figures below come from test payments.</Note>}
          {o.providers.payments === 'none' && <Note>No payment provider is configured, so paid features are switched off for users.</Note>}

          <div className="stats">
            <Stat label="Creator balances: pending" value={inr(o.creatorBalances.pendingMinor)} sub="Inside the hold period" />
            <Stat label="Creator balances: available" value={inr(o.creatorBalances.availableMinor)} sub="Can be withdrawn" />
            <Stat label="Paid out to creators" value={inr(o.creatorBalances.paidOutMinor)} sub="Confirmed by the payout provider" />
            <Stat label="Approved creators" value={num(o.approvedCreators)} />
            <Stat label="Creators awaiting approval" value={num(o.queues.creatorsAwaitingApproval)} />
            <Stat label="KYC awaiting review" value={num(o.queues.kycAwaitingReview)} />
            <Stat label="Payouts requested" value={num(queue('requested')?.count)} sub={inr(queue('requested')?.amountMinor)} />
            <Stat label="Payouts in progress" value={num((queue('approved')?.count ?? 0) + (queue('processing')?.count ?? 0))} sub={inr((queue('approved')?.amountMinor ?? 0) + (queue('processing')?.amountMinor ?? 0))} />
          </div>

          <Card title="Revenue by source">
            <Table
              rows={o.bySource}
              rowKey={(r) => r.source}
              empty="No earnings have been recorded yet."
              columns={[
                { head: 'Source', cell: (r) => SOURCE_LABEL[r.source] ?? r.source },
                { head: 'Gross payments', align: 'right', cell: (r) => <Money minor={r.grossMinor} /> },
                { head: 'Tax', align: 'right', cell: (r) => <Money minor={r.taxMinor} /> },
                { head: 'Platform commission', align: 'right', cell: (r) => <Money minor={r.platformCommissionMinor} /> },
                { head: 'Gateway fees', align: 'right', cell: (r) => <Money minor={r.gatewayFeesMinor} /> },
                { head: 'Platform net', align: 'right', cell: (r) => <Money minor={r.platformNetMinor} /> },
                { head: 'Creator earnings', align: 'right', cell: (r) => <strong><Money minor={r.creatorEarningsMinor} /></strong> },
              ]}
            />
            {o.bySource.length > 0 && (
              <p className="muted small" style={{ marginTop: 10 }}>
                Totals: gross {inr(total('grossMinor'))} · tax {inr(total('taxMinor'))} · commission {inr(total('platformCommissionMinor'))} · gateway fees {inr(total('gatewayFeesMinor'))} · platform net {inr(total('platformNetMinor'))} · creators {inr(total('creatorEarningsMinor'))}. Platform net is commission minus gateway fees.
              </p>
            )}
          </Card>

          <Card title="Payments by status">
            <Table
              rows={o.payments}
              rowKey={(r) => r.status}
              empty="No payments yet."
              columns={[
                { head: 'Status', cell: (r) => <Badge value={r.status} /> },
                { head: 'Payments', align: 'right', cell: (r) => num(r.count) },
                { head: 'Amount', align: 'right', cell: (r) => <Money minor={r.amountMinor} /> },
                { head: 'Refunded', align: 'right', cell: (r) => <Money minor={r.refundedMinor} /> },
              ]}
            />
          </Card>
        </>
      )}
    </>
  );
}
