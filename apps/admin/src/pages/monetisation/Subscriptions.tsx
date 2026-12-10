import { useState } from 'react';
import { post } from '../../api';
import { Badge, Button, Card, date, dateTime, ListState, num, PageHeader, ReasonDialog, Select, Table, useAction, useList } from '../../ui';
import { Money, Tabs, UserCell, type UserRef } from './common';

interface Plan {
  creatorId: string;
  enabled: boolean;
  priceMinor: number;
  currency: string;
  period: string;
  benefits: string[];
  creator: UserRef;
  activeSubscribers: number;
  createdAt: string;
  updatedAt: string;
}
interface Subscription {
  id: string;
  subscriber: UserRef;
  creator: UserRef;
  status: string;
  active: boolean;
  priceMinor: number;
  currency: string;
  startedAt?: string;
  currentPeriodEnd?: string;
  cancelAtPeriodEnd: boolean;
  endedAt?: string;
  provider?: string;
}
interface Transaction {
  id: string;
  subscriptionId: string;
  payer: UserRef;
  creator?: UserRef;
  amountMinor: number;
  taxMinor: number;
  feeMinor: number;
  refundedMinor: number;
  currency: string;
  status: string;
  provider: string;
  renewal: boolean;
  paidAt?: string;
  createdAt: string;
}

const STATUSES: [string, string][] = [['', 'Any status'], ['pending', 'Pending'], ['active', 'Active'], ['pastDue', 'Past due'], ['cancelled', 'Cancelled'], ['expired', 'Expired'], ['revoked', 'Revoked']];
type Tab = 'subscriptions' | 'plans' | 'transactions';

/** Two optional user-id filters, applied on submit. */
function IdFilters({ first, onApply }: { first: string; onApply: (ids: { a: string; b: string }) => void }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault();
        onApply({ a: a.trim(), b: b.trim() });
      }}
    >
      <input placeholder={`${first} user id`} value={a} onChange={(e) => setA(e.target.value)} aria-label={`${first} user id`} />
      <input placeholder="Creator user id" value={b} onChange={(e) => setB(e.target.value)} aria-label="Creator user id" />
      <Button type="submit">Filter</Button>
    </form>
  );
}

export function SubscriptionsPage({ isAdmin }: { isAdmin: boolean }) {
  const [tab, setTab] = useState<Tab>('subscriptions');
  return (
    <>
      <PageHeader title="Subscriptions" hint="Creator subscriptions: who offers a plan, who subscribes, and each charge.">
        <Tabs value={tab} onChange={setTab} tabs={[['subscriptions', 'Subscriptions'], ['plans', 'Creators offering plans'], ['transactions', 'Transactions']]} />
      </PageHeader>
      {tab === 'subscriptions' && <Subscriptions isAdmin={isAdmin} />}
      {tab === 'plans' && <Plans />}
      {tab === 'transactions' && <Transactions />}
    </>
  );
}

function Subscriptions({ isAdmin }: { isAdmin: boolean }) {
  const [status, setStatus] = useState('');
  const [ids, setIds] = useState({ a: '', b: '' });
  const [revoking, setRevoking] = useState<Subscription | null>(null);
  const list = useList<Subscription>('/admin/subscriptions', { status, subscriberId: ids.a, creatorId: ids.b });
  const revoke = useAction(({ id, reason }: { id: string; reason: string }) => post(`/admin/subscriptions/${id}/revoke`, { reason }), 'Subscription revoked');
  return (
    <Card actions={<><Select label="Status" value={status} onChange={setStatus} options={STATUSES} /><IdFilters first="Subscriber" onApply={setIds} /></>}>
      <Table
        rows={list.items}
        rowKey={(s) => s.id}
        empty={list.isLoading ? '' : 'No subscriptions match.'}
        columns={[
          { head: 'Subscriber', cell: (s) => <UserCell user={s.subscriber} /> },
          { head: 'Creator', cell: (s) => <UserCell user={s.creator} /> },
          { head: 'Status', cell: (s) => (<><Badge value={s.status} /> {s.cancelAtPeriodEnd && s.active && <span className="muted small">ends at period end</span>}</>) },
          { head: 'Price', align: 'right', cell: (s) => <Money minor={s.priceMinor} /> },
          { head: 'Started', cell: (s) => date(s.startedAt) },
          { head: 'Paid until', cell: (s) => date(s.currentPeriodEnd) },
          { head: 'Ended', cell: (s) => date(s.endedAt) },
          { head: '', align: 'right', cell: (s) => (isAdmin && ['active', 'pastDue', 'pending'].includes(s.status) ? <Button kind="danger" onClick={() => setRevoking(s)}>Revoke…</Button> : null) },
        ]}
      />
      <ListState q={list} />
      {revoking && (
        <ReasonDialog
          title={`Revoke ${revoking.subscriber.name}'s subscription to ${revoking.creator.name}`}
          confirm="Revoke"
          danger
          extra={<p className="note">Access ends immediately and the subscription will not renew. This does not refund anything: refund the payment separately on the Payments page if money should go back.</p>}
          onClose={() => setRevoking(null)}
          onSubmit={(reason) => {
            revoke.mutate({ id: revoking.id, reason });
            setRevoking(null);
          }}
        />
      )}
    </Card>
  );
}

function Plans() {
  const [enabled, setEnabled] = useState('');
  const list = useList<Plan>('/admin/subscriptions/plans', { enabled });
  return (
    <Card actions={<Select label="Plan state" value={enabled} onChange={setEnabled} options={[['', 'All plans'], ['true', 'Open for new subscribers'], ['false', 'Closed']]} />}>
      <Table
        rows={list.items}
        rowKey={(p) => p.creatorId}
        empty={list.isLoading ? '' : 'No creator has set up a plan.'}
        columns={[
          { head: 'Creator', cell: (p) => <UserCell user={p.creator} /> },
          { head: 'State', cell: (p) => <Badge value={p.enabled ? 'open' : 'closed'} tone={p.enabled ? 'good' : 'neutral'} /> },
          { head: 'Price', align: 'right', cell: (p) => (<><Money minor={p.priceMinor} /> <span className="muted small">/ {p.period}</span></>) },
          { head: 'Active subscribers', align: 'right', cell: (p) => num(p.activeSubscribers) },
          { head: 'Benefits', cell: (p) => <span className="small wrap">{p.benefits.join(' · ')}</span> },
          { head: 'Updated', cell: (p) => date(p.updatedAt) },
        ]}
      />
      <ListState q={list} />
    </Card>
  );
}

function Transactions() {
  const [ids, setIds] = useState({ a: '', b: '' });
  const list = useList<Transaction>('/admin/subscriptions/transactions', { subscriberId: ids.a, creatorId: ids.b });
  return (
    <Card actions={<IdFilters first="Subscriber" onApply={setIds} />}>
      <Table
        rows={list.items}
        rowKey={(t) => t.id}
        empty={list.isLoading ? '' : 'No subscription charges.'}
        columns={[
          { head: 'Created', cell: (t) => dateTime(t.createdAt) },
          { head: 'Subscriber', cell: (t) => <UserCell user={t.payer} /> },
          { head: 'Creator', cell: (t) => <UserCell user={t.creator} /> },
          { head: 'Kind', cell: (t) => (t.renewal ? 'Renewal' : 'First charge') },
          { head: 'Amount', align: 'right', cell: (t) => <Money minor={t.amountMinor} /> },
          { head: 'Tax', align: 'right', cell: (t) => <Money minor={t.taxMinor} /> },
          { head: 'Fee', align: 'right', cell: (t) => <Money minor={t.feeMinor} /> },
          { head: 'Refunded', align: 'right', cell: (t) => (t.refundedMinor ? <Money minor={t.refundedMinor} /> : '') },
          { head: 'Status', cell: (t) => <Badge value={t.status} /> },
        ]}
      />
      <ListState q={list} />
    </Card>
  );
}
