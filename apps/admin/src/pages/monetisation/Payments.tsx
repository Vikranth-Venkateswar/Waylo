import { useQuery } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { get, post } from '../../api';
import { inr, rupeesToMinor } from '../../money';
import { Badge, Button, Card, Confirm, dateTime, Field, ListState, Modal, num, PageHeader, QueryState, Select, Table, useAction, useList, useToast } from '../../ui';
import { type LedgerEntry, LedgerTable, Money, Note, Tabs, UserCell, type UserRef } from './common';

interface Payment {
  id: string;
  purpose: string;
  referenceType: string;
  referenceId: string;
  amountMinor: number;
  taxMinor: number;
  refundedMinor: number;
  feeMinor: number;
  currency: string;
  status: string;
  provider: string;
  payer: UserRef;
  creator?: UserRef;
  providerOrderId?: string;
  providerPaymentId?: string;
  failureReason?: string;
  paidAt?: string;
  createdAt: string;
}
interface PaymentDetail extends Payment {
  refunds: { id: string; amountMinor: number; reason: string; status: string; providerRefundId?: string; createdAt: string; processedAt?: string }[];
  ledger: LedgerEntry[];
}
interface WebhookEvent {
  id: string;
  provider: string;
  eventId: string;
  type: string;
  outcome: string;
  payload: unknown;
  receivedAt: string;
}
interface Suspicious {
  windowDays: number;
  disputesAndChargebacks: Payment[];
  amountMismatches: Payment[];
  rapidPayments: { payer: UserRef; creator: UserRef; hour: string; count: number; amountMinor: number }[];
  payoutsAfterConcentratedEarnings: { payoutId: string; creator: UserRef; amountMinor: number; status: string; requestedAt: string; recentEarningsMinor: number; distinctPayers: number }[];
}

const PURPOSES: [string, string][] = [['', 'Any purpose'], ['subscription', 'Subscription']];
const STATUSES: [string, string][] = [['', 'Any status'], ['created', 'Created'], ['paid', 'Paid'], ['failed', 'Failed'], ['partiallyRefunded', 'Partially refunded'], ['refunded', 'Refunded'], ['disputed', 'Disputed'], ['chargeback', 'Chargeback']];
const REFUNDABLE = ['paid', 'partiallyRefunded', 'disputed'];

type Tab = 'payments' | 'webhooks' | 'suspicious';

export function PaymentsPage({ isAdmin }: { isAdmin: boolean }) {
  const [tab, setTab] = useState<Tab>('payments');
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <>
      <PageHeader title="Payments" hint="Every payment taken through the payment provider. A payment counts as paid only after the provider confirms it to the server.">
        <Tabs value={tab} onChange={setTab} tabs={[['payments', 'Payments'], ['webhooks', 'Webhook events'], ['suspicious', 'Suspicious activity']]} />
      </PageHeader>
      {tab === 'payments' && <PaymentList onOpen={setOpenId} />}
      {tab === 'webhooks' && <Webhooks />}
      {tab === 'suspicious' && <SuspiciousView onOpen={setOpenId} />}
      {openId && <PaymentDialog id={openId} isAdmin={isAdmin} onClose={() => setOpenId(null)} />}
    </>
  );
}

function paymentColumns(onOpen: (id: string) => void) {
  return [
    { head: 'Created', cell: (p: Payment) => dateTime(p.createdAt) },
    { head: 'Purpose', cell: (p: Payment) => <Badge value={p.purpose} tone="neutral" /> },
    { head: 'Payer', cell: (p: Payment) => <UserCell user={p.payer} /> },
    { head: 'Creator', cell: (p: Payment) => <UserCell user={p.creator} /> },
    { head: 'Amount', align: 'right' as const, cell: (p: Payment) => <Money minor={p.amountMinor} /> },
    { head: 'Refunded', align: 'right' as const, cell: (p: Payment) => (p.refundedMinor ? <Money minor={p.refundedMinor} /> : '') },
    { head: 'Status', cell: (p: Payment) => <Badge value={p.status} /> },
    { head: '', align: 'right' as const, cell: (p: Payment) => <Button onClick={() => onOpen(p.id)}>Open</Button> },
  ];
}

function PaymentList({ onOpen }: { onOpen: (id: string) => void }) {
  const [purpose, setPurpose] = useState('');
  const [status, setStatus] = useState('');
  const [payerId, setPayerId] = useState('');
  const [creatorId, setCreatorId] = useState('');
  const [ids, setIds] = useState({ payerId: '', creatorId: '' });
  const list = useList<Payment>('/admin/monetisation/payments', { purpose, status, ...ids });
  return (
    <Card
      actions={
        <>
          <Select label="Purpose" value={purpose} onChange={setPurpose} options={PURPOSES} />
          <Select label="Status" value={status} onChange={setStatus} options={STATUSES} />
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              setIds({ payerId: payerId.trim(), creatorId: creatorId.trim() });
            }}
          >
            <input placeholder="Payer user id" value={payerId} onChange={(e) => setPayerId(e.target.value)} aria-label="Payer user id" />
            <input placeholder="Creator user id" value={creatorId} onChange={(e) => setCreatorId(e.target.value)} aria-label="Creator user id" />
            <Button type="submit">Filter</Button>
          </form>
        </>
      }
    >
      <Table rows={list.items} rowKey={(p) => p.id} empty={list.isLoading ? '' : 'No payments match.'} columns={paymentColumns(onOpen)} />
      <ListState q={list} />
    </Card>
  );
}

function PaymentDialog({ id, isAdmin, onClose }: { id: string; isAdmin: boolean; onClose: () => void }) {
  const base = `/admin/monetisation/payments/${id}`;
  const detail = useQuery({ queryKey: [base], queryFn: () => get<PaymentDetail>(base) });
  const [refunding, setRefunding] = useState(false);
  const p = detail.data;
  return (
    <Modal title="Payment" onClose={onClose} wide>
      <QueryState q={detail} />
      {p && (
        <div className="form">
          <dl className="kv">
            <dt>Status</dt>
            <dd><Badge value={p.status} /> {p.failureReason && <span className="muted">{p.failureReason}</span>}</dd>
            <dt>Purpose</dt>
            <dd>{p.purpose} <span className="muted mono small">{p.referenceType} {p.referenceId}</span></dd>
            <dt>Payer</dt>
            <dd>{p.payer.name} <span className="muted">@{p.payer.username}</span></dd>
            <dt>Creator</dt>
            <dd>{p.creator ? <>{p.creator.name} <span className="muted">@{p.creator.username}</span></> : '—'}</dd>
            <dt>Amount charged</dt>
            <dd><strong>{inr(p.amountMinor)}</strong> <span className="muted">of which tax {inr(p.taxMinor)}</span></dd>
            <dt>Gateway fee</dt>
            <dd>{inr(p.feeMinor)}</dd>
            <dt>Refunded</dt>
            <dd>{inr(p.refundedMinor)}</dd>
            <dt>Provider</dt>
            <dd>{p.provider} <span className="mono muted small">{p.providerOrderId} {p.providerPaymentId}</span></dd>
            <dt>Created</dt>
            <dd>{dateTime(p.createdAt)}</dd>
            <dt>Paid</dt>
            <dd>{dateTime(p.paidAt)}</dd>
          </dl>
          {isAdmin && REFUNDABLE.includes(p.status) && p.refundedMinor < p.amountMinor && (
            <div className="row">
              <Button kind="danger" onClick={() => setRefunding(true)}>Refund…</Button>
            </div>
          )}
          <div>
            <div className="field-label">Refunds</div>
            <Table
              rows={p.refunds}
              rowKey={(r) => r.id}
              empty="No refunds."
              columns={[
                { head: 'When', cell: (r) => dateTime(r.createdAt) },
                { head: 'Amount', align: 'right', cell: (r) => <Money minor={r.amountMinor} /> },
                { head: 'Status', cell: (r) => <Badge value={r.status} /> },
                { head: 'Reason', cell: (r) => <span className="wrap">{r.reason}</span> },
                { head: 'Provider ref', cell: (r) => <span className="mono small">{r.providerRefundId ?? ''}</span> },
              ]}
            />
          </div>
          <div>
            <div className="field-label">Ledger entries from this payment</div>
            <LedgerTable rows={p.ledger} />
          </div>
        </div>
      )}
      {refunding && p && <RefundForm payment={p} onClose={() => setRefunding(false)} />}
    </Modal>
  );
}

function RefundForm({ payment, onClose }: { payment: Payment; onClose: () => void }) {
  const toast = useToast();
  const remaining = payment.amountMinor - payment.refundedMinor;
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState<{ amountMinor?: number } | null>(null);
  const refund = useAction(async (amountMinor: number | undefined) => {
    await post(`/admin/monetisation/payments/${payment.id}/refund`, { amountMinor, reason: reason.trim() });
    onClose();
  }, 'Refund requested');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!amount.trim()) return setConfirming({});
    const minor = rupeesToMinor(amount);
    if (minor === null || minor <= 0) return toast('Enter the refund amount in rupees.', 'error');
    if (minor > remaining) return toast(`At most ${inr(remaining)} can still be refunded.`, 'error');
    setConfirming({ amountMinor: minor });
  };
  const shown = confirming?.amountMinor ?? remaining;
  return (
    <Modal title="Refund this payment" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Note>The money goes back to the payer through the payment provider, and the creator's earnings from this payment are reversed in the ledger.</Note>
        <Field label="Amount (₹)" hint={`Leave empty to refund everything that is left: ${inr(remaining)}.`}>
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Reason">
          <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={500} />
        </Field>
        <div className="row end">
          <Button kind="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" kind="danger" disabled={refund.isPending || reason.trim().length < 3}>Review</Button>
        </div>
      </form>
      {confirming && (
        <Confirm
          title={`Refund ${inr(shown)}?`}
          danger
          confirm={`Refund ${inr(shown)}`}
          body={`${inr(shown)} is returned to ${payment.payer.name}. A refund cannot be undone.`}
          onClose={() => setConfirming(null)}
          onConfirm={() => {
            refund.mutate(confirming.amountMinor);
            setConfirming(null);
          }}
        />
      )}
    </Modal>
  );
}

function Webhooks() {
  const [outcome, setOutcome] = useState('');
  const [input, setInput] = useState('');
  const [type, setType] = useState('');
  const [open, setOpen] = useState<WebhookEvent | null>(null);
  const list = useList<WebhookEvent>('/admin/monetisation/webhook-events', { outcome, type });
  return (
    <Card
      title="Events received from the payment provider"
      actions={
        <>
          <Select label="Outcome" value={outcome} onChange={setOutcome} options={[['', 'Any outcome'], ['processed', 'Processed'], ['ignored', 'Ignored']]} />
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              setType(input.trim());
            }}
          >
            <input placeholder="Event type, e.g. payment.captured" value={input} onChange={(e) => setInput(e.target.value)} aria-label="Event type" />
            <Button type="submit">Filter</Button>
          </form>
        </>
      }
    >
      <Table
        rows={list.items}
        rowKey={(e) => e.id}
        empty={list.isLoading ? '' : 'No webhook events.'}
        columns={[
          { head: 'Received', cell: (e) => dateTime(e.receivedAt) },
          { head: 'Provider', cell: (e) => e.provider },
          { head: 'Type', cell: (e) => <span className="mono">{e.type}</span> },
          { head: 'Event id', cell: (e) => <span className="mono small">{e.eventId}</span> },
          { head: 'Outcome', cell: (e) => <Badge value={e.outcome} /> },
          { head: '', align: 'right', cell: (e) => <Button onClick={() => setOpen(e)}>Payload</Button> },
        ]}
      />
      <ListState q={list} />
      {open && (
        <Modal title={`${open.type} · ${open.eventId}`} onClose={() => setOpen(null)} wide>
          <pre className="mono small wrap" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{JSON.stringify(open.payload, null, 2)}</pre>
        </Modal>
      )}
    </Card>
  );
}

function SuspiciousView({ onOpen }: { onOpen: (id: string) => void }) {
  const [days, setDays] = useState('30');
  const [rapidCount, setRapidCount] = useState('10');
  const q = useQuery({ queryKey: ['/admin/monetisation/suspicious', days, rapidCount], queryFn: () => get<Suspicious>('/admin/monetisation/suspicious', { days, rapidCount }) });
  const s = q.data;
  return (
    <>
      <Card
        title="Signals to look at"
        actions={
          <>
            <Select label="Window" value={days} onChange={setDays} options={[['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days']]} />
            <Select label="Rapid payments threshold" value={rapidCount} onChange={setRapidCount} options={[['5', '5+ payments an hour'], ['10', '10+ payments an hour'], ['20', '20+ payments an hour']]} />
          </>
        }
      >
        <p className="muted">These are prompts for a person to review, not proof of fraud. Nothing here blocks an account by itself.</p>
        <QueryState q={q} />
      </Card>
      {s && (
        <>
          <Card title={`Disputes and chargebacks (${num(s.disputesAndChargebacks.length)})`}>
            <Table rows={s.disputesAndChargebacks} rowKey={(p) => p.id} empty="None in this window." columns={paymentColumns(onOpen)} />
          </Card>
          <Card title={`Amount paid differs from the amount ordered (${num(s.amountMismatches.length)})`}>
            <Table rows={s.amountMismatches} rowKey={(p) => p.id} empty="None in this window." columns={paymentColumns(onOpen)} />
          </Card>
          <Card title="Many payments from one payer to one creator within an hour">
            <Table
              rows={s.rapidPayments}
              rowKey={(r) => `${r.payer.id}-${r.creator.id}-${r.hour}`}
              empty="None in this window."
              columns={[
                { head: 'Hour', cell: (r) => dateTime(r.hour) },
                { head: 'Payer', cell: (r) => <UserCell user={r.payer} /> },
                { head: 'Creator', cell: (r) => <UserCell user={r.creator} /> },
                { head: 'Payments', align: 'right', cell: (r) => num(r.count) },
                { head: 'Total', align: 'right', cell: (r) => <Money minor={r.amountMinor} /> },
              ]}
            />
          </Card>
          <Card title="Withdrawals that follow earnings from very few payers">
            <Table
              rows={s.payoutsAfterConcentratedEarnings}
              rowKey={(r) => r.payoutId}
              empty="None in this window."
              columns={[
                { head: 'Requested', cell: (r) => dateTime(r.requestedAt) },
                { head: 'Creator', cell: (r) => <UserCell user={r.creator} /> },
                { head: 'Payout', align: 'right', cell: (r) => <Money minor={r.amountMinor} /> },
                { head: 'Status', cell: (r) => <Badge value={r.status} /> },
                { head: 'Recent earnings', align: 'right', cell: (r) => <Money minor={r.recentEarningsMinor} /> },
                { head: 'Distinct payers', align: 'right', cell: (r) => num(r.distinctPayers) },
              ]}
            />
          </Card>
        </>
      )}
    </>
  );
}
